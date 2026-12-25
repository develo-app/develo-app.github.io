import './fixed-date.ts'
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { nextGoal, readiness, type GoalSession } from '../src/calc/adapt.ts'
import { summarize, type RideSummary } from '../src/calc/evaluate.ts'
import { buildSteps, LIBRARY, minSeconds } from '../src/calc/library.ts'
import { dayOf, isoOf, isInterval, planFaults, type Interval } from '../src/calc/plan.ts'
import { allowed, FORMATS, readTraining, trainingDefaults, workoutRecord, type Focus } from '../src/calc/training.ts'
import { nextWorkout } from '../src/ui/next-workout.ts'
import { answer, cleanPlan, comingWeek, noteAsked, pressTired, readKept, rememberWorkout, saveKept, workoutOn } from '../src/ui/plan-choices.ts'
import { choose, makeSource } from '../src/ui/state.ts'

const box = new Map<string, string>()
Object.defineProperty(globalThis, 'localStorage', { configurable: true, value: {
  getItem: (key: string) => box.get(key) ?? null, setItem: (key: string, value: string) => box.set(key, value)
} })
const today = '2026-12-16', day = dayOf(today)
let sequence = 0
function setup(focus: Focus, rides: RideSummary[] = []) {
  const rider = makeSource({ id: 'week' + sequence++, today, label: 'Test', about: '', estimate: 230, own: false }, () => rides)
  choose(rider)
  const k = readKept()
  k.training.focus = focus
  k.week = { hours: [0, 0, 1.5, 0, 1.5, 0, 0], total: 3, longest: 1.5, most: 1, hardDays: ['Wed'] }
  k.most = 1
  k.byFeel = false
  return { k, rider }
}
function ride(id: Interval, age = 7, indoor = true): RideSummary {
  const watts = buildSteps(id, LIBRARY[id].start * 230, minSeconds(id) / 3600, 230).flatMap(s => Array(s.secs).fill(s.watts))
  return summarize({ id: id + age, date: isoOf(day - age), name: 'test', indoor, minutes: watts.length / 60, ftp: 230, stream: { watts, hr: [] } })
}

test('VO₂max includes hard starts and 30/15s, with shared history for repeat surges', () => {
  const { k } = setup('aerobic', [ride('30/15')])
  const c = comingWeek(k)
  for (const id of ['30/15', 'fast'] as const) assert.ok(c.options[day]!.options.includes(id))
  assert.equal(c.plan[0]!.session, '30/15')
  k.training.focus = 'surge'
  assert.deepEqual(comingWeek(k).history['30/15'], c.history['30/15'])
  k.training.where = 'out'
  assert.equal(comingWeek(k).history['30/15'].length, 0)
  assert.equal(readTraining({ focus: 'fast' as Focus }).focus, 'usual')
})

test('a regular rider choosing sprint finish gets sprints, with no prescribed sprint watts', () => {
  const { k } = setup('sprint')
  k.minutes[today] = 60
  const c = comingWeek(k), w = workoutOn(c.plan[0]!, c)
  assert.equal(w.target?.type, 'sprint')
  assert.equal(w.hours, 1)
  assert.ok(w.feel && Number.isNaN(w.watts))
  assert.equal(w.steps.filter(s => s.hard && s.free && !s.reference).length, 12)
  k.training.noSprints = true
  assert.ok(comingWeek(k).plan.every(d => d.kind !== 'hard'))
  k.training.noSprints = false
  k.training.experience = 'new'
  assert.ok(comingWeek(k).plan.every(d => d.kind !== 'hard'))
})

test('preferences, one-day choices and power inputs persist separately for each rider', () => {
  const { k, rider } = setup('aerobic')
  k.training.favorite = 'fast'
  k.training.power = { cp: 240, reserve: 18, map: 300 }
  k.minutes[today] = 45
  assert.equal(comingWeek(k).plan[0]!.session, 'fast')
  k.picks[today] = 'even'
  assert.ok(saveKept(k))
  assert.equal(comingWeek(readKept()).plan[0]!.session, 'even')
  assert.deepEqual(setup('usual').k.training, trainingDefaults())
  choose(rider)
  assert.deepEqual(readKept().training, k.training)
  const stored = readKept()
  stored.training.avoid = ['even']
  const c = comingWeek(stored)
  assert.equal(c.plan[0]!.session, 'fast')
  assert.deepEqual(workoutOn(c.plan[0]!, c).steps.filter(s => s.hard).slice(0, 2).map(s => s.watts), [330, 285])
  assert.deepEqual(readTraining({ power: { cp: -3, map: Infinity, s6: 888 }, avoid: ['ten', 'ten'], favorite: 'ten' }).power, {})
  const clean = cleanPlan({ training: { focus: 'constructor' }, minutes: { [today]: 0 }, picks: { [today]: 'toString' } })
  assert.ok(!('training' in clean || 'picks' in clean || 'minutes' in clean))
})

