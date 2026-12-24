import assert from 'node:assert/strict'
import { test } from 'node:test'
import { addDetail, findClimbs, type Route } from '../src/calc/climbs.ts'
import { withoutCopies } from '../src/calc/clean.ts'
import { summarize } from '../src/calc/evaluate.ts'
import { shareGates } from '../src/calc/fair.ts'

// One road with hairpins, ridden at a steady speed in meters per second. `skip` starts the recording further up.
function ride(speed: number, skip = 0, stop = 0): Route {
  const meters: number[] = [], altitude: number[] = [], lat: number[] = [], lng: number[] = [], clock: number[] = []
  for (let d = skip, t = 0; d < 4000; d += speed, t++) { if (stop && d > 2000 && d <= 2000 + speed) t += stop; meters.push(d - skip); altitude.push(100 + Math.max(0, Math.min(d, 3500) - 500) * 0.07); lat.push(45 + d / 111195); lng.push(7 + 0.0006 * Math.sin(d / 120)); clock.push(t) }
  return { meters, altitude, lat, lng, clock, watts: meters.map(() => 250), hr: meters.map(() => 150) }
}
const climb = (r: Route) => addDetail(r, findClimbs(r)[0]!)

test('a later start no longer makes an attempt look faster', () => {
  const fast = climb(ride(5)), slow = climb(ride(4.95, 620)); assert.ok(slow.secs < fast.secs, 'the shorter attempt starts out ahead')
  shareGates([fast, slow]); assert.ok(fast.secs < slow.secs); assert.ok(Math.abs(fast.meters - slow.meters) < 12, `${fast.meters} ${slow.meters}`)
  for (const c of [fast, slow]) { const d = c.detail!; assert.equal(d.secs[0], 0); assert.ok(Math.abs(d.secs.at(-1)! - c.secs) <= 1); assert.equal(d.meters[0], 0); assert.ok(Math.abs(c.watts - 250) < 1 && Math.abs(c.hr - 150) < 1) }
  assert.ok(Math.abs(fast.meters / fast.secs - 5) < 0.03 && Math.abs(slow.meters / slow.secs - 4.95) < 0.03)
})
test('a stop on the climb counts toward its time', () => assert.ok(Math.abs(climb(ride(5, 0, 90)).secs - climb(ride(5)).secs - 90) <= 1))
test('of two recordings of one ride, the one with power stays', () => {
  const one = (id: string, start: string, watts: number[]) => summarize({ id, date: '2026-01-01', start: `2026-01-01T${start}`, name: id, indoor: true, minutes: 40, stream: { watts, hr: new Array(2400).fill(130) } }), w = new Array(2400).fill(200)
  assert.deepEqual(withoutCopies([one('watch', '10:00:00', []), one('trainer', '10:01:30', w), one('later', '10:41:00', w)]).map(r => r.id), ['trainer', 'later'])
  // The copy from intervals.icu stays when a file of the same ride starts sooner or is longer, but not when it lacks power.
  const file = one('file-abc', '09:59:58', [...w, 200, 200])
  assert.deepEqual(withoutCopies([file, one('i1', '10:00:00', w)]).map(r => r.id), ['i1']); assert.deepEqual(withoutCopies([file, one('i1', '10:00:00', [])]).map(r => r.id), ['file-abc'])
})
