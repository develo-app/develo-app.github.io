// The real land around a climb, once its tiles are read: elevations on an even grid, the names on the map, and a short description of where the climb is.
import { apart, type Climb, type Point } from './climbs.ts'
import { latAt, lngAt, tileX, tileY, type Area, type Layers } from './tiles.ts'
import { median } from './stats.ts'

const METERS = 111195
export type Kind = 'town' | 'peak' | 'water' | 'road'
export interface Name { text: string; /** The name on the signs, when it is another one. */ local?: string; kind: Kind; at: Point; /** Smaller is more important. */ rank: number; /** Meters above the sea, for peaks. */ up?: number }
/** The original name next to the reader's, such as 祥云县 for Xiangyun. Undefined when it says the same, apart from accents. */
export function localName(tags: Record<string, unknown>, shown: string): string | undefined {
  const local = String(tags.name ?? '').trim(), plain = (s: string) => s.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase(); return local && local.length <= 40 && plain(local) !== plain(shown) ? local : undefined
}
export interface Tile { z: number; x: number; y: number }
export type Shapes = Tile & { layers: Layers }
export type Heights = Tile & { size: number; meters: Float32Array }

/** The area around a road, with a border of `share` of its length and at least `least` meters on every side. */
export function areaAround(road: readonly (readonly number[])[], share: number, least: number): Area {
  const lat = road.map(p => p[0]!), lng = road.map(p => p[1]!), south = Math.min(...lat), north = Math.max(...lat), west = Math.min(...lng), east = Math.max(...lng), k = Math.cos((south + north) / 2 * Math.PI / 180) * METERS
  const rim = Math.max(least, share * Math.max((north - south) * METERS, (east - west) * k)); return { south: south - rim / METERS, north: north + rim / METERS, west: west - rim / k, east: east + rim / k }
}
/** Meters above the sea at a place, between the four nearest samples. NaN outside the tiles. */
export function heightAt(tiles: readonly Heights[], lat: number, lng: number): number {
  const z = tiles[0]?.z; if (z === undefined) return NaN
  const size = tiles[0]!.size, u = tileX(lng, z) * size - .5, v = tileY(lat, z) * size - .5, i = Math.floor(u), j = Math.floor(v), a = u - i, b = v - j
  const at = (x: number, y: number) => { const tx = Math.floor(x / size), ty = Math.floor(y / size), t = tiles.find(q => q.x === tx && q.y === ty); return t ? t.meters[(y - ty * size) * size + x - tx * size]! : NaN }
  const p = [at(i, j), at(i + 1, j), at(i, j + 1), at(i + 1, j + 1)], w = [(1 - a) * (1 - b), a * (1 - b), (1 - a) * b, a * b]; let sum = 0, all = 0
  p.forEach((h, k) => { if (Number.isFinite(h)) { sum += h * w[k]!; all += w[k]! } }); return all > 0 ? sum / all : NaN
}
export interface Grid { area: Area; cols: number; rows: number; /** From the northwest corner, row by row. */ meters: Float32Array }
export function gridOf(tiles: readonly Heights[], area: Area, long = 260): Grid {
  const k = Math.cos((area.south + area.north) / 2 * Math.PI / 180), w = (area.east - area.west) * k, t = area.north - area.south, step = Math.max(w, t) / (long - 1), cols = Math.max(2, Math.round(w / step) + 1), rows = Math.max(2, Math.round(t / step) + 1), meters = new Float32Array(cols * rows)
  for (let j = 0; j < rows; j++) for (let i = 0; i < cols; i++) meters[j * cols + i] = heightAt(tiles, area.north - t * j / (rows - 1), area.west + (area.east - area.west) * i / (cols - 1))
  return { area, cols, rows, meters }
}
export function onGrid(g: Grid, lat: number, lng: number): number {
  const u = Math.min(g.cols - 1, Math.max(0, (lng - g.area.west) / (g.area.east - g.area.west) * (g.cols - 1))), v = Math.min(g.rows - 1, Math.max(0, (g.area.north - lat) / (g.area.north - g.area.south) * (g.rows - 1))), i = Math.min(g.cols - 2, Math.floor(u)), j = Math.min(g.rows - 2, Math.floor(v)), a = u - i, b = v - j, m = g.meters, k = j * g.cols + i
  return (m[k]! * (1 - a) + m[k + 1]! * a) * (1 - b) + (m[k + g.cols]! * (1 - a) + m[k + g.cols + 1]! * a) * b
}
/** How high the foot of the climb is above the sea. The ride's own elevations can be off by tens of meters, so the map's are used for the level. */
export const footOf = (g: Grid, c: Climb): number => { const v = c.detail!.road.map(p => onGrid(g, p[0], p[1]) - p[2]).filter(Number.isFinite); return v.length ? median(v) : NaN }