test('tired and morning answers move the actual selected format and clear stale targets', () => {
  const { k } = setup('aerobic')
  k.training.favorite = 'fast'
  assert.ok(noteAsked(k, comingWeek(k)))
  for (const tired of [pressTired(structuredClone(k), today), answer(structuredClone(k), 7, 7)]) {
    const c = comingWeek(tired)
    assert.equal(c.plan[0]!.kind, 'easy')
    assert.equal(c.plan[2]!.session, 'fast')
    assert.equal(c.swaps[0]?.workout, 'fast')
    noteAsked(tired, c)
    assert.equal(tired.asked[today], undefined)
    assert.ok(!rememberWorkout(tired, c, c.plan[2]!), 'the days ahead are kept already')
    saveKept(tired)
    assert.equal(readKept().asked[isoOf(day + 2)]?.workout, 'fast')
    assert.equal(nextWorkout(true)?.day.kind, 'easy')
    assert.equal(nextWorkout()?.day.session, 'fast')
  }
})

test('a hard or incomplete ride cannot lead to a longer automatic follow-up', () => {
  const last = ride('twelve'), { k } = setup('sustain', [last])
  k.training.steady = 'same'
  assert.equal(comingWeek(k).plan[0]!.session, 'twelve')
  k.said[last.id] = { date: last.date, effort: 9 }
  k.training.favorite = 'twelve'
  const c = comingWeek(k)
  assert.equal(c.options[day]!.reason, 'lighter')
  assert.equal(c.plan[0]!.session, 'two')
  k.training.avoid = ['two']
  assert.equal(comingWeek(k).plan[0]!.kind, 'easy')
  const s: GoalSession = { date: last.date, planned: 4, done: 4, watts: 280, fade: 0, feel: true, effort: 10 }
  const normal = readiness([], [{ date: today, fatigue: 3, soreness: 3 }], today)
  const tired = readiness([], [{ date: today, fatigue: 7, soreness: 7 }], today)
  const interrupted = { ...s, done: 3, target: 260, fade: 10, why: 'other' as const, feel: false }
  assert.equal(nextGoal('four', [interrupted], normal, today, 230).watts, 260)
  assert.equal(nextGoal('four', [s], normal, today, 230).change, 'up', 'by feel means as hard as possible')
  assert.equal(nextGoal('four', [{ ...s, effort: 7 }], tired, today, 230).change, 'same')
})

test('a mismatched prescription stays excluded throughout the ride history window', () => {
  const last = ride('twelve', 29), { k } = setup('sustain', [last])
  k.asked[last.date] = { workout: 'long', blocks: 4, watts: 221, waits: false }
  k.asked[isoOf(day - 366)] = k.asked[last.date]!
  assert.equal(comingWeek(k).history.twelve.length, 0)
  saveKept(k)
  assert.deepEqual(Object.keys(readKept().asked), [last.date])
  assert.equal(comingWeek(readKept()).history.twelve.length, 0)
  const ambiguous = setup('sustain', [last, ride('two', 29), ride('long', -1)])
  assert.equal(comingWeek(ambiguous.k).matched.length, 0)
  const tagged = { ...ride('two', 29), facts: null, intervalTag: 'Intervals' }
  const mixed = setup('sustain', [last, tagged])
  assert.equal(comingWeek(mixed.k).matched.length, 0)
  const separate = setup('sustain', [last, { ...tagged, date: isoOf(day - 28) }])
  assert.equal(comingWeek(separate.k).matched.length, 1)
})

test('the longest formats require a matching full ride and racing experience for embedded sprints', () => {
  const { k } = setup('sit', [ride('embedded'), ride('long', 12)])
  k.training.steady = 'same'
  const history = comingWeek(k).history
  assert.ok(!allowed(k.training, history).includes('embedded'))
  k.training.experience = 'racer'
  assert.ok(allowed(k.training, history).includes('embedded'))
  k.training.focus = 'sustain'
  assert.ok(allowed(k.training, history).includes('long'))
  assert.ok(!allowed(k.training, { ...history, long: [] }).includes('long'))
  const held: GoalSession = { date: today, planned: 3, done: 3, watts: 216, fade: 1 }
  assert.ok(allowed(k.training, { ...history, long: [], twelve: [held, held] }).includes('long'))
  assert.ok(!allowed(k.training, { ...history, long: [], twelve: [held, { ...held, done: 2 }] }).includes('long'))
})

