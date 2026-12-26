import './fixed-date.ts'
import assert from 'node:assert/strict'
import { test } from 'node:test'
import type { RideSummary } from '../src/calc/evaluate.ts'
import { partsOf, placeOf, raceOf, standing, timeAt } from '../src/calc/route-race.ts'
import { trackOf } from '../src/calc/track.ts'

type P = [number, number]
let seed = 11; const random = () => (seed = seed * 16807 % 2147483647) / 2147483647 - 0.5
/** A ride along corners in kilometers. `speed` gives meters a second after some meters, and `wait` stands still for some seconds after some meters. */
function ride(id: string, corners: P[], speed: (meters: number) => number, o: { off?: number; wait?: [meters: number, secs: number]; hole?: [from: number, to: number] } = {}): RideSummary {
  const lat: number[] = [], lng: number[] = [], k = Math.cos(45 * Math.PI / 180), far = [0]; for (let c = 1; c < corners.length; c++) far.push(far[c - 1]! + 1000 * Math.hypot(corners[c]![0] - corners[c - 1]![0], corners[c]![1] - corners[c - 1]![1]))
  let d = 0, held = 0; while (d < far.at(-1)!) {
    let c = 1; while (far[c]! < d) c++; const f = (d - far[c - 1]!) / (far[c]! - far[c - 1]!), a = corners[c - 1]!, b = corners[c]!, lost = o.hole && d > o.hole[0] && d < o.hole[1], off = (o.off ?? 8) / 111195
    lat.push(lost ? NaN : 45 + (a[1] + (b[1] - a[1]) * f) / 111.195 + random() * off); lng.push(lost ? NaN : -93 + (a[0] + (b[0] - a[0]) * f) / 111.195 / k + random() * off)
    if (o.wait && d >= o.wait[0] && held < o.wait[1]) held++; else d += speed(d)
  }
  return { id, date: '2026-05-01', name: id, indoor: false, minutes: lat.length / 60, facts: { secs: lat.length, trace: { track: trackOf(lat, lng) } } } as unknown as RideSummary
}
const loop: P[] = [[0, 0], [6, 0], [6, 5], [2, 7], [0, 0]], near = (v: number, want: number, by: number, what = '') => assert.ok(Math.abs(v - want) <= by, `${what} ${v} is not near ${want}`)
const at = (r: NonNullable<ReturnType<typeof raceOf>>, i: number, meters: number) => timeAt(r.times[i]!, meters / r.places.at(-1)! * (r.places.length - 1))

test('the time at every place follows the speed of each ride', () => {
  const r = raceOf([ride('even', loop, () => 8), ride('late', loop, d => d < 10000 ? 7 : 10), ride('slow', loop, () => 6)])!
  assert.equal(r.rides[r.best]!.id, 'late'); for (const m of [2000, 6000, 10000, 15000, 20000]) { near(at(r, 0, m), m / 8, 20, 'even'); near(at(r, 1, m), m < 10000 ? m / 7 : 10000 / 7 + (m - 10000) / 10, 20, 'late'); near(at(r, 2, m), m / 6, 25, 'slow') }
  for (const t of r.times) { assert.equal(t[0], 0); t.forEach((v, i) => assert.ok(!i || v >= t[i - 1]!)) }
})
test('out and back on one road, and laps, are not mixed up', () => {
  const back: P[] = [[0, 0], [9, 0], [0, 0]], laps: P[] = [[0, 0], ...Array.from({ length: 5 }, (): P[] => [[2, 0], [2, 1.5], [0, 1.5], [0, 0]]).flat()]
  for (const road of [back, laps]) { const r = raceOf([ride('a', road, () => 9), ride('b', road, () => 7)])!, long = r.places.at(-1)!; for (let s = 1; s < 20; s++) near(at(r, 1, long * s / 20), long * s / 20 / 7, 30, `at ${s}`) }
})
test('a stop shows where it happened, and missing positions are bridged', () => {
  const r = raceOf([ride('go', loop, () => 8), ride('stop', loop, () => 8, { wait: [12000, 240] }), ride('hole', loop, () => 7, { hole: [8000, 9500] })])!, gap = (m: number) => at(r, 1, m) - at(r, 0, m)
  near(gap(11000), 0, 20); near(gap(13500), 240, 20); near(gap(21000), 240, 20); near(at(r, 2, 8700), 8700 / 7, 60)
})
test('the order on the road is told from what has happened so far', () => {
  const r = raceOf([ride('steady', loop, () => 8), ride('fades', loop, d => d < 8000 ? 10 : 7)])!, name = (t: number) => standing(r, t).map(v => r.rides[v.index]!.id)
  assert.deepEqual(name(700), ['fades', 'steady']); assert.deepEqual(name(r.last), ['steady', 'fades']); const s = standing(r, 700); assert.equal(s[0]!.behind, 0); near(s[1]!.behind, 700 - 560, 20)
  near(standing(r, r.last)[1]!.behind, r.last - r.times[r.best]!.at(-1)!, 1); assert.equal(placeOf(r.times[0]!, 1e9), r.places.length - 1); assert.equal(standing(r, 0).every(v => v.behind === 0), true)
})
test('the parts of a ride add up to its time', () => {
  const r = raceOf([ride('a', loop, () => 8), ride('b', loop, d => d < 4000 ? 5 : 9)])!, parts = partsOf(r, 5); parts.forEach((p, i) => near(p.reduce((a, b) => a + b, 0), r.times[i]!.at(-1)!, .001)); assert.ok(parts[1]![0]! > parts[0]![0]! && parts[1]![4]! < parts[0]![4]!)
})
test('eight long rides are compared quickly', () => {
  const long = Array.from({ length: 60 }, (_, i): P => [30 * Math.cos(i / 9.55), 30 * Math.sin(i / 9.55)]), rides = Array.from({ length: 8 }, (_, i) => ride(`r${i}`, long, () => 7 + i / 8)), t = performance.now(); raceOf(rides); const took = performance.now() - t; if (process.env.SHOW) console.log(Math.round(took), 'ms'); assert.ok(took < 1500, `${took} ms`)
})
