import './fixed-date.ts'
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { summarize, type RideSummary } from '../src/calc/evaluate.ts'
import { intervalLabel, intervalRide, tagOnly } from '../src/calc/interval-tags.ts'
import { enduranceRide } from '../src/calc/endurance.ts'
import { trainingBlocks } from '../src/calc/progress.ts'
import { dayOf, isoOf, sessionsOf } from '../src/calc/plan.ts'
import { beforeMorning, compareWorkout, followUp, morningFitness, recordedDay, replayMorning, replayWeek } from '../src/ui/history.ts'
import { choose, makeSource, state } from '../src/ui/state.ts'

const morning = '2026-03-24'
const date = (delta: number) => isoOf(dayOf(morning) + delta)
const ride = (i: number, ftp = 220) => summarize({ id: `ride-${i}`, date: date(i), name: 'Ride', start: date(i) + 'T08:30:00',
  indoor: true, minutes: 65, ftp, stream: null })
const today = date(60)
const history = Array.from({ length: 9 }, (_, i) => [-7, -5, -3].map(v => ({ ...ride(v - 7 * i), race: v === -7 }))).flat()
const archive = { today, rides: history }

test('the replay is identical to truncating the archive at midnight, including the weekly fitness test', () => {
  const steady = summarize({ ...ride(-10), stream: { watts: Array(3600).fill(165), hr: Array(3600).fill(133) } })
  const earlier = { today: morning, rides: [...history, steady] }
  const future = { today, meterChanged: date(1), missingDates: [morning, date(2)], rides: [
    { ...ride(0, 500), race: true }, ...earlier.rides, { ...steady, date: date(4), id: 'later', ftpAfter: 550 },
  ] }
  const plan = replayMorning(earlier, morning)!
  assert.equal(plan.workout.day.date, dayOf(morning))
  assert.equal(plan.ftp, 220)
  assert.deepEqual(replayMorning(future, morning), plan)
  assert.ok(morningFitness(earlier, morning))
  assert.deepEqual(morningFitness(future, morning), morningFitness(earlier, morning))
  assert.notEqual(replayMorning(future, date(1))!.ftp, plan.ftp)
})

test('deduplication runs after the cutoff even when a longer ride overlaps midnight', () => {
  const short = { ...ride(-1), start: date(-1) + 'T23:50:00', minutes: 40, ftpAfter: 235 }
  const long = { ...ride(0, 260), start: morning + 'T00:01:00' }
  const data = { today, rides: [long, short] }
  assert.deepEqual(beforeMorning(data, morning).rides, [short])
  assert.equal(replayMorning(data, morning)!.ftp, 235)
  assert.deepEqual(beforeMorning(data, date(1)).rides, [long])
})

test('historical workout steps and estimates are independent of the active rider and browser storage', () => {
  const source = state.source
  const expected = replayMorning(archive, morning, 'aerobic')!
  assert.ok(expected.workout.steps.length)
  const store = Object.getOwnPropertyDescriptor(globalThis, 'localStorage')
  let access = 0
  try {
    Object.defineProperty(globalThis, 'localStorage', { configurable: true, get() { access++; throw Error('Storage accessed') } })
    choose(makeSource({ id: 'other', own: false, about: '', label: '', today: '2030-04-05', estimate: 500 }, () => { throw Error('Live rides accessed') }))
    assert.deepEqual(replayMorning(archive, morning, 'aerobic'), expected)
    assert.equal(access, 0)
  } finally {
    choose(source)
    if (store) Object.defineProperty(globalThis, 'localStorage', store)
    else Reflect.deleteProperty(globalThis, 'localStorage')
  }
})

test('absence, missing files, commutes, and missing threshold values stay distinct', () => {
  assert.equal(replayMorning({ today, rides: [ride(0)] }, morning), null)
  assert.equal(replayMorning({ today, rides: [ride(-1, NaN)] }, morning), null)
  assert.equal(recordedDay(archive, morning).kind, 'No recording')
  assert.equal(recordedDay({ ...archive, missingDates: [morning] }, morning).kind, 'Missing file')
  const commute = recordedDay({ today, rides: [{ ...ride(0), commute: true }] }, morning)
  assert.equal(commute.kind, 'Commute')
  assert.equal(commute.day, undefined)
})

