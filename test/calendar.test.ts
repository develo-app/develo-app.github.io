import './fixed-date.ts'
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { calendarFile } from '../src/calc/calendar-file.ts'
import { summarize, type RideSummary } from '../src/calc/evaluate.ts'
import { dayOf, isoOf, planFaults } from '../src/calc/plan.ts'
import { changeEvent, moveRide, resetMoves, type CalendarChange } from '../src/ui/calendar-actions.ts'
import { comingWeek, readKept, saveKept, cleanPlan, pressTired } from '../src/ui/plan-choices.ts'
import { choose, makeSource } from '../src/ui/state.ts'
import { nextWorkout } from '../src/ui/next-workout.ts'

const box = new Map<string, string>()
Object.defineProperty(globalThis, 'localStorage', { configurable: true, value: {
  getItem: (key: string) => box.get(key) ?? null, setItem: (key: string, value: string) => box.set(key, value),
} })
const today = '2026-12-16', start = dayOf(today)
const iso = (day: number) => isoOf(start + day)
let index = 0
function setup(rides: RideSummary[] = []) {
  box.clear()
  choose(makeSource({ id: 'calendar-' + ++index, today, label: 'Test', about: '', estimate: 230, own: false }, () => rides))
  const k = readKept()
  k.week = { hours: [1, 1.5, 1.5, 1.5, 1, 2, 1.5], total: 10, longest: 2, most: 2, hardDays: ['Wed', 'Sat'] }
  k.most = 2
  return k
}

function valid(change: CalendarChange) {
  if (!change.ok) assert.fail(change.reason)
  const { after: c } = change
  assert.deepEqual(planFaults(c.plan, c.start, c.used, c.marks, c.done), [])
  return change
}

test('moving a workout is a preview until saved, survives reload and agrees with Now', () => {
  const k = setup(), before = comingWeek(k), original = structuredClone(k)
  const { after, kept } = valid(moveRide(k, before, start, start + 1))
  assert.deepEqual(k, original); assert.equal(box.size, 0)
  assert.equal(after.plan[0]!.kind, 'easy')
  assert.equal(after.plan[1]!.session, before.plan[0]!.session)
  assert.deepEqual(after.week, before.week)
  assert.ok(saveKept(kept))
  const stored = readKept()
  assert.deepEqual(comingWeek(stored).plan, after.plan)
  assert.deepEqual(nextWorkout()!.day, after.plan[1])
  assert.deepEqual(valid(resetMoves(stored)).after.plan, before.plan)
})

test('the preview includes any other workout that has to move to leave a recovery day', () => {
  const k = setup(), c = comingWeek(k)
  assert.equal(c.plan[3]!.kind, 'hard')
  const { after } = valid(moveRide(k, c, start, start + 2))
  assert.equal(after.plan[2]!.kind, 'hard')
  assert.notEqual(after.plan[3]!.kind, 'hard')
  assert.equal(after.plan.filter(d => d.kind === 'hard').length, 2)
  for (const from of c.plan) for (const to of c.plan) {
    const change = moveRide(k, c, from.date, to.date)
    if (change.ok) valid(change)
  }
})

test('a shorter day can use another eligible format and never exceed the time available', () => {
  const k = setup(), c = comingWeek(k)
  const { after, kept } = valid(moveRide(k, c, start, start + 1, { minutes: 60, session: 'four' }))
  assert.equal(after.plan[1]!.session, 'four')
  assert.ok(after.plan[1]!.hours <= 1)
  assert.equal(kept.minutes[iso(1)], 60)
  assert.equal(moveRide(k, c, start, start + 1, { minutes: 25 }).ok, false)
  assert.equal(moveRide(k, c, start, start + 1, { minutes: 120 }).ok, false)
  assert.equal(moveRide(k, c, start, start + 1, { session: 'sprint' }).ok, false)
})

