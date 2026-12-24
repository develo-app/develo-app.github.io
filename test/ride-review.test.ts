import './fixed-date.ts'
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { summarize, type RideSummary } from '../src/calc/evaluate.ts'
import { pack } from '../src/calc/lines.ts'
import { dayOf, isoOf } from '../src/calc/plan.ts'
import { beforeRide, reviewRide, rideSplits } from '../src/calc/ride-review.ts'
import { compareWeeks } from '../src/ui/ride-week.ts'
import { comingWeek, readKept } from '../src/ui/plan-choices.ts'
import { choose, makeSource } from '../src/ui/state.ts'

const today = '2026-12-16'
function ride(offset = 0, seconds = 600): RideSummary {
  const date = isoOf(dayOf(today) - offset)
  return summarize({ id: date, date, indoor: true, name: 'Ride', minutes: seconds / 60,
    stream: { watts: new Array(seconds).fill(180), hr: new Array(seconds).fill(135) } })
}

test('quarters weight a final partial sample and include coasting, even with an unrelated chart trace', () => {
  const r = ride(0, 242), t = r.facts!.trace
  t.watts = [999, 1, 1, 1]
  t.fine = pack([...new Array(12).fill(0), ...new Array(36).fill(100), 410])
  const quarters = rideSplits(r)
  assert.deepEqual(quarters.map(p => [p.start, p.secs, p.watts]), [[0, 60, 0], [60, 60, 100], [120, 60, 100], [180, 62, 110]])
  t.fine = t.fine.slice(0, -2) + '  '
  assert.deepEqual(rideSplits(r), [])
  delete t.fine
  assert.deepEqual(rideSplits(r), [])
  r.facts = null
  assert.deepEqual(rideSplits(r), [])
})

test('comparison requires a known earlier ride, the same setting, similar duration and the same ride type', () => {
  const r = { ...ride(), start: today + 'T14:00' }
  const early = { ...r, id: 'morning', start: today + 'T07:00' }
  assert.ok(beforeRide(early, r))
  assert.equal(beforeRide(early, { ...r, start: undefined }), false)
  const out = reviewRide(r, [ride(366), ride(-1), ride(5, 751), { ...ride(1), commute: true },
    { ...ride(2), indoor: false }, { ...ride(3), race: true }, { ...ride(), id: 'uncertain' },
    ride(4, 450), early, r, { ...early, id: 'tie', start: r.start }])
  assert.deepEqual(out.matches.map(v => v.id), ['morning', '2026-12-12'])
  assert.deepEqual(reviewRide(r, Array.from({ length: 15 }, (_, i) => ride(15 - i))).matches.map(v => v.date),
    Array.from({ length: 12 }, (_, i) => isoOf(dayOf(today) - i - 1)))
})

test('a set uses the measured work watts and only compares like sets', () => {
  function sets(days: number, reps = 13, secs = 570, count = 3) {
    const r = ride(days, 2400)
    r.facts!.workout = { kind: '30/15', label: 'Repeats', blocks: Array.from({ length: count }, (_, i) =>
      ({ w: 300 - i * 5, hr: 165, reps, start: i * 750 + 120, secs })) }
    return r
  }
  const r = sets(0)
  const review = reviewRide(r, [sets(1, 13, 574), sets(2, 12), sets(3, 13, 490), sets(4, 13, 570, 2), ride(5, 2400)])
  assert.deepEqual(review.matches.map(x => x.date), ['2026-12-15'])
  assert.deepEqual(review.splits.map(s => s.watts), [300, 295, 290])
  assert.equal(rideSplits({ ...r, race: true }).length, 4)
})

test('steady pulse compares medians by ride and needs at least five recent comparable rides', () => {
  function steady(days: number, hr: number, w = 180, n = 3) {
    const r = ride(days)
    r.windows = Array.from({ length: n }, () => ({ w, hr, kj: 0, temp: NaN, seW: 0, seHr: 0, ride: r.id, week: r.week, indoor: true }))
    return r
  }
  const r = steady(0, 135)
  const past = [steady(1, 120), steady(2, 140), steady(3, 130), steady(4, 125),
    steady(5, 145, 186), steady(6, 148, 180, 2), steady(91, 150), steady(-1, 133)]
  assert.equal(reviewRide(r, past).heart, null)
  assert.deepEqual(reviewRide(r, [...past, steady(7, 170, 175, 50)]).heart, { watts: 180, hr: 135, typical: 130, count: 5 })
})

test('removing a ride completed today compares only the six shared dates and leaves settings intact', () => {
  Object.defineProperty(globalThis, 'localStorage', { configurable: true, value: { getItem: () => null } })
  const race = { ...ride(0, 3600), race: true }
  choose(makeSource({ id: 'review', label: 'Review', about: '', estimate: 235, own: false, today }, () => [race]))
  const k = readKept()
  k.week = { hours: [1, 1.5, 1.5, 1.5, 1, 2, 1.5], total: 10, longest: 2, most: 2, hardDays: ['Thu', 'Sat'] }
  const copy = structuredClone(k)
  const actual = comingWeek(k, [race]), baseline = comingWeek(k, [])
  const changes = compareWeeks(actual, baseline)
  assert.deepEqual(changes.map(d => d.date), Array.from({ length: 6 }, (_, i) => isoOf(dayOf(today) + 1 + i)))
  assert.notEqual(changes[0]!.current, changes[0]!.omitted)
  assert.ok(compareWeeks(actual, actual).every(x => x.current === x.omitted))
  assert.deepEqual(k, copy)
})
