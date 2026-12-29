import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import type { Climb } from '../src/calc/climbs.ts'
import type { RideSummary } from '../src/calc/evaluate.ts'
import { summarize } from '../src/calc/evaluate.ts'
import { contourGap } from '../src/ui/format.ts'
import { hillsOf } from '../src/ui/poster/hills.ts'
import { even, mend, snap, sunAt, tiff } from '../src/ui/poster/land.ts'
import { along as waysOn, areaOf } from '../src/ui/poster/map.ts'
import { Scene, swung, type View } from '../src/ui/poster/scene.ts'
import { postersAllowed, setPosters } from '../src/ui/settings.ts'
import { artOf, dotsOf, inUnit, measureOf, postOf, shapeOf, turned, within, wrongSize, type Paper } from '../src/ui/poster/size.ts'
import { along, canPoster, firstFor, inFrance, lineOf, scaled, type Time } from '../src/ui/poster/ride.ts'

const road = (lat: number, lng: number, n = 61) => Array.from({ length: n }, (_, i): [number, number, number] => [lat + i * 1e-4, lng, i * 2])
const climb = (o: Partial<Climb> & { at?: [number, number]; n?: number } = {}): Climb => { const r = road(...(o.at ?? [44.9, -93.1]), o.n); return { start: 100, end: 400, secs: 300, meters: 1000, gain: 80, watts: 250, hr: 150, shape: [.25, .5, .75], detail: { from: [r[0]![0], r[0]![1]], to: [r.at(-1)![0], r.at(-1)![1]], path: [], meters: Array.from({ length: 61 }, (_, i) => i * 1.3), watts: Array(61).fill(250), hr: Array(61).fill(150), secs: Array.from({ length: 61 }, (_, i) => i * 5), road: r }, ...o } }
test('a climb outdoors gets a poster, and one that exists only in Zwift does not', () => {
  assert.ok(canPoster({ climb: climb(), indoor: false })); assert.ok(!canPoster({ climb: climb({ n: 5 }), indoor: false }))
  assert.ok(!canPoster({ climb: climb({ at: [-11.65, 166.94] }), indoor: true })); assert.ok(canPoster({ climb: climb({ at: [-11.68, 166.92], meters: 12200, gain: 1036 }), indoor: true })); assert.ok(canPoster({ climb: climb({ at: [47.24, 11.41] }), indoor: true }))
  const small = { climb: climb(), indoor: false }, big = { climb: climb({ gain: 400 }), indoor: false }, sea = { climb: climb({ at: [-11.65, 166.94], gain: 900 }), indoor: true }; assert.equal(firstFor([small, sea, big]), big); assert.equal(firstFor([sea]), undefined)
})
test('Alpe du Zwift lies on the road up Alpe d’Huez, and the line ends where the ride did', () => {
  const [lat, lng] = inFrance([-11.68574, 166.923698]); assert.ok(Math.abs(lat - 45.0637) < .0009 && Math.abs(lng - 6.0385) < .0013, `${lat} ${lng}`)
  const c = climb({ at: [-11.68, 166.92], meters: 12200, gain: 1036 }); c.detail!.to = [-11.6724, 166.9549]; const l = lineOf(c); assert.ok(l.copied); assert.ok(l.at.length > 300); assert.equal(lineOf(climb()).copied, false)
})
test('the numbers of a ride follow the road', () => {
  const t = { id: 'a', climb: climb(), ride: { facts: null } } as unknown as Time, a = along(t, 101); assert.equal(a.secs[0], 0); assert.equal(Math.round(a.secs[50]!), 150); assert.equal(a.secs.at(-1), 300); assert.equal(a.power![40], 250); assert.ok(Math.abs(a.speed![50]! - 1000 / 300) < .01)
  const none = climb(); none.detail!.hr = Array(61).fill(NaN); none.detail!.watts = Array(61).fill(NaN); const b = along({ ...t, climb: none }, 50); assert.equal(b.hr, null); assert.equal(b.power, null)
  const s = scaled([100, 200, 300, NaN], 40); assert.ok(s.v.every(v => v >= 0 && v <= 1)); assert.equal(s.v[3], 0); const flat = scaled([200, 200, 200], 40); assert.equal(flat.hi - flat.lo, 40)
})
test('a line next to a road is moved onto it, and one far away stays', () => {
  const p = Array.from({ length: 80 }, (_, i) => [i * 4, 7]), on = snap(p, [{ rings: [[[-50, 0], [400, 0]]] }]); assert.ok(on.snapped); assert.ok(Math.abs(on.p[40]![1]!) < .5)
  const off = snap(p, [{ rings: [[[-50, 200], [400, 200]]] }]); assert.equal(off.snapped, false); assert.equal(off.p[40]![1], 7); assert.deepEqual(even([0, 10], [0, 100], 5, 3), [0, 50, 100])
})
test('the sun stands in the south at noon, high in June and low in December', () => {
  const [az, up] = sunAt(Date.parse('2026-06-21T18:15:00Z'), 44.95, -93.1); assert.ok(Math.abs(az - 180) < 8, `${az}`); assert.ok(Math.abs(up - 68.5) < 1, `${up}`); assert.ok(Math.abs(sunAt(Date.parse('2026-12-21T18:11:00Z'), 44.95, -93.1)[1] - 21.6) < 1); assert.ok(sunAt(Date.parse('2026-06-21T06:00:00Z'), 44.95, -93.1)[1] < 0)
})
test('heights come out of the picture format of the survey', () => {
  const b = new ArrayBuffer(8 + 2 + 6 * 12 + 4 + 16), v = new DataView(b), tags: [number, number, number, number][] = [[256, 3, 1, 2], [257, 3, 1, 2], [258, 3, 1, 32], [259, 3, 1, 1], [273, 4, 1, 86], [278, 3, 1, 2]]; v.setUint16(0, 0x4949, true); v.setUint16(2, 42, true); v.setUint32(4, 8, true); v.setUint16(8, 6, true)
  tags.forEach(([t, k, n, x], i) => { const o = 10 + i * 12; v.setUint16(o, t, true); v.setUint16(o + 2, k, true); v.setUint32(o + 4, n, true); if (k === 3) v.setUint16(o + 8, x, true); else v.setUint32(o + 8, x, true) }); [1.5, 2.5, -3, 400].forEach((x, i) => v.setFloat32(86 + i * 4, x, true)); assert.deepEqual([...tiff(b).z], [1.5, 2.5, -3, 400])
})
test('heights that a browser changed are put right, and real slopes are kept', () => {
  const w = 40, real = Float32Array.from({ length: w * w }, (_, i) => 700 + (i % w) * 9 + Math.floor(i / w) * 4), got = real.slice(); for (const i of [0, 39, 45, 820, 1599]) got[i]! += i % 2 ? 256 : -256
  assert.deepEqual([...mend(got, w, w)], [...real])
})
test('contours are round numbers apart, with at most 35 of them on a climb', () => {
  for (const gain of [20, 52, 400, 1040, 1800]) { const gap = contourGap(gain), feet = gap * 3.28084, near = (v: number) => [5, 10, 20, 50, 100, 200, 500].some(q => Math.abs(q - v) < 1e-6); assert.ok(near(feet) || near(gap) || gap === 2, `${gap}`); assert.ok(gain / gap <= 35 && gain / gap > 8, `${gain / gap}`) }
})
test('the map of a poster covers the same ground as its land', () => {
  const a = areaOf({ W: 200, H: 100, res: 10, org: [-1000, -500] }, 45, 6), wide = (a.east - a.west) * 111195 * Math.cos(Math.PI / 4), tall = (a.north - a.south) * 111195
  assert.ok(Math.abs(wide - 2000) < 8 && Math.abs(tall - 1000) < 8, `${wide} by ${tall}`); assert.ok(Math.abs((a.east + a.west) / 2 - 6) < 1e-6 && Math.abs((a.north + a.south) / 2 - 45) < 1e-4)
})
test('rivers and roads can be named at several places, and tunnels and footpaths are not named', () => {
  const line = Array.from({ length: 21 }, (_, i): [number, number] => [i * 200, 2048]), way = (cls: string, name: string, more = {}) => ({ type: 2 as const, tags: { class: cls, name, ...more }, rings: [line] })
  const t = { z: 14, x: 8466, y: 5890, layers: { waterway: { extent: 4096, features: [way('river', 'La Romanche'), way('stream', 'Brook')] }, transportation_name: { extent: 4096, features: [way('secondary', 'D 211'), way('motorway', 'Tunnel', { brunnel: 'tunnel' }), way('path', 'Path')] } } }, all = waysOn([t], 'en')
  assert.deepEqual([...new Set(all.map(n => `${n.kind} ${n.text}`))], ['water La Romanche', 'road D 211']); assert.equal(all.length, 6); assert.ok(new Set(all.map(n => n.at[1])).size === 3)
})
test('every map service of the posters is allowed by the page and named on the privacy page', () => {
  const policy = readFileSync('vite.config.ts', 'utf8'), privacy = readFileSync('privacy.html', 'utf8'), used = new Set([...readFileSync('src/ui/poster/land.ts', 'utf8').matchAll(/https:\/\/([\w.]+)\//g)].map(m => m[1]!)); assert.equal(used.size, 3); for (const host of used) assert.ok(policy.includes(host), host); for (const name of ['Geological Survey', 'Mapterhorn', 'OpenFreeMap']) assert.ok(privacy.includes(name), name)
})
test('riders who agreed to other map services are asked again', () => {
  const kept = new Map([['develo.settings', JSON.stringify({ posters: true })]])
  Object.defineProperty(globalThis, 'localStorage', { configurable: true, value: { getItem: (k: string) => kept.get(k) ?? null, setItem: (k: string, v: string) => { kept.set(k, v) }, removeItem: (k: string) => { kept.delete(k) } } })
  assert.equal(postersAllowed(), false); kept.set('develo.settings', JSON.stringify({ posters: 2 })); assert.equal(postersAllowed(), false); setPosters(true); assert.equal(postersAllowed(), true); setPosters(false); assert.equal(postersAllowed(), false)
})
test('the near side of a poster follows the hand', () => {
  const s = Object.assign(Object.create(Scene.prototype) as Scene, { center: [0, 0, 0], height: () => -1e6 })
  for (const look of [0, 75, 190, 355]) {
    const v: View = { look, down: 20, back: 1000, zoom: 1, mid: .5, cx: .5 }, f = s.camera(v, .75).f, near = [-200 * f[0]!, -200 * f[1]!, 0], at = (w: View) => s.project(s.camera(w, .75), near), was = at(v)
    assert.ok(at(swung(v, 10, 0))[0] > was[0], `right from ${look}`); assert.ok(at(swung(v, -10, 0))[0] < was[0], `left from ${look}`); assert.ok(at(swung(v, 0, 8))[1] > was[1], `down from ${look}`)
  }
  assert.equal(swung({ look: 358, down: 20 } as View, 5, 90).look, 3); assert.equal(swung({ look: 0, down: 20 } as View, 0, 90).down, 62)
})
/** A ride with one short hill of 40 m over 700 m, ridden at the given watts, between two flat parts. */
function hillRide(id: string, date: string, watts: number, lng = -93.1): RideSummary {
  const n = 900, m = Array.from({ length: n }, (_, i) => i * 5), up = m.map(d => 200 + 40 * Math.min(1, Math.max(0, (d - 1500) / 700)))
  return summarize({ id, date, start: `${date}T09:00:00`, name: 'Ride', indoor: false, minutes: 15, ftp: 250, stream: { watts: m.map(() => watts), hr: m.map(() => 150), cadence: m.map(() => 90), meters: m, altitude: up, lat: m.map(d => 44.9 + d / 111195), lng: m.map(() => lng) } } as unknown as Parameters<typeof summarize>[0])
}
test('short hills are found from the way of the ride, and every time up one counts', () => {
  const rides = [hillRide('c', '2026-07-03', 320), hillRide('b', '2026-07-02', 300), hillRide('a', '2026-07-01', 280), hillRide('z', '2026-06-01', 200, -93.5)]; assert.ok(rides.every(r => r.climbs.length === 1 && !r.climbs[0]!.detail))
  const all = hillsOf(rides); assert.deepEqual(all.map(r => r.times.length), [3, 1]); const best = all[0]!; assert.ok(canPoster(best)); assert.equal(best.id, best.times.at(-1)!.id); assert.deepEqual(best.times.map(t => Math.round(t.climb.watts)), [320, 300, 280]); assert.ok(Math.abs(best.climb.detail!.road[0]![0] - 44.9 - 1500 / 111195) < .0012)
  assert.ok(best.times.every(t => t.climb.detail!.secs.every((s, i, v) => !i || s >= v[i - 1]!))); assert.deepEqual(hillsOf(rides.map(r => ({ ...r, indoor: true }))), [])
})
const sheetOf = (w: number, t: number, unit: Paper['unit'] = 'in'): Paper => ({ w, t, unit, own: true })
test('a poster turned on its side keeps its paper and the size of its letters', () => {
  const p = sheetOf(18, 24), w = turned(p, true); assert.deepEqual([w.w, w.t], [24, 18]); assert.equal(turned(w, true), w); assert.deepEqual(turned(w, false), p); const square = sheetOf(20, 20); assert.equal(turned(square, true), square)
  assert.ok(Math.abs(measureOf(5400, 7200) - 5400) < 1e-6); assert.ok(Math.abs(measureOf(7200, 5400) - 5400) < 1e-6); assert.equal(measureOf(1000, 3000), 1000)
})
test('the picture stays on the sheet and keeps most of it, in every shape', () => {
  for (const [w, t] of [[5, 5], [18, 24], [24, 18], [12, 36], [36, 12], [48, 40]] as const) for (const l of ['above', 'below', 'none'] as const) { const W = w * 100, H = t * 100, a = artOf(l, W, H); assert.ok(a.x >= 0 && a.y >= 0 && a.x + a.w <= W && a.y + a.h <= H, `${w} by ${t} ${l}`); assert.ok(a.w * a.h > .55 * W * H, `${w} by ${t} ${l}`) }
  assert.deepEqual(artOf('below', 5400, 7200), { x: 324, y: 324, w: 4752, h: 5299 })
})
test('files for print have 300 dots per inch, and fewer on sheets too large for a browser', () => {
  assert.deepEqual(dotsOf(sheetOf(18, 24)), { px: [5400, 7200], inches: [18, 24], per: 300 }); assert.deepEqual(dotsOf(sheetOf(36, 24)).px, [10800, 7200]); const cm = dotsOf(sheetOf(50, 70, 'cm')); assert.equal(cm.per, 300); assert.ok(Math.abs(cm.inches[0] - 19.685) < .001)
  for (const s of [sheetOf(48, 48), sheetOf(16, 48), sheetOf(120, 120, 'cm')]) { const { px, per } = dotsOf(s); assert.ok(px[0] * px[1] < 8.1e7, `${px}`); assert.ok(Math.max(...px) < 16384 && per >= 180, `${px} ${per}`) }
})
test('a size that cannot be drawn is turned down with a reason, and units change without moving out of range', () => {
  assert.equal(wrongSize(18, 24, 'in'), ''); assert.equal(wrongSize(12, 36, 'in'), ''); assert.match(wrongSize(12, 37, 'in'), /3 times/); for (const v of [NaN, 0, 4, 49, Infinity]) assert.match(wrongSize(v, 24, 'in'), /5 to 48 inches/); assert.match(wrongSize(4, 24, 'cm'), /13 to 120 centimeters/)
  for (const [w, t] of [[5, 5], [48, 48], [18, 24], [16, 48]] as const) { const c = inUnit(sheetOf(w, t), 'cm'), back = inUnit(c, 'in'); assert.equal(wrongSize(c.w, c.t, 'cm'), '', `${w} by ${t}`); assert.equal(wrongSize(back.w, back.t, 'in'), ''); assert.ok(Math.abs(back.w - w) < .8 && Math.abs(back.t - t) < .8) }
})
test('pictures for posts have the shape of the poster, as far as Instagram takes it', () => {
  assert.deepEqual(postOf(sheetOf(18, 24)), [1080, 1350]); assert.deepEqual(postOf(sheetOf(24, 18)), [1350, 1013]); assert.deepEqual(postOf(sheetOf(36, 12)), [1350, 707]); assert.deepEqual(within(shapeOf(sheetOf(18, 24)), 900, 1250), [900, 1200]); assert.deepEqual(within(3, 900, 1250), [900, 300])
})
