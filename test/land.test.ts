import assert from 'node:assert/strict'
import { deflateSync } from 'node:zlib'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import type { Climb } from '../src/calc/climbs.ts'
import { areaAround, footOf, beyond, gridOf, heightAt, localName, nameIn, namesIn, onGrid, readable, suggestedName, whereIs, type Heights, type Shapes } from '../src/calc/land.ts'
import { latAt, lngAt, metersOf, readPng, readTile, tileX, tileY, tilesIn, zoomFor } from '../src/calc/tiles.ts'
import { liftOver, realRelief } from '../src/ui/climb-terrain.ts'
import { buildRoad } from '../src/ui/climb3d-road.ts'
import { placeText, whereText } from '../src/ui/climb-land.ts'
import { cleanSettings } from '../src/ui/settings.ts'

const u32 = (v: number) => [v >>> 24, v >> 16 & 255, v >> 8 & 255, v & 255], chunk = (name: string, data: Uint8Array) => [...u32(data.length), ...Buffer.from(name), ...data, 0, 0, 0, 0]
/** Every row uses another one of the five filters. */
function png(w: number, h: number, at: (x: number, y: number) => [number, number, number]) {
  const row = w * 3, raw = new Uint8Array(row * h), out = new Uint8Array((row + 1) * h); for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) raw.set(at(x, y), y * row + x * 3)
  for (let y = 0; y < h; y++) { const kind = y % 5; out[y * (row + 1)] = kind; for (let i = 0; i < row; i++) { const a = i > 2 ? raw[y * row + i - 3]! : 0, b = y ? raw[(y - 1) * row + i]! : 0, c = y && i > 2 ? raw[(y - 1) * row + i - 3]! : 0, p = a + b - c, near = [a, b, c].map(v => Math.abs(p - v)), pick = near[0]! <= near[1]! && near[0]! <= near[2]! ? a : near[1]! <= near[2]! ? b : c; out[y * (row + 1) + 1 + i] = raw[y * row + i]! - [0, a, b, a + b >> 1, pick][kind]! } }
  const z = deflateSync(out), half = z.length >> 1; return new Uint8Array([0x89, 0x50, 0x4e, 0x47, 13, 10, 26, 10, ...chunk('IHDR', new Uint8Array([...u32(w), ...u32(h), 8, 2, 0, 0, 0])), ...chunk('IDAT', z.subarray(0, half)), ...chunk('IDAT', z.subarray(half)), ...chunk('IEND', new Uint8Array())])
}
test('elevations come out of a PNG with every filter, and anything else is refused', async () => {
  const p = await readPng(png(16, 11, (x, y) => [128 + (y > 5 ? 1 : 0), x * 13 & 255, y * 29 & 255])); assert.deepEqual([p.width, p.height, p.channels], [16, 11, 3])
  for (let y = 0; y < 11; y++) for (let x = 0; x < 16; x++) assert.equal(metersOf(p.pixels, (y * 16 + x) * 3), (y > 5 ? 256 : 0) + (x * 13 & 255) + (y * 29 & 255) / 256)
  await assert.rejects(readPng(new Uint8Array(60))); await assert.rejects(readPng(png(16, 11, () => [1, 2, 3]).subarray(0, 60)))
})
test('tiles and places turn into each other, and an area gets few enough tiles', () => {
  for (const [lat, lng] of [[45, -93], [-33.9, 18.4], [0, 0]] as const) assert.ok(Math.abs(latAt(tileY(lat, 13), 13) - lat) < 1e-9 && Math.abs(lngAt(tileX(lng, 13), 13) - lng) < 1e-9)
  const a = areaAround([[45, 6], [45.03, 6.02]], .4, 500), z = zoomFor(a, 2, 14); assert.ok(a.south < 44.99 && a.north > 45.04); assert.ok(tilesIn(a, z).length <= 9); assert.ok(tilesIn(a, z).every(t => t.z === z))
})
// A tile written by hand: numbers in base 128, and fields with their length in front.
const int = (v: number): number[] => v < 128 ? [v] : [v % 128 + 128, ...int(Math.floor(v / 128))], field = (n: number, b: number[]) => [...int(n * 8 + 2), ...int(b.length), ...b], num = (n: number, v: number) => [...int(n * 8), ...int(v)], zig = (v: number) => int(v < 0 ? -v * 2 - 1 : v * 2), words = (s: string) => [...Buffer.from(s)]
function layer(name: string, features: { type: number; tags: Record<string, string>; points: [number, number][] }[]) {
  const keys = [...new Set(features.flatMap(f => Object.keys(f.tags)))], values = [...new Set(features.flatMap(f => Object.values(f.tags)))]
  return field(3, [...num(15, 2), ...field(1, words(name)), ...features.flatMap(f => { let x = 0, y = 0; const step = ([a, b]: [number, number]) => { const v = [...zig(a - x), ...zig(b - y)]; x = a; y = b; return v }; return field(2, [...field(2, Object.entries(f.tags).flatMap(([k, v]) => [...int(keys.indexOf(k)), ...int(values.indexOf(v))])), ...num(3, f.type), ...field(4, [...int(9), ...step(f.points[0]!), ...(f.points.length > 1 ? [...int((f.points.length - 1) * 8 + 2), ...f.points.slice(1).flatMap(step)] : []), ...(f.type === 3 ? int(15) : [])])]) }), ...keys.flatMap(k => field(3, words(k))), ...values.flatMap(v => field(4, field(1, words(v)))), ...num(5, 4096)])
}
const lat0 = 45.07, lng0 = 6.05, z = 14, tx = Math.floor(tileX(lng0, z)), ty = Math.floor(tileY(lat0, z))
/** A straight road through the middle of one tile, going up 100 m, which the ride recorded 20 m too low. */
const road = Array.from({ length: 61 }, (_, i): [number, number, number] => [latAt(ty + .5, z), lngAt(tx + .3 + .4 * i / 60, z), 100 * i / 60]), climb = { start: 0, end: 600, secs: 600, meters: 700, gain: 100, watts: 200, hr: 150, shape: [25, 50, 75], detail: { from: null, to: null, path: [], meters: road.map(p => p[2]), watts: [], hr: [], secs: [], road } } as unknown as Climb
const tile: Shapes = { z, x: tx, y: ty, layers: readTile(new Uint8Array([
  ...layer('transportation_name', [{ type: 2, tags: { class: 'secondary', name: 'Hill Road', ref: 'D 1' }, points: [[1100, 2050], [3000, 2050]] }, { type: 2, tags: { class: 'aerialway', name: 'Lift' }, points: [[1100, 2048], [3000, 2048]] }]),
  ...layer('place', [{ type: 1, tags: { class: 'village', name: 'Oldtown' }, points: [[2000, 2600]] }, { type: 1, tags: { class: 'hamlet', name: 'Tiny' }, points: [[2000, 2100]] }]), ...layer('mountain_peak', [{ type: 1, tags: { class: 'saddle', name: 'High Pass' }, points: [[2900, 2060]] }]), ...layer('water', [{ type: 3, tags: { class: 'lake' }, points: [[0, 0], [100, 0], [100, 100]] }])
]), new Set(['transportation_name', 'place', 'mountain_peak', 'water'])) }
test('a vector tile gives its shapes, and the climb its road, pass and town', () => {
  assert.deepEqual(tile.layers.water!.features[0]!.rings[0], [[0, 0], [100, 0], [100, 100], [0, 0]]); assert.throws(() => readTile(new Uint8Array([26, 200, 1, 5]), new Set(['x'])))
  const w = whereIs([tile], [], climb); assert.deepEqual([w.road, w.pass, w.town], ['Hill Road', 'High Pass', 'Oldtown']); assert.equal(suggestedName(w), 'High Pass near Oldtown'); assert.match(whereText(w), /^On Hill Road, near Oldtown, up to High Pass\.$/)
  assert.deepEqual([suggestedName({ road: '', pass: '', town: '', away: NaN, larger: [] }), whereText({ road: '', pass: '', town: '', away: NaN, larger: [] })], ['', '']); assert.equal(suggestedName({ road: 'Hill Road', pass: '', town: 'Far', away: 40000, larger: [] }), 'Hill Road')
  const names = namesIn([tile], areaAround(road, .4, 300), road); assert.deepEqual(names.filter(n => n.kind === 'town').map(n => n.text), ['Oldtown', 'Tiny']); assert.equal(names.find(n => n.kind === 'road')!.text, 'Hill Road')
})
test('names are ones the reader can read, with the larger towns around', () => {
  const tags = { name: '祥云县', 'name:latin': 'Xiangyun', name_en: 'Xiangyun' }; assert.equal(nameIn(tags, 'en'), 'Xiangyun'); assert.equal(nameIn(tags, 'zh'), '祥云县'); assert.equal(nameIn({ name: '阮营' }, 'en'), '阮营'); assert.ok(!readable('阮营', 'en') && readable('阮营', 'zh') && readable("L'Alpe d'Huez", 'en') && readable('Łódź', 'en'))
  const place = (name: string, kind: string, rank: number, x: number, more = {}) => ({ type: 1 as const, tags: { name, class: kind, rank, ...more }, rings: [[[x, 2048] as [number, number]]] }), layer = (features: ReturnType<typeof place>[]) => ({ place: { extent: 4096, features } })
  const local: Shapes = { z, x: tx, y: ty, layers: layer([place('阮营', 'village', 18, 2000)]) }, k = 8, far: Shapes = { z: k, x: Math.floor(tileX(lng0, k)), y: Math.floor(tileY(lat0, k)), layers: {} }, px = (tileX(lng0, k) - far.x) * 4096, py = (tileY(lat0, k) - far.y) * 4096
  far.layers = { place: { extent: 4096, features: [place('Midsize', 'town', 11, 0), place('Metropolis', 'city', 5, 0), place('Tiny', 'town', 15, 0)].map((f, i) => ({ ...f, rings: [[[px + [500, 1700, 480][i]!, py] as [number, number]]] })) } }
  const w = whereIs([local], [], climb, [far]); assert.equal(w.town, ''); assert.deepEqual(w.larger.map(t => t.text), ['Midsize', 'Metropolis']); assert.match(suggestedName(w), /^Climb near Midsize$/); assert.match(whereText(w), /^About \d+ mi from Midsize and \d+ mi from Metropolis\.$|^About \d+ km from Midsize and \d+ km from Metropolis\.$/); assert.match(placeText(w), /from Midsize$/)
  const area = areaAround(road, .4, 300), out = beyond(w, area); assert.equal(out.length, 2); assert.ok(out.every(t => t.edge[0] > area.south && t.edge[0] < area.north && t.edge[1] > lng0 - 1 && t.edge[1] < area.east))
  assert.equal(whereIs([local], [], climb, [], 'zh').town, '阮营')
  // A village at the very end of the climb says more than a hamlet beside its middle.
  const ends: Shapes = { z, x: tx, y: ty, layers: layer([place('Hamlet', 'hamlet', 19, 2048), place('Village', 'village', 18, 2990)]) }; assert.equal(whereIs([ends], [], climb).town, 'Village')
})
test('the original name stays next to the one the reader can read', () => {
  assert.equal(localName({ name: '祥云县' }, 'Xiangyun'), '祥云县'); assert.equal(localName({ name: 'München' }, 'Munich'), 'München'); assert.equal(localName({ name: 'Zürich' }, 'Zurich'), undefined); assert.equal(localName({ name: 'Hudson' }, 'Hudson'), undefined); assert.equal(localName({}, 'x'), undefined)
  const w = { road: '清水线', pass: '', local: { town: '云南驿镇' }, town: 'Yunnanyi', away: 3200, larger: [{ text: 'Xiangyun', local: '祥云县', at: [25, 100] as [number, number], away: 15000 }, { text: 'Dali', at: [25, 100] as [number, number], away: 46000 }] }
  assert.match(whereText(w), /^On 清水线, about \d+ \w+ from Yunnanyi \(云南驿镇\), \d+ \w+ from Xiangyun \(祥云县\) and \d+ \w+ from Dali\.$/); assert.match(placeText(w), /^清水线, \d+ \w+ from Xiangyun \(祥云县\)$/)
  assert.equal(suggestedName(w), 'Climb near Yunnanyi'); assert.equal(suggestedName(w, 'zh'), '清水线 near Yunnanyi')
  const t: Shapes = { z, x: tx, y: ty, layers: { place: { extent: 4096, features: [{ type: 1, tags: { class: 'town', name: '祥云县', name_en: 'Xiangyun' }, rings: [[[2048, 2300]]] }] } } }, n = namesIn([t], areaAround(road, .4, 300), road)[0]!; assert.deepEqual([n.text, n.local], ['Xiangyun', '祥云县'])
})
test('the real land lies under the road without covering it, and the camera stays above it', () => {
  // The land rises to the east as the road does, and there is a ridge north of it.
  const size = 64, tiles: Heights[] = [-1, 0, 1].flatMap(a => [-1, 0, 1].map(b => ({ z, x: tx + a, y: ty + b, size, meters: Float32Array.from({ length: size * size }, (_, k) => { const x = a + (k % size + .5) / size, y = b + (Math.floor(k / size) + .5) / size; return 820 + 250 * (x - .3) + 260 * Math.exp(-(((y - .3) / .05) ** 2)) }) })))
  assert.ok(Math.abs(heightAt(tiles, latAt(ty + .5, z), lngAt(tx + .5, z)) - 870) < 1); assert.ok(Number.isNaN(heightAt(tiles, 0, 0)))
  const area = areaAround(road, .4, 600), grid = gridOf(tiles, area, 160), foot = footOf(grid, climb); assert.ok(Math.abs(foot - 820) < 1.5); assert.ok(Math.abs(onGrid(grid, latAt(ty + .5, z), lngAt(tx + .5, z)) - 870) < 2)
  const r = buildRoad(climb)!, l = realRelief(r, { grid, foot, names: [], tiles: [] }); assert.ok([...l.positions].every(Number.isFinite)); assert.equal(l.uvs.length / 2, l.positions.length / 3)
  for (const p of r.few) { const y = l.ground(p[0], p[2]); assert.ok(y < p[1], 'the road is on top'); assert.ok(p[1] - y < 1.2, `the land is near the road: ${p[1] - y}`) }
  const [x, zz] = r.spot(...[latAt(ty + .3, z), lngAt(tx + .5, z)] as [number, number]); assert.ok(l.ground(x, zz) > r.box.hi[1], 'the ridge is higher'); const back = r.place(x, zz); assert.ok(Math.abs(back[0] - latAt(ty + .3, z)) < 1e-9)
  const middle = r.few[r.few.length >> 1]!, y = liftOver(l.ground, [x, 3, zz - 10], middle); assert.ok(y > l.ground(x, zz)); assert.equal(liftOver(l.ground, [x, 200, zz], middle), 200)
})
test('a tall area on a phone has as many points as a wide one, and none of the code spreads them all at once', () => {
  const tiles: Heights[] = [{ z, x: tx, y: ty, size: 256, meters: new Float32Array(65536).fill(500) }], g = gridOf(tiles, { south: latAt(ty + .95, z), north: latAt(ty + .05, z), west: lngAt(tx + .1, z), east: lngAt(tx + .9, z) }, 420); assert.ok(g.cols * g.rows > 1e5 && g.meters.every(v => v === 500))
  for (const f of ['src/ui/land.ts', 'src/calc/land.ts', 'src/ui/climb-terrain.ts']) assert.doesNotMatch(readFileSync(f, 'utf8'), /\.\.\.(grid\.|land\.grid\.)?meters\b/)
})
test('maps are loaded only after a clear yes', () => {
  assert.equal(cleanSettings({}).maps, undefined); assert.equal(cleanSettings({ maps: 'yes' }).maps, undefined); assert.equal(cleanSettings({ maps: true }).maps, true); assert.equal(cleanSettings({ maps: false }).maps, false)
})