const inside = (a: Area, p: Point) => p[0] > a.south && p[0] < a.north && p[1] > a.west && p[1] < a.east
const placeIn = (t: Shapes, extent: number, x: number, y: number): Point => [latAt(t.y + y / extent, t.z), lngAt(t.x + x / extent, t.z)]
const LATIN = /^[\p{Script=Latin}\p{N}\p{P}\p{Zs}\p{S}\p{M}]+$/u
/** Languages written in other letters. Their readers get the names as they are on the signs. */
const OTHER = new Set(['ar', 'be', 'bg', 'bn', 'el', 'fa', 'he', 'hi', 'hy', 'ja', 'ka', 'kk', 'ko', 'mk', 'mr', 'ne', 'ru', 'sr', 'ta', 'te', 'th', 'uk', 'ur', 'zh'])
export const readable = (text: string, lang: string) => OTHER.has(lang) || LATIN.test(text)
/** A name the reader can read, or the local one when the map has no other. */
export function nameIn(tags: Record<string, unknown>, lang = 'en'): string {
  const all = [tags[`name:${lang}`], ...(OTHER.has(lang) ? [] : [tags['name:latin'], tags['name:en'], tags.name_en, tags.name_int]), tags.name].filter((v): v is string => typeof v === 'string' && v.trim() !== '').map(v => v.trim())
  return all.find(v => v.length <= 40 && readable(v, lang)) ?? String(tags.name ?? all[0] ?? '').trim()
}
const TOWNS: Record<string, number> = { city: 0, town: 1, village: 2, suburb: 3, hamlet: 3, quarter: 5, neighbourhood: 6, isolated_dwelling: 7, locality: 7 }, ROADS: Record<string, number> = { motorway: 0, trunk: 1, primary: 1, secondary: 2, tertiary: 3, minor: 5 }

/** The names in the area. A name that comes in several pieces is shown once, at the piece nearest to the road. */
export function namesIn(tiles: readonly Shapes[], area: Area, road: readonly (readonly number[])[], lang = 'en'): Name[] {
  const found = new Map<string, Name & { far: number }>(), few = road.filter((_, i) => i % Math.max(1, Math.floor(road.length / 40)) === 0), far = (p: Point) => Math.min(...few.map(q => apart(p, [q[0]!, q[1]!])))
  const add = (n: Name) => { if (!n.text || n.text.length > 40 || !inside(area, n.at)) return; const key = `${n.kind}|${n.text}`, d = far(n.at), had = found.get(key); if (!had || d < had.far) found.set(key, { ...n, far: d }) }
  for (const t of tiles) for (const [layer, { extent, features }] of Object.entries(t.layers)) for (const f of features) {
    const p = f.rings[0]?.[0]; if (!p) continue; const text = nameIn(f.tags, lang), local = localName(f.tags, text), kind = String(f.tags.class ?? '')
    if (layer === 'place' && kind in TOWNS) add({ text, local, kind: 'town', rank: TOWNS[kind]!, at: placeIn(t, extent, ...p) })
    else if (layer === 'mountain_peak') add({ text, local, kind: 'peak', rank: Number(f.tags.rank ?? 5) / 5, at: placeIn(t, extent, ...p), up: typeof f.tags.ele === 'number' ? f.tags.ele : undefined })
    else if (layer === 'water_name' && f.type === 1) add({ text, local, kind: 'water', rank: kind === 'lake' ? 1 : 2, at: placeIn(t, extent, ...p) })
    else if (layer === 'waterway' && f.type === 2 && (kind === 'river' || kind === 'stream')) { const line = f.rings[0]!; add({ text, local, kind: 'water', rank: kind === 'river' ? 1 : 4, at: placeIn(t, extent, ...line[line.length >> 1]!) }) }
    else if (layer === 'transportation_name' && f.type === 2 && kind in ROADS) for (const line of f.rings) add({ text: text || String(f.tags.ref ?? ''), local, kind: 'road', rank: ROADS[kind]!, at: placeIn(t, extent, ...line[line.length >> 1]!) })
  }
  // Names in letters the reader does not know come last.
  return [...found.values()].map(n => readable(n.text, lang) ? n : { ...n, rank: n.rank + 4 }).sort((a, b) => a.rank - b.rank || a.far - b.far)
}

