import './fixed-date.ts'
import assert from 'node:assert/strict'
import { test } from 'node:test'
import type { RideSummary } from '../src/calc/evaluate.ts'
import { newRoads, repeatedRoutes } from '../src/calc/routes.ts'
import { trackOf } from '../src/calc/track.ts'

type P = [number, number]
let seed = 7; const random = () => (seed = seed * 16807 % 2147483647) / 2147483647 - 0.5
/** A ride along corners in kilometers, at `speed` meters a second, with positions that are off by a few meters. */
function ride(id: string, date: string, corners: P[], o: { speed?: number; off?: number } = {}): RideSummary {
  const lat: number[] = [], lng: number[] = [], { speed = 8, off = 10 } = o, k = Math.cos(45 * Math.PI / 180); let carry = 0
  for (let c = 1; c < corners.length; c++) { const [a, b] = [corners[c - 1]!, corners[c]!], long = Math.hypot(b[0] - a[0], b[1] - a[1]) * 1000; for (; carry < long; carry += speed) { const f = carry / long; lat.push(45 + (a[1] + (b[1] - a[1]) * f) / 111.195 + random() * off / 111195); lng.push(-93 + (a[0] + (b[0] - a[0]) * f) / 111.195 / k + random() * off / 111195) } carry -= long }
  return { id, date, name: id, indoor: false, minutes: lat.length / 60, facts: { secs: lat.length, trace: { track: trackOf(lat, lng) } } } as unknown as RideSummary
}
const loop: P[] = [[0, 0], [6, 0], [6, 5], [2, 7], [0, 0]], names = (x: ReturnType<typeof repeatedRoutes>) => x.map(g => g.rides.map(r => r.id))

test('the same loop is found at any speed, newest first, and with a small detour', () => {
  const rides = [ride('a', '2026-05-01', loop), ride('b', '2026-06-01', loop, { speed: 11 }), ride('c', '2026-07-01', loop, { speed: 6, off: 20 }), ride('d', '2026-08-01', [[0, 0], [3, 0], [3, .3], [3.6, .3], [3.6, 0], ...loop.slice(1)])]
  const all = repeatedRoutes(rides); assert.deepEqual(names(all), [['d', 'c', 'b', 'a']]); assert.ok(Math.abs(all[0]!.meters / 22750 - 1) < 0.05, String(all[0]!.meters))
})
test('the other way around, another road, another start, and a longer ride are other routes', () => {
  const other = [[...loop].reverse(), [[0, 0], [6, 0], [6, 5], [4, 1.5], [0, 0]], [...loop.slice(2), ...loop.slice(1, 3)], [...loop, [0, 3]]] as P[][]
  for (const [i, c] of other.entries()) assert.deepEqual(names(repeatedRoutes([ride('a', '2026-05-01', loop), ride('b', '2026-06-01', c)])), [], `case ${i}`)
})
test('short rides, indoor rides, and rides without positions are left out', () => {
  const short: P[] = [[0, 0], [2, 0], [0, 0]]; assert.deepEqual(repeatedRoutes([ride('a', '2026-05-01', short), ride('b', '2026-06-01', short)]), [])
  assert.deepEqual(repeatedRoutes([{ ...ride('a', '2026-05-01', loop), indoor: true }, ride('b', '2026-06-01', loop), { ...ride('c', '2026-07-01', loop), facts: null, basics: null }]), [])
})
test('new roads are counted once, and the way back is not new', () => {
  const out: P[] = [[0, 0], [8, 0], [0, 0]], n = newRoads([ride('later', '2026-07-01', [[0, 0], [8, 0], [8, 4]]), ride('first', '2026-05-01', out), ride('again', '2026-06-01', out, { speed: 5 })])
  const near = (v: number, want: number, by: number) => assert.ok(Math.abs(v - want) <= by, `${v} is not near ${want}`)
  near(n.get('first')!, 8000, 400); near(n.get('again')!, 0, 150); near(n.get('later')!, 4000, 300)
})
test('a long history is worked out quickly', () => {
  const rides = Array.from({ length: 600 }, (_, i) => ride(`r${i}`, `2026-${String(1 + i % 12).padStart(2, '0')}-${String(1 + i % 28).padStart(2, '0')}`, loop.map(([x, y]) => [x * (1 + i % 9 / 5), y * (1 + i % 7 / 5)] as P)))
  const t = performance.now(); repeatedRoutes(rides); newRoads(rides); const took = performance.now() - t; if (process.env.SHOW) console.log(Math.round(took), 'ms'); assert.ok(took < 4000, `${took} ms`)
})
