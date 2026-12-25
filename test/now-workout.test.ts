import './fixed-date.ts'
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { summarize, type RideSummary } from '../src/calc/evaluate.ts'
import { buildSteps, minSeconds, type WorkoutId } from '../src/calc/library.ts'
import { dayOf, isoOf } from '../src/calc/plan.ts'
import { recorded, upcoming } from '../src/ui/next-workout.ts'
import { recentPair } from '../src/ui/now-summary.ts'
import { answer, askAfter, askMorning, changeAnswer, comingWeek, noteAsked, pressTired, readKept, undoTired, workoutOn } from '../src/ui/plan-choices.ts'
import { choose, makeSource } from '../src/ui/state.ts'

const today = '2026-12-16', date = dayOf(today)
const box = new Map<string, string>()
Object.defineProperty(globalThis, 'localStorage', { configurable: true, value: {
  getItem: (key: string) => box.get(key) ?? null, setItem: (key: string, value: string) => box.set(key, value)
} })
let counter = 0
function setup(rides: RideSummary[]) {
  box.clear()
  choose(makeSource({ id: `now-${counter++}`, label: 'Rider', about: '', today, estimate: 230, own: false }, () => rides))
  const k = readKept()
  k.week = { hours: [0, 0, 1.5, 0, 1.5, 0, 1], most: 1, longest: 1.5, total: 4, hardDays: ['Wed'] }
  k.most = 1
  return k
}
function ride(id: string, days = 0, type?: WorkoutId) {
  const watts = type ? buildSteps(type, 218, minSeconds(type) / 3600, 230).flatMap(s => Array(s.secs).fill(s.watts)) : []
  return summarize({ id, date: isoOf(date - days), name: id, indoor: true, minutes: type ? watts.length / 60 : 8, ftp: 230, stream: type ? { watts, hr: [] } : null })
}

test('Now previews exactly seven dates without saving a prescription or changing tomorrow', () => {
  const k = setup([])
  k.training.focus = 'aerobic'
  k.training.favorite = 'fast'
  k.training.power = { cp: 240, reserve: 18 }
  const c = comingWeek(k), week = upcoming(k, c)
  assert.deepEqual(week.map(w => w.date), Array.from({ length: 7 }, (_, n) => isoOf(date + n)))
  assert.deepEqual(week[0]!.steps.filter(s => s.hard).slice(0, 2).map(s => s.watts), [330, 285])
  for (const [i, w] of week.entries()) {
    assert.deepEqual(w.steps, workoutOn(c.plan[i]!, c).steps)
    assert.doesNotMatch(w.explanation, /NaN|undefined|null/)
  }
  assert.equal(box.size, 0)
  assert.deepEqual(k.asked, {})
})

test('a short ride with no power occupies today and leaves six dates to preview', () => {
  const rows = [ride('short'), { ...ride('commute'), commute: true }, ride('yesterday', 1)]
  const k = setup(rows), c = comingWeek(k), week = upcoming(k, c)
  const done = recorded(rows, today)!
  assert.equal(done.minutes, 8)
  assert.equal(done.main.id, 'short')
  assert.equal(done.main.facts, null)
  assert.equal(week.length, 6)
  assert.equal(week[0]!.date, isoOf(date + 1))
  assert.equal(week.at(-1)!.date, isoOf(date + 6))
  noteAsked(k, c); assert.equal(k.asked[isoOf(c.today)], undefined)
  assert.equal(askMorning(k, c), false)
})

test('the recap groups multiple recordings without turning a race or commute into a workout rating', () => {
  const commute = { ...ride('commute', 0, 'twelve'), commute: true }
  const k = setup([commute])
  assert.equal(askAfter(k, comingWeek(k)), null)
  assert.equal(recorded([commute], today), null)
  const race = { ...ride('race', 0, 'twelve'), race: true }
  const rows = [ride('extra'), race, commute, ride('workout', 1, 'two')]
  const p = setup(rows), d = recorded(rows, today)!
  assert.equal(d.main.id, 'race')
  assert.equal(d.rows.length, 2)
  assert.equal(d.minutes, 68)
  assert.equal(askAfter(p, comingWeek(p))?.ride.id, 'workout')
})

test('a date with two interval recordings cannot be rated as a single planned session', () => {
  const k = setup([ride('first', 0, 'two'), ride('second', 0, 'twelve')])
  assert.equal(askAfter(k, comingWeek(k)), null)
})

test('a workout comparison requires matching pacing, setting, interval count and an earlier date', () => {
  const match = ride('match', 10, 'twelve')
  const rows = [ride('future', -1, 'twelve'), ride('latest', 1, 'twelve'), ride('same day', 1, 'twelve'),
    ride('longer', 2, 'long'), { ...ride('outside', 3, 'twelve'), indoor: false }, match]
  assert.equal(recentPair(rows, today)!.before?.id, 'match')
  assert.equal(recentPair(rows.slice(0, -1), today)!.before, undefined)
  assert.equal(recentPair([ride('easy')], today), null)
})

test('rest, race and recovery stay visible even when another workout is coming', () => {
  const k = setup([])
  for (const what of ['off', 'ill', 'race'] as const) {
    k.marks[today] = { what, main: false, hours: 1 }
    const w = upcoming(k, comingWeek(k))[0]!
    assert.equal(w.day.kind, what === 'race' ? 'race' : 'rest')
    assert.equal(w.steps.length, 0)
  }
  delete k.marks[today]
  const start = upcoming(k, comingWeek(k))[0]!
  const tired = pressTired(k, today)
  assert.equal(upcoming(tired, comingWeek(tired))[0]!.day.kind, 'easy')
  undoTired(tired, today)
  assert.deepEqual(upcoming(tired, comingWeek(tired))[0], start)
  const sore = answer(k, 7, 7)
  assert.equal(upcoming(sore, comingWeek(sore))[0]!.day.kind, 'easy')
  changeAnswer(sore)
  assert.deepEqual(upcoming(sore, comingWeek(sore))[0], start)
})