test('a second open day can use another format and a day with less time gets a full workout', () => {
  const { k } = setup('sustain')
  k.most = 2
  k.training.steady = 'same'
  k.week!.hardDays = ['Wed', 'Fri']
  assert.deepEqual(comingWeek(k).plan.filter(d => d.kind === 'hard').map(d => d.session), ['twelve', 'two'])
  k.minutes[today] = 60
  assert.equal(comingWeek(k).plan[0]!.session, 'twelve')
  k.minutes[today] = 45
  assert.equal(comingWeek(k).plan[0]!.session, 'two')
  k.minutes[today] = 25
  assert.notEqual(comingWeek(k).plan[0]!.kind, 'hard')
})

test('goals and time limits never override rest, a race, a taper or the weekly budget', () => {
  for (const focus of Object.keys(FORMATS) as Focus[]) for (const cap of [25, 30, 33, 41, 42, 45, 55, 56, 60, 73, 90]) {
    const { k } = setup(focus)
    k.minutes[today] = cap
    k.week!.total = 2
    k.most = 2
    for (const mark of ['none', 'ill', 'race', 'off', 'taper'] as const) {
      k.marks = mark === 'none' ? {} : mark === 'taper' ? { [isoOf(day + 5)]: { what: 'race', hours: 1, priority: 'A' } } : { [today]: { what: mark, hours: null } }
      const c = comingWeek(k)
      assert.deepEqual(planFaults(c.plan, c.start, c.used, c.marks, c.done), [], `${focus} ${cap} ${mark}`)
      if (mark !== 'none' && mark !== 'taper') assert.notEqual(c.plan[0]!.kind, 'hard')
      if (mark !== 'race') assert.ok(c.plan[0]!.hours <= cap / 60 + 1e-8)
      for (const d of c.plan) {
        const w = workoutOn(d, c)
        if (d.kind !== 'hard') continue
        assert.ok(isInterval(d.session) && FORMATS[focus].includes(d.session))
        assert.equal(w.steps.reduce((n, s) => n + s.secs, 0), Math.round(3600 * d.hours))
        assert.ok(minSeconds(d.session, w.blocks) <= d.hours * 3600 + 1e-6)
      }
    }
  }
})

test('a repeatable VO₂max workout outranks a single newer match until the rider changes their mind', () => {
  const { k, rider } = setup('aerobic', [ride('fast', 16), ride('fast', 39), ride('30/15', 9)])
  const c = comingWeek(k)
  assert.equal(c.plan[0]!.session, 'fast')
  assert.equal(c.options[day]!.reason, 'consistent')
  assert.deepEqual(c.records.fast.rides.map(s => s.date), [isoOf(day - 16), isoOf(day - 39)])
  assert.equal(c.records.fast.rated, 0)
  k.training.useHistory = false
  const standard = comingWeek(k)
  assert.equal(standard.plan[0]!.session, '4 x 8')
  assert.deepEqual(standard.goals, c.goals)
  assert.deepEqual(standard.plan.map(d => [d.kind, d.hours]), c.plan.map(d => [d.kind, d.hours]))
  assert.ok(saveKept(k))
  assert.equal(setup('aerobic').k.training.useHistory, true)
  choose(rider)
  assert.equal(readKept().training.useHistory, false)
  k.training.useHistory = true
  k.training.avoid = ['fast']
  assert.equal(comingWeek(k).plan[0]!.session, '30/15')
  k.training.avoid = []
  k.training.favorite = 'even'
  assert.equal(comingWeek(k).plan[0]!.session, 'even')
  k.picks[today] = 'five'
  assert.equal(comingWeek(k).plan[0]!.session, 'five')
  k.marks[today] = { what: 'off', hours: null }
  assert.equal(comingWeek(k).plan[0]!.kind, 'rest')
})

test('ratings matter for otherwise comparable choices and only belong to the right ride', () => {
  const a = ride('30/15', 14), older = ride('30/15', 40)
  const { k } = setup('aerobic', [a, older, ride('fast', 9), ride('fast', 30)])
  const choice = () => comingWeek(k).plan[0]!.session
  assert.equal(choice(), 'fast')
  k.said[a.id] = { date: a.date, effort: 7 }
  assert.equal(choice(), '30/15')
  k.said[a.id] = { date: a.date, effort: 9 }
  assert.equal(choice(), 'fast')
  for (const said of [{ date: a.date, effort: 7, skip: true }, { date: today, effort: 7 }]) {
    k.said[a.id] = said
    assert.equal(choice(), 'fast')
    assert.equal(comingWeek(k).records['30/15'].rated, 0)
  }
  k.said[older.id] = { date: older.date, effort: 7 }
  assert.equal(comingWeek(k).records['30/15'].rated, 0)
})