/** Meters from a place to a line of a tile. */
function toLine(t: Shapes, extent: number, line: readonly (readonly [number, number])[], p: Point): number {
  const k = 40075017 * Math.cos(p[0] * Math.PI / 180) / 2 ** t.z / extent, x = (tileX(p[1], t.z) - t.x) * extent, y = (tileY(p[0], t.z) - t.y) * extent; let near = Infinity
  for (let i = 1; i < line.length; i++) { const a = line[i - 1]!, b = line[i]!, ex = b[0] - a[0], ey = b[1] - a[1], s = Math.max(0, Math.min(1, ((x - a[0]) * ex + (y - a[1]) * ey) / (ex * ex + ey * ey || 1))); near = Math.min(near, Math.hypot(a[0] + ex * s - x, a[1] + ey * s - y)) }
  return near * k
}
export interface Town { text: string; /** The name on the signs, when it is another one. */ local?: string; at: Point; /** Meters from the climb. */ away: number }
export interface Where { road: string; pass: string; /** Original names of the road, the pass and the town, when they are other ones. */ local?: { road?: string; pass?: string; town?: string }; /** The nearest place with a name the reader can read. */ town: string; /** Meters from the climb. */ away: number; /** Up to two larger towns or cities farther off, the nearer one first. */ larger: Town[] }
const NO_ROAD = new Set(['aerialway', 'ferry', 'rail', 'transit'])
/** The road most of the climb follows, a pass or peak at its top, and the towns around it. `wide` holds the towns near it, and `far` the larger ones. */
export function whereIs(near: readonly Shapes[], wide: readonly Shapes[], c: Climb, far: readonly Shapes[] = [], lang = 'en'): Where {
  const signs = new Map<string, string>(), road = c.detail!.road, few = Array.from({ length: 40 }, (_, i) => road[Math.round(i / 39 * (road.length - 1))]!), names = new Map<string, number>(), numbers = new Map<string, number>()
  for (const q of few) {
    const p: Point = [q[0], q[1]]; let best: Record<string, unknown> | null = null, least = 35
    for (const t of near) { const l = t.layers.transportation_name; if (!l) continue; const u = tileX(p[1], t.z) - t.x, v = tileY(p[0], t.z) - t.y; if (u < -.02 || u > 1.02 || v < -.02 || v > 1.02) continue
      for (const f of l.features) if (f.type === 2 && !NO_ROAD.has(String(f.tags.class))) { for (const line of f.rings) { const d = toLine(t, l.extent, line, p); if (d < least) { least = d; best = f.tags } } } }
    if (best) { const text = nameIn(best, lang), local = localName(best, text); if (local) signs.set(text, local) }
    if (best) for (const [all, text] of [[names, nameIn(best, lang)], [numbers, String((best as Record<string, unknown>).ref ?? '')]] as const) if (text) all.set(text, (all.get(text) ?? 0) + 1)
  }
  // A long climb can change its name in every village and keep its number.
  const most = (all: Map<string, number>) => { const [text = '', count = 0] = [...all].sort((a, b) => b[1] - a[1])[0] ?? []; return count >= 16 ? text : '' }, top: Point = [road.at(-1)![0], road.at(-1)![1]]
  const spots = (tiles: readonly Shapes[], layer: string) => tiles.flatMap(t => (t.layers[layer]?.features ?? []).flatMap(f => f.rings[0]?.[0] && nameIn(f.tags, lang) && (layer !== 'place' || readable(nameIn(f.tags, lang), lang)) ? [{ text: nameIn(f.tags, lang), local: localName(f.tags, nameIn(f.tags, lang)), kind: String(f.tags.class ?? ''), size: Number(f.tags.rank ?? 20), at: placeIn(t, t.layers[layer]!.extent, ...f.rings[0]![0]!) }] : []))
  const pass = spots(near, 'mountain_peak').map(p => ({ ...p, d: apart(p.at, top) })).filter(p => p.d < 350).sort((a, b) => a.d - b.d)[0]
  const off = (p: Point) => Math.min(...few.map(q => apart(p, [q[0], q[1]])))
  // A town a little farther away says more than a hamlet next to the road.
  const towns = spots([...wide, ...near], 'place').filter(p => (TOWNS[p.kind] ?? 9) <= 3).map(p => ({ ...p, d: off(p.at) })).sort((a, b) => a.d + 1000 * TOWNS[a.kind]! - b.d - 1000 * TOWNS[b.kind]!), town = towns[0]
  // Of the larger ones, first the one that is close for its size, then one that more people know. The map ranks big cities with small numbers.
  const big = spots(far, 'place').filter(p => p.kind === 'city' || p.kind === 'town').map(p => ({ text: p.text, local: p.local, at: p.at, size: p.size, away: off(p.at) })).filter((p, i, all) => p.text !== town?.text && p.away < 120000 && all.findIndex(v => v.text === p.text) === i)
  const first = [...big].sort((a, b) => a.away + 3000 * a.size - b.away - 3000 * b.size)[0], second = first && big.filter(p => p !== first && p.size <= Math.min(8, first.size - 2)).sort((a, b) => a.away + 6000 * a.size - b.away - 6000 * b.size)[0]
  const way = most(names) || most(numbers), local = { ...(signs.get(way) && { road: signs.get(way) }), ...(pass?.local && { pass: pass.local }), ...(town?.local && { town: town.local }) }
  return { road: way, pass: pass?.text ?? '', ...(Object.keys(local).length ? { local } : {}), town: town?.text ?? '', away: town?.d ?? NaN, larger: [first, second].filter(v => !!v).map(({ text, local, at, away }) => ({ text, ...(local ? { local } : {}), at, away })) }
}
/** The larger towns that lie outside the map, at its edge in their direction, with their distance. */
export function beyond(w: Where, area: Area): (Town & { edge: Point })[] {
  const mid: Point = [(area.south + area.north) / 2, (area.west + area.east) / 2], half = [(area.north - area.south) / 2, (area.east - area.west) / 2] as const
  return w.larger.filter(t => !inside(area, t.at)).map(t => { const dy = (t.at[0] - mid[0]) / half[0], dx = (t.at[1] - mid[1]) / half[1], k = .74 / Math.max(Math.abs(dx), Math.abs(dy)); return { ...t, edge: [mid[0] + dy * k * half[0], mid[1] + dx * k * half[1]] as Point } })
}
/** A name for a climb the rider has not named, such as "Hill Road near Springfield". Empty when the map says too little. */
export const suggestedName = (w: Where, lang = 'en') => {
  const what = [w.pass, w.road].find(v => v && readable(v, lang)) ?? '', near = w.town && w.away < 15000 ? w.town : w.larger[0]?.text ?? ''
  return (what && near && what !== near ? `${what} near ${near}` : what || (near && (w.town ? w.away < 6000 : true) ? `Climb near ${near}` : '')).slice(0, 60)
}
