import './fixed-date.ts'
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { LONG, longRides, withLongRide } from '../src/calc/event-rides.ts'
import { stepUp } from '../src/calc/buildup.ts'
import { dayOf, dowOf, mondayBefore, type Done, type UsualWeek } from '../src/calc/plan.ts'
import { syncCalendar } from '../src/connect/calendar.ts'

const today = dayOf('2026-12-16'), monday = mondayBefore(today), ride = (ago: number, hours: number): Done => ({ date: today - ago, hours, hard: false, type: null })
const event = (days: number, hours = 5, priority: 'A' | 'B' | 'C' = 'A') => ({ date: today + days, hours, priority })

test('the long ride grows in steps no larger than the weekly hours, and ends at its longest before the taper', () => {
  for (const weeks of [6, 8, 12, 20]) for (const pace of ['gentle', 'quick'] as const) {
    const x = longRides([ride(5, 2)], today, event(7 * weeks), pace)!; let last = 2
    for (const p of x.path) { assert.ok(p.hours >= last && p.hours <= stepUp(last, pace, x.goal) + 1e-9, `${weeks} ${pace} ${last} ${p.hours}`); last = p.hours }
    assert.equal(x.goal, 4); assert.equal(x.reached, last); assert.equal(x.enough, last >= 4)
    assert.ok(x.path.at(-1)!.week + 6 <= today + 7 * weeks - LONG.before.A); assert.ok(x.path.at(-1)!.week + 13 > today + 7 * weeks - LONG.before.A)
  }
  // With time to spare the longest ride comes at the end. Rounding to quarters can give it two weeks.
  const long = longRides([ride(5, 2)], today, event(140))!; assert.ok(long.path.filter(p => p.hours === 4).length <= 2)
})

test('too little time is said, and a rider who is there already stays there', () => {
  const short = longRides([ride(5, 1)], today, event(35, 6))!; assert.equal(short.enough, false); assert.ok(short.reached < short.goal)
  const there = longRides([ride(5, 5)], today, event(60))!; assert.ok(there.enough); assert.ok(there.path.every(p => p.hours === there.goal))
  assert.equal(longRides([ride(5, 6)], today, event(90, 20))!.goal, LONG.most)
})

test('nothing is drawn without rides, for a short event, or when only easier weeks are left', () => {
  assert.equal(longRides([], today, event(60)), null); assert.equal(longRides([ride(45, 3)], today, event(60)), null)
  assert.equal(longRides([ride(5, 2)], today, event(60, 1)), null); assert.equal(longRides([ride(5, 2)], today, event(15)), null)
  assert.ok(longRides([ride(5, 2)], today, event(15, 5, 'B')))
})

test('a long ride this week counts for this week, and the next one builds on it', () => {
  const x = longRides([ride(10, 2), ride(1, 3)], today, event(56))!; assert.deepEqual(x.path[0], { week: monday, hours: 3, done: true }); assert.ok(x.path[1]!.hours >= 3 && x.path[1]!.hours <= 3.5)
})

test('only the longest day of the week changes', () => {
  const S: UsualWeek = { hours: [0, 1, 1, 0, 0, 2, 0], total: 4, longest: 2, most: 1, hardDays: ['Tue'] }, path = [{ week: monday, hours: 2.5 }, { week: monday + 7, hours: 3 }]
  assert.deepEqual(withLongRide(S, today, path), { ...S, hours: [0, 1, 1, 0, 0, 2.5, 0], longest: 2.5, total: 4.5 })
  const sunday = monday + 6; assert.equal(dowOf(sunday), 6); assert.equal(withLongRide(S, sunday, path).longest, 3)
  assert.equal(withLongRide(S, today, [{ week: monday, hours: 2.5, done: true }]), S); assert.equal(withLongRide(S, today, [{ week: monday, hours: 1.5 }]), S); assert.equal(withLongRide(S, today, []), S)
})

test('bike races on the calendar are passed on, and nothing else is', async () => {
  const e = (id: number, more: object) => ({ id, category: 'RACE_A', start_date_local: '2027-03-20T08:00:00', name: ' Almanzo  100 ', type: 'GravelRide', moving_time: 19800, ...more })
  const all = [e(1, {}), e(2, { type: 'Run' }), e(3, { category: 'WORKOUT' }), e(4, { external_id: 'develo-race-2027-02-01', oauth_client_id: 7, start_date_local: '2027-02-01T00:00:00' }), e(5, { category: 'RACE_C', type: null, moving_time: null, start_date_local: '2027-01-10T00:00:00', name: null })]
  const r = await syncCalendar({ token: 't', from: '2026-12-28', to: '2027-12-01', want: [], written: { 'develo-race-2027-02-01': 'theirs' }, base: 'https://x', clientId: '7', fetch: async () => Response.json(all) })
  assert.ok(r.ok); assert.deepEqual(r.races, [{ date: '2027-01-10', name: '', priority: 'C', hours: null }, { date: '2027-03-20', name: 'Almanzo 100', priority: 'A', hours: 5.5 }])
})