test('recent history leaves out shortened plans, interruptions, tired days, other settings and ambiguous dates', () => {
  const rows = [7, 11, 15, 19, 23, 27, 31, 35, 39].map(n => ride('four', n))
  rows[5]!.race = true
  rows[6]!.commute = true
  const { k } = setup('aerobic', [...rows, ride('fast', 23), ride('four', 12, false), ride('four', -1)])
  k.training.where = 'in'
  k.asked[rows[0]!.date] = { workout: 'four', blocks: 2, watts: 250, waits: false }
  k.said[rows[1]!.id] = { date: rows[1]!.date, why: 'other', effort: 10 }
  k.tired.push({ by: 'rider', date: rows[2]!.date, pressed: rows[2]!.date, workout: 'four', to: null, hours: null })
  k.asked[rows[3]!.date] = { workout: 'fast', blocks: 4, watts: 250, waits: false }
  assert.deepEqual(comingWeek(k).records.four.rides.map(x => x.date), [rows[7]!.date, rows[8]!.date])
})

test('only consecutive full workouts at the requested power count, with separate rules for sprints and decreasing intervals', () => {
  const s = (days: number, extra: Partial<GoalSession> = {}): GoalSession =>
    ({ date: isoOf(day - days), done: 4, planned: 4, fade: 0, watts: 245, target: 250, ...extra })
  const count = (...h: GoalSession[]) => workoutRecord('four', h, day, new Set()).consecutive
  assert.equal(count(s(84), s(83), s(14), s(-1)), 2)
  assert.equal(count(s(40), s(31), s(13), s(6)), 3)
  for (const bad of [{ fade: 5 }, { fade: -10 }, { watts: 244 }, { done: 3 }, { effort: 9 }, { why: 'tooHard' as const }]) {
    assert.equal(count(s(17), s(12, bad), s(6)), 1)
    assert.equal(count(s(12), s(6, bad)), 0)
  }
  const sprint = s(9, { effort: 10, fade: 17 })
  assert.equal(workoutRecord('ten', [sprint], day, new Set()).consecutive, 1)
  assert.equal(workoutRecord('down', [{ ...sprint, planned: 8, done: 8, effort: 7 }], day, new Set()).consecutive, 1)
})

test('a time interruption never turns into a failed workout, and an old pattern cannot displace recovery', () => {
  const last = ride('twelve', 7), { k } = setup('sustain', [last, ride('3 x 15', 15), ride('3 x 15', 27)])
  k.training.steady = 'same'
  k.said[last.id] = { date: last.date, effort: 10, why: 'other' }
  assert.equal(comingWeek(k).plan[0]!.session, '3 x 15')
  k.said[last.id] = { date: last.date, effort: 10, why: 'tooHard' }
  assert.equal(comingWeek(k).plan[0]!.session, 'two')
  k.training.avoid = ['two']
  assert.equal(comingWeek(k).plan[0]!.kind, 'easy')
  k.picks[today] = '3 x 15'
  assert.equal(comingWeek(k).plan[0]!.session, '3 x 15')
})

test('the usual rotation stays intact and evidence expires for selection before it disappears from the record', () => {
  const rides = [ride('30/15', 43), ride('30/15', 45)]
  const { k } = setup('aerobic', rides)
  const c = comingWeek(k)
  assert.equal(c.records['30/15'].consecutive, 2)
  assert.equal(c.plan[0]!.session, '4 x 8')
  const usual = setup('usual', [ride('30/15', 8), ride('30/15', 15)]).k
  const on = comingWeek(usual)
  usual.training.useHistory = false
  assert.deepEqual(on.plan, comingWeek(usual).plan)
})

test('two hard days can use two successful formats without predicting that the first one was finished', () => {
  const { k } = setup('aerobic', [ride('30/15', 10), ride('30/15', 31), ride('fast', 12)])
  k.most = 2
  k.week!.hardDays = ['Wed', 'Fri']
  const c = comingWeek(k)
  assert.deepEqual(c.plan.filter(d => d.kind === 'hard').map(d => d.session), ['30/15', 'fast'])
  assert.equal(c.records['30/15'].rides.length, 2)
  assert.equal(c.options[day + 2]!.reason, 'familiar')
  k.minutes[today] = 45
  assert.equal(comingWeek(k).plan[0]!.session, 'fast')
  k.marks[isoOf(day + 5)] = { what: 'race', priority: 'A', hours: 1 }
  const next = comingWeek(k)
  for (const d of next.plan) if (d.blocks !== null) assert.equal(next.options[d.date]!.reason, 'taper')
})

test('the longer intervals build up unless the rider chooses to repeat them', () => {
  const { k } = setup('sustain', [ride('twelve')]), c = comingWeek(k)
  assert.equal(k.training.steady, 'threshold'); assert.equal(c.plan[0]!.session, '3 x 15'); assert.equal(c.options[day]!.reason, 'step')
  k.training.steady = 'same'; assert.equal((cleanPlan(k) as { training: { steady: string } }).training.steady, 'same')
})