function intervals(count: number): RideSummary {
  const r = summarize({ ...ride(0), stream: { watts: Array(3600).fill(160), hr: Array(3600).fill(130) } })
  r.facts!.workout = { id: '4 x 8', kind: '8 min', label: 'Intervals',
    blocks: Array.from({ length: count }, (_, i) => ({ start: i * 600, w: 250, secs: 480, reps: 1, hr: 150 })) }
  return r
}

test('a matching format, comparable repeats, and a fixed power prescription are separate checks', () => {
  const m = replayMorning(archive, morning)!
  const a = recordedDay({ today, rides: [intervals(4)] }, morning)
  const planned = { ...m, workout: { ...m.workout, target: { ...m.workout.target!, type: '4 x 8' as const },
    feel: false, blocks: 4, watts: 240, steps: [{ secs: 480, watts: 240, hard: true, text: 'Effort' }] } }
  assert.equal(compareWorkout(planned, a)?.difference, 10)
  assert.equal(compareWorkout(planned, { ...a, missing: 1 })?.sameFormat, true)
  assert.equal(compareWorkout(planned, { ...a, missing: 1 })?.difference, null)
  assert.equal(compareWorkout(planned, { ...a, race: true }), null)
  assert.equal(compareWorkout(planned, { ...a, intervals: [intervals(4), intervals(4)] }), null)
  assert.equal(compareWorkout(planned, { ...a, intervals: [intervals(3)] })?.difference, null)
  const alternative = compareWorkout({ ...planned, workout: { ...planned.workout, feel: true, watts: NaN } }, a)
  assert.equal(alternative?.prescribed, false)
  assert.equal(alternative?.target, m.estimates['4 x 8'])
})

test('follow-up fixes the original heart rate, needs six completed weeks and multiple dates and flags meter changes', () => {
  const rows = [-43, -42, -10, -1, 0, 20, 41, 42].map(i => summarize({ ...ride(i),
    stream: { watts: Array(3600).fill(i < 0 ? 150 : 170), hr: Array(3600).fill(130) } }))
  const data = { today: date(42), rides: rows }
  const both = followUp(data, morning, 130)
  assert.equal(both.status, 'ready')
  assert.equal(both.before.power, 150)
  assert.equal(both.after.power, 170)
  assert.equal(both.after.count, 3)
  const sparse = followUp(data, morning, 140)
  assert.equal(sparse.status, 'ready')
  assert.equal(sparse.before.power, null)
  assert.equal(followUp({ ...data, today: date(41) }, morning, 130).status, 'early')
  assert.equal(followUp({ ...data, meterChanged: date(20) }, morning, 130).status, 'meter')
})

test('weekly replay distinguishes the initial plan, later changes and recorded hard days', () => {
  const rows = Array.from({ length: 8 }, (_, i) => [0, 1, 2, 4, 5].map(d =>
    ({ ...ride(d - 7 * (i + 1)), minutes: 90, race: d === 0 || d === 4 }))).flat()
  const thu = { ...summarize({ ...ride(2), stream: { watts: Array(2000).fill(260), hr: Array(2000).fill(147) } }), ftpAfter: 220 }
  const spin = summarize({ ...ride(2), id: 'spin', start: date(2) + 'T17:00:00', minutes: 15,
    stream: { watts: Array(900).fill(100), hr: Array(900).fill(105) } })
  const a = { today, rides: [...rows, { ...ride(0), race: true }, thu, spin, { ...ride(4), race: true }] }
  const week = replayWeek(a, dayOf(morning), true, d => replayMorning(a, d))
  assert.deepEqual(week.counts, { opening: 2, daily: 1, recorded: 3 })
  assert.equal(week.days[1]!.plan!.allowance, 2)
  assert.equal(week.days[1]!.plan!.rollingLimit, 3)
  assert.equal(week.days[3]!.recorded!.main?.id, thu.id)
  assert.equal(week.days[5]!.opening, 'hard')
  assert.match(week.days[5]!.plan!.reason, /Tuesday and Thursday/)
  const blind = replayWeek(a, dayOf(morning), false, d => {
    assert.ok(d <= morning)
    return replayMorning(a, d)
  })
  assert.deepEqual(blind.counts, { opening: 2, daily: 1, recorded: null })
  assert.ok(blind.days.every(d => !d.recorded))
  assert.ok(blind.days.slice(2).every(d => !d.plan))
})

