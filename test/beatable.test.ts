import './fixed-date.ts'
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { beatable } from '../src/calc/beatable.ts'
import type { Climb } from '../src/calc/climbs.ts'
import type { RideSummary } from '../src/calc/evaluate.ts'

const today = '2026-12-16', none = { scope: 'all' as const }
function ascent(seconds: number, watts: number): Climb {
  const meters = [0, 6, 12, 21, 30, 48, 66, 90, 114], secs = meters.map((_, i) => seconds * i / 8)
  return { start: 20, end: 20 + seconds, secs: seconds, meters: 2400, gain: 114, watts, hr: 152, shape: [.1, .26, .58], detail: { from: [44, 10], to: [44.01, 10.02], path: [[44, 10], [44.01, 10.02]], road: [[44, 10, 0], [44.01, 10.02, 114]], meters, secs, watts: meters.map(() => watts), hr: meters.map(() => 152) } }
}
const ride = (date: string, efforts: [number, number][], indoor = false) => ({ id: date, date, indoor, facts: { efforts: efforts.map(([secs, watts]) => ({ secs, watts, start: 0 })) } }) as unknown as RideSummary
const road = (...t: [string, number, number][]) => ({ indoor: false, times: t.map(([date, secs, watts]) => ({ id: date, ride: ride(date, [[300, watts]]), climb: ascent(secs, watts) })) })

test('power held for longer than the best attempt took means the climb can be beaten', () => {
  const b = beatable(road(['2026-10-01', 560, 200], ['2026-06-01', 540, 210]), [ride('2026-12-01', [[300, 260], [600, 225], [1200, 212]])], today, none)!
  assert.equal(b.best.climb.secs, 540); assert.equal(b.held.watts, 225); assert.equal(b.held.secs, 600); assert.equal(b.more, 15)
  assert.ok(b.secs < 540 && b.secs > 540 * 210 / 225)
})

test('shorter, older, weaker, and indoor efforts say nothing about it', () => {
  const r = road(['2026-06-01', 540, 210])
  for (const other of [ride('2026-12-01', [[300, 260]]), ride('2026-11-04', [[600, 225]]), ride('2026-12-01', [[600, 212]]), ride('2026-12-01', [[600, 225]], true), ride('2026-12-17', [[600, 225]])]) assert.equal(beatable(r, [other], today, none), null, other.date)
  assert.ok(beatable(r, [ride('2026-11-05', [[600, 225]])], today, none))
})

test('a recent best, a best without power, and power from another meter are left out', () => {
  const now = [ride('2026-12-01', [[600, 225]])]
  assert.equal(beatable(road(['2026-12-01', 540, 210]), now, today, none), null)
  assert.equal(beatable(road(['2026-06-01', 540, NaN]), now, today, none), null)
  const r = road(['2026-06-01', 540, 210])
  assert.equal(beatable(r, now, today, { date: '2026-08-01', scope: 'all' }), null)
  assert.equal(beatable(r, now, today, { date: '2026-08-01', scope: 'outdoor' }), null)
  assert.ok(beatable(r, now, today, { date: '2026-08-01', scope: 'indoor' })); assert.ok(beatable(r, now, today, { date: '2026-05-01', scope: 'all' }))
})

test('a very large gain stays within what the pacing model allows', () => {
  const b = beatable(road(['2026-06-01', 540, 210]), [ride('2026-12-01', [[600, 320]])], today, none)!
  assert.equal(b.more, 50)
})
