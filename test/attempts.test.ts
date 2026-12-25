import assert from 'node:assert/strict'
import { test } from 'node:test'
import { allAttempts, type Found } from '../src/calc/attempts.ts'
import { apart, sameRoad, type Climb } from '../src/calc/climbs.ts'
import { summarize, type RideSummary } from '../src/calc/evaluate.ts'
import { elapsedAt, trackOf, wayOf } from '../src/calc/track.ts'
import { resolveRoad } from '../src/ui/climb-links.ts'
import type { Road } from '../src/ui/state.ts'

/** A winding road going north. Its height is given by `up`, in meters along the road. */
const spot = (d: number): [number, number] => [45 + d * .92 / 111195, 6 + 60 * Math.sin(d / 160) / (111195 * Math.cos(45 * Math.PI / 180))]
let id = 0
function ride(from: number, to: number, speed: number, up: (d: number) => number, o: { pause?: [at: number, secs: number] } = {}): RideSummary {
  const n = Math.floor(Math.abs(to - from) / speed), at = Array.from({ length: n + 1 }, (_, i) => from + Math.sign(to - from) * i * speed), clock: number[] = []; let t = 0
  for (const d of at) { if (o.pause && Math.abs(d - o.pause[0]) < speed / 2) t += o.pause[1]; clock.push(t++) }
  const i = ++id, p = at.map(spot); return summarize({ id: `r${i}`, date: `2026-${String(1 + Math.floor(i / 28)).padStart(2, '0')}-${String(1 + i % 28).padStart(2, '0')}`, name: 'x', indoor: false, minutes: n / 60, ftp: 250, stream: { watts: at.map(() => 200 + i), hr: at.map(() => 150), meters: at.map((_, k) => k * speed), altitude: at.map(up), lat: p.map(v => v[0]), lng: p.map(v => v[1]), clock } })
}
const hill = (d: number) => 100 + Math.max(0, Math.min(2000, d - 1000)) * .06
function roadsOf(rides: RideSummary[]): Found[] { const roads: Found[] = []; for (const r of rides) for (const climb of r.climbs) { if (!climb.detail) continue; const had = roads.find(x => sameRoad(climb, x.climb)), t = { id: `${r.id}-${climb.start}`, ride: r, climb }; if (had) had.times.push(t); else roads.push({ climb, indoor: false, times: [t] }) } return roads }

test('the way of a ride is kept to a few meters, with its stops', () => {
  const r = ride(0, 6000, 5, hill, { pause: [2000, 90] }), t = r.facts!.trace.track!, w = wayOf(t); assert.ok(t.way.length < 4 * 250); for (let i = 0; i < w.lat.length; i++) assert.ok(apart([w.lat[i]!, w.lng[i]!], spot(i * 25)) < 1.6)
  assert.equal(elapsedAt(w, 100), 100); assert.equal(elapsedAt(w, 1000), 1090); assert.equal(trackOf(undefined, undefined), undefined); assert.equal(trackOf(new Array(500).fill(NaN), new Array(500).fill(NaN)), undefined)
  // A jump longer than one step can hold is caught up with.
  const lat = Array.from({ length: 400 }, (_, i) => i < 200 ? 45 : 45.02), v = wayOf(trackOf(lat, lat.map(() => 6))!); assert.ok(Math.abs(v.lat[79]! - 45.02) < 2e-5)
})
test('every pass over a climb is found and timed, however the day was split into climbs', () => {
  const noticed = ride(0, 4000, 4, hill), longer = ride(0, 4000, 5, d => hill(d) + (d < 1000 ? .05 * (d - 1000) : 0)), flat = ride(0, 4000, 6, () => 100), paused = ride(0, 4000, 4, () => 100, { pause: [2000, 60] }), down = ride(4000, 0, 8, hill), half = ride(1800, 4000, 5, () => 100)
  const rides = [noticed, longer, paused, flat, down, half], all = allAttempts(roadsOf(rides), rides, () => true), r = all.find(v => v.times.some(t => t.ride === noticed))!, of = (x: RideSummary) => r.times.filter(t => t.ride === x)
  assert.deepEqual([of(noticed), of(longer), of(flat), of(paused), of(down), of(half)].map(v => v.length), [1, 1, 1, 1, 0, 0])
  const secs = (x: RideSummary) => of(x)[0]!.climb.secs, long = r.climb.meters; for (const [x, speed, more] of [[flat, 6, 0], [paused, 4, 60]] as const) assert.ok(Math.abs(secs(x) - long / speed - more) <= 4, `${secs(x)} for ${long / speed + more}`)
  const c = of(flat)[0]!.climb; assert.ok(Math.abs(c.watts - flat.facts!.watts) < 1 && Math.abs(c.hr - 150) < 1); assert.equal(c.detail!.secs[0], 0); assert.equal(c.detail!.secs.at(-1), c.secs); assert.ok(c.detail!.secs.every((v, i, x) => !i || v >= x[i - 1]!)); assert.equal(of(flat)[0]!.id, `${flat.id}-${c.start}`)
  assert.deepEqual(r.times.map(t => rides.indexOf(t.ride)), [...r.times.map(t => rides.indexOf(t.ride))].sort((a, b) => a - b))
})
test('a flat road that one drifting sensor turned into a climb is dropped, unless the rider named it', () => {
  const rides = [ride(0, 4000, 4, hill), ...[5, 6, 7].map(v => ride(0, 4000, v, () => 100))]; assert.equal(allAttempts(roadsOf(rides), rides).length, 0); assert.equal(allAttempts(roadsOf(rides), rides, () => true).length, 1)
  const two = rides.slice(0, 2); assert.equal(allAttempts(roadsOf(two), two).length, 1, 'two rides are too few to tell'); const real = [4, 5, 6].map(v => ride(0, 4000, v, hill)); assert.equal(allAttempts(roadsOf(real), real)[0]!.times.length, 3)
})
test('a climb goes on after a short flat stretch or a small dip, and ends at a real descent', () => {
  const steps = (gap: number, drop: number) => (d: number) => 100 + .06 * Math.min(d, 3000) - drop * Math.max(0, Math.min(1, (d - 3000) / gap)) + .06 * Math.max(0, d - 3000 - gap), found = (gap: number, drop: number) => ride(0, 6000 + gap, 5, steps(gap, drop)).climbs
  assert.equal(found(450, 4).length, 1); assert.ok(Math.abs(found(450, 4)[0]!.meters - 6450) < 120); assert.ok(Math.abs(found(450, 4)[0]!.gain - 356) < 12); assert.equal(found(450, 60).length, 2); assert.equal(found(2500, 4).length, 2)
})
test('an old link to one part of a climb opens the whole one', () => {
  const r = ride(0, 6450, 5, d => 100 + .06 * d), climb = r.climbs[0] as Climb, road = { id: `${r.id}-${climb.start}`, climb, times: [{ id: `${r.id}-${climb.start}`, ride: r, climb }], also: ['old-5'] } as unknown as Road
  assert.equal(resolveRoad([road], `${r.id}-700`), road); assert.equal(resolveRoad([road], 'old-5'), road); assert.equal(resolveRoad([road], `${r.id}-99999`), undefined); assert.equal(resolveRoad([road], 'other-700'), undefined)
})