test('illness, fatigue, unavailable days, adjacent races and changed constraints invalidate moves', () => {
  for (const what of ['ill', 'off', 'race', 'limited'] as const) {
    const k = setup()
    k.marks[iso(1)] = { what, main: false, hours: null }
    assert.equal(moveRide(k, comingWeek(k), start, start + 1).ok, false)
  }
  const k = setup(), c = comingWeek(k)
  const moved = valid(moveRide(k, c, start, start + 1)).kept
  moved.marks[iso(2)] = { what: 'race', main: false, hours: 1 }
  assert.notEqual(comingWeek(moved).plan[1]!.kind, 'hard')
  saveKept(moved)
  assert.equal(readKept().moves, undefined)
  const tired = pressTired(k, today)
  assert.equal(moveRide(tired, comingWeek(tired), start, start + 1).ok, false)
  k.marks[iso(7)] = { what: 'race', main: false, hours: 1 }
  assert.equal(moveRide(k, comingWeek(k), start, start + 6).ok, false)
})

test('priority climb preparation preserves named events, reduces riding and honors an explicit training choice', () => {
  const k = setup(), c = comingWeek(k), date = iso(10)
  const e = { date, main: true, hours: 2, name: 'Hill challenge', climb: 'road/9', focus: 'sustain' as const }
  const { after, kept } = valid(changeEvent(k, c, e))
  assert.equal(after.taper.days.length, 7)
  assert.ok(after.plan[1]!.hours < c.plan[1]!.hours)
  for (const d of after.plan) if (d.kind === 'hard') assert.equal(d.blocks, 2)
  assert.equal(k.training.focus, 'usual'); assert.equal(kept.training.focus, 'sustain')
  saveKept(kept)
  const saved = readKept()
  assert.deepEqual(saved.marks[date], { what: 'race', name: e.name, climb: e.climb, main: true, hours: 2 })
  const moved = valid(changeEvent(saved, after, { ...e, date: iso(3) }, date))
  assert.equal(moved.after.plan[3]!.session, e.name)
  assert.equal(moved.kept.marks[date], undefined)
  assert.notEqual(moved.after.plan[2]!.kind, 'hard')
  assert.notEqual(moved.after.plan[4]!.kind, 'hard')
  assert.equal(valid(changeEvent(moved.kept, moved.after, null, iso(3))).after.taper.days.length, 0)
})

test('rejects stale, conflicting or invalid dates and discards malformed calendar data', () => {
  const k = setup()
  k.marks[today] = { what: 'off', hours: null, main: false }
  const c = comingWeek(k)
  for (const date of [today, '2027-02-31', '', iso(-1), iso(366)]) assert.equal(changeEvent(k, c, { date, hours: null, main: false }).ok, false)
  const cleaned = cleanPlan({ moves: { [today]: { session: 'unknown', hours: 1 }, [iso(1)]: { session: 'Easy', hours: -1 } } })
  assert.ok(!('moves' in cleaned))
})

test('an explicitly supplied ride history controls every calculation, including today’s start date', () => {
  const ride = summarize({ id: 'r', date: today, name: 'Ride', indoor: true, minutes: 60, stream: { watts: Array(3600).fill(190), hr: [] } })
  const k = setup([ride])
  assert.equal(comingWeek(k).start, start + 1)
  const without = comingWeek(k, [])
  assert.equal(without.start, start); assert.equal(without.days.length, 0)
  assert.deepEqual(without.plan, comingWeek(setup()).plan)
})

test('calendar entries keep dates across year boundaries, escape names and fold multibyte text', () => {
  const file = calendarFile([{ date: '2026-12-31', title: 'Côte, montée; A\\B\nBEGIN:EVENT', description: '🚴'.repeat(50) }], new Date('2026-12-16T12:00:00Z'))
  assert.ok(file.includes('DTSTART;VALUE=DATE:20261231\r\nDTEND;VALUE=DATE:20270101'))
  assert.ok(file.includes('DTSTAMP:20261216T120000Z'))
  assert.ok(file.includes('SUMMARY:Côte\\, montée\\; A\\\\B\\nBEGIN:EVENT'))
  assert.ok(file.split('\r\n').every(line => Buffer.byteLength(line) <= 75))
  assert.ok(file.replaceAll('\r\n ', '').includes('🚴'.repeat(50)))
})