test('only explicit interval tags count, and unrelated tags stay private', () => {
  for (const tags of [undefined, null, 'intervals', [7, null], ['long-intervals', 'sprints', 'threshold', '30-15s']]) {
    assert.equal(intervalLabel(tags), undefined)
  }
  assert.equal(intervalLabel(['private', ' Intervals ']), 'Intervals')
  assert.equal(intervalLabel(['VO2max', '30-15S', 'intervals']), '30/15')
})

test('an interval tag identifies a workout without adding a hard day, repeat powers or a target', () => {
  const plain = summarize({ ...ride(0), stream: { watts: Array(3600).fill(155), hr: Array(3600).fill(123) } })
  const tagged = { ...plain, intervalTag: '4 × 8 min' }
  assert.equal(enduranceRide(plain), true)
  assert.equal(enduranceRide(tagged), false)
  assert.ok(intervalRide(tagged) && tagOnly(tagged))
  assert.equal(tagged.facts?.workout, null)
  assert.deepEqual(sessionsOf([tagged], '4 x 8', today), [])
  const { recent } = trainingBlocks([tagged], morning, 'six', null, 123)
  assert.equal(recent.workouts, 1)
  assert.deepEqual(recent.repeats, [])
  const full = { today, rides: [...history, tagged] }
  const plan = replayMorning(archive, morning)!
  assert.deepEqual(replayMorning(full, morning), plan)
  const recorded = recordedDay(full, morning)
  assert.equal(recorded.kind, 'Intervals')
  assert.equal(recorded.day?.hard, false)
  assert.equal(compareWorkout(plan, recorded), null)
  const hard = { ...tagged, facts: { ...tagged.facts!, above: 900 } }
  assert.equal(recordedDay({ today, rides: [hard] }, morning).day?.hard, true)
})

test('race and commute take precedence over a tag, and missing power stays missing', () => {
  const tagged = { ...ride(0), intervalTag: 'Intervals' }
  const race = { ...tagged, race: true }, commute = { ...tagged, commute: true }
  assert.equal(intervalRide(race), false)
  assert.equal(intervalRide(commute), false)
  const todayOnly = (r: RideSummary) => recordedDay({ today, rides: [r] }, morning)
  assert.equal(todayOnly(race).kind, 'Race')
  assert.equal(todayOnly(commute).kind, 'Commute')
  const known = todayOnly(tagged)
  assert.equal(known.kind, 'Intervals')
  assert.equal(known.power, false)
  assert.equal(compareWorkout(replayMorning(archive, morning)!, known), null)
})

test('measured repeats count once with or without a tag and keep their own format', () => {
  const watts = Array.from({ length: 4 }, () => [...Array(480).fill(244), ...Array(120).fill(110)]).flat()
  const measured = summarize({ ...ride(0), stream: { watts, hr: Array(watts.length).fill(154) } })
  for (const r of [measured, { ...measured, intervalTag: 'Sprints' }]) {
    assert.equal(intervalRide(r), true)
    assert.equal(tagOnly(r), false)
    assert.equal(sessionsOf([r], '4 x 8', today).length, 1)
    const { recent } = trainingBlocks([r], morning, 'six', null, 125)
    assert.equal(recent.workouts, 1)
    assert.equal(recent.repeats.length, 1)
  }
})
