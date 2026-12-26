// Loads the real land around a climb from two public map services, after the rider has allowed it, and paints the map that lies on it.
// Only the numbers of the map tiles are sent. They cover a few miles around the climb.
import type { Climb } from '../calc/climbs.ts'
import { footOf, gridOf, namesIn, whereIs, type Grid, type Heights, type Name, type Shapes, type Where } from '../calc/land.ts'
import { lngAt, latAt, metersOf, readPng, readTile, tilesIn, tileY, zoomFor, type Area, type Ring } from '../calc/tiles.ts'
import { h } from './dom.ts'
import { distance, height } from './format.ts'
import { settings } from './settings.ts'

const HEIGHTS = 'https://s3.amazonaws.com/elevation-tiles-prod/terrarium', SHAPES = 'https://tiles.openfreemap.org/planet'
export const landAllowed = () => settings().maps === true

const kept = new Map<string, Promise<unknown>>()
/** Everything asked for in this visit, the newest last. A failed request is asked again the next time. */
function once<T>(key: string, get: () => Promise<T>): Promise<T> {
  const had = kept.get(key) as Promise<T> | undefined; if (had) { kept.delete(key); kept.set(key, had); return had }
  const made = get(); kept.set(key, made); made.catch(() => kept.delete(key)); while (kept.size > 120) kept.delete(kept.keys().next().value!); return made
}
async function ask(address: string): Promise<Response> {
  const r = await fetch(address, { credentials: 'omit', signal: AbortSignal.timeout(20_000) }); if (!r.ok) throw new Error(`map ${r.status}`); return r
}
const heights = (t: { z: number; x: number; y: number }) => once(`h${t.z}/${t.x}/${t.y}`, async (): Promise<Heights> => {
  const p = await readPng(new Uint8Array(await (await ask(`${HEIGHTS}/${t.z}/${t.x}/${t.y}.png`)).arrayBuffer())), meters = new Float32Array(p.width * p.height); for (let i = 0; i < meters.length; i++) meters[i] = metersOf(p.pixels, i * p.channels)
  return { ...t, size: p.width, meters }
})
const LAYERS = new Set(['landcover', 'landuse', 'water', 'waterway', 'transportation', 'building', 'place', 'mountain_peak', 'water_name', 'transportation_name'])
/** The address of the tiles changes with every edition of the map. */
const edition = () => once('edition', async () => { const v = await (await ask(SHAPES)).json() as { tiles?: unknown[] }, a = String(v.tiles?.[0] ?? ''); if (!a.startsWith('https://tiles.openfreemap.org/')) throw new Error('map address'); return a })
const shapes = (t: { z: number; x: number; y: number }) => once(`s${t.z}/${t.x}/${t.y}`, async (): Promise<Shapes> => {
  const address = (await edition()).replace('{z}', String(t.z)).replace('{x}', String(t.x)).replace('{y}', String(t.y)); return { ...t, layers: readTile(new Uint8Array(await (await ask(address)).arrayBuffer()), LAYERS) }
})

/** One tile of the map. */
export const shapeTile = (t: { z: number; x: number; y: number }): Promise<Shapes> => shapes(t)

/** The map of an area, without its heights, in about `most` tiles from side to side. */
export const shapesIn = (area: Area, most: number): Promise<Shapes[]> => Promise.all(tilesIn(area, zoomFor(area, most, 14)).map(shapes))

/** The first part of the language of this browser, such as "en". */
export const language = () => (globalThis.navigator?.language ?? 'en').toLowerCase().split('-')[0]!
export interface Land { grid: Grid; /** The foot of the climb above the sea, in meters. */ foot: number; names: Name[]; tiles: Shapes[] }
export function landFor(area: Area, c: Climb, long = 260): Promise<Land> {
  return once(`land ${long} ${[area.south, area.west, area.north, area.east].map(v => v.toFixed(4)).join()} ${c.detail!.road.length}`, async () => {
    const [h, s] = await Promise.all([Promise.all(tilesIn(area, zoomFor(area, 2.6, 14)).map(heights)), Promise.all(tilesIn(area, zoomFor(area, 2, 14)).map(shapes))])
    const grid = gridOf(h, area, long)
    // The elevation tiles go on below the sea.
    if (s.some(t => t.layers.water?.features.some(f => f.tags.class === 'ocean'))) grid.meters.forEach((v, i) => { if (v < 0) grid.meters[i] = 0 })
    const foot = footOf(grid, c); if (!Number.isFinite(foot) || grid.meters.some(v => !Number.isFinite(v))) throw new Error('no elevations')
    return { grid, foot, names: namesIn(s, area, c.detail!.road, language()), tiles: s }
  })
}
/** Where a climb is, in words. It takes one or two small tiles. */
export function whereFor(c: Climb): Promise<Where> {
  const road = c.detail!.road, lat = road.map(p => p[0]), lng = road.map(p => p[1]), area: Area = { south: Math.min(...lat), north: Math.max(...lat), west: Math.min(...lng), east: Math.max(...lng) }, m = { south: area.south - .03, north: area.north + .03, west: area.west - .04, east: area.east + .04 }
  return once(`where ${lat[0]},${lng[0]},${lat.at(-1)},${lng.at(-1)}`, async () => { const f = { south: area.south - .7, north: area.north + .7, west: area.west - .9, east: area.east + .9 }, [near, wide, far] = await Promise.all([Promise.all(tilesIn(area, zoomFor(area, 1.6, 14)).map(shapes)), Promise.all(tilesIn(m, zoomFor(m, 1, 11)).map(shapes)), Promise.all(tilesIn(f, zoomFor(f, 1.4, 8)).map(shapes))]); return whereIs(near, wide, c, far, language()) })
}

// ---- painting ----
const COVER: Record<string, string> = { wood: 'rgba(38,92,72,.30)', grass: 'rgba(150,186,120,.22)', wetland: 'rgba(70,140,140,.25)', farmland: 'rgba(220,206,140,.20)', rock: 'rgba(120,118,112,.30)', sand: 'rgba(236,220,170,.5)', ice: 'rgba(246,250,253,.85)' }
const USE: Record<string, string> = { residential: 'rgba(238,232,220,.42)', suburb: 'rgba(238,232,220,.42)', commercial: 'rgba(238,228,214,.42)', industrial: 'rgba(222,220,222,.42)' }
/** Width in meters, and the smallest width in pixels, of each kind of road. */
const ROAD: Record<string, [meters: number, least: number]> = { motorway: [18, 4.5], trunk: [20, 4.5], primary: [17, 4], secondary: [14, 3.4], tertiary: [12, 3], minor: [8, 2], service: [5, 1.1], track: [4, 1], path: [3, .8] }
/** The map without its background: woods, water, roads and buildings, with clear parts in between, so that the colors of the elevation show through. */
/** With `flat`, the picture runs evenly from north to south like the tiles do, and not by degrees. */
export function paintMap(land: { grid: { area: Area }; tiles: readonly Shapes[] }, long: number, flat = false): HTMLCanvasElement {
  const { area } = land.grid, k = Math.cos((area.south + area.north) / 2 * Math.PI / 180), w = (area.east - area.west) * k, t = area.north - area.south, W = Math.round(long * Math.min(1, w / t)), H = Math.round(long * Math.min(1, t / w)), canvas = document.createElement('canvas'); canvas.width = W; canvas.height = H
  const g = canvas.getContext('2d')!, meters = t * 111195 / H, fine = long / 2048; g.lineJoin = g.lineCap = 'round'
  const each = (f: (layer: (name: string) => { type: number; kind: string; tags: Record<string, unknown>; path: Path2D }[]) => void) => { for (const tile of land.tiles) {
    const x0 = (lngAt(tile.x, tile.z) - area.west) / (area.east - area.west) * W, x1 = (lngAt(tile.x + 1, tile.z) - area.west) / (area.east - area.west) * W, down = (y: number) => flat ? (y - tileY(area.north, tile.z)) / (tileY(area.south, tile.z) - tileY(area.north, tile.z)) * H : (area.north - latAt(y, tile.z)) / t * H, y0 = down(tile.y), y1 = down(tile.y + 1)
    g.save(); g.beginPath(); g.rect(x0, y0, x1 - x0, y1 - y0); g.clip()
    f(name => { const l = tile.layers[name]; return l ? l.features.filter(v => v.type > 1).map(v => ({ type: v.type, kind: String(v.tags.class ?? ''), tags: v.tags, path: trace(v.rings, v.type === 3, x0, y0, (x1 - x0) / l.extent, (y1 - y0) / l.extent) })) : [] }); g.restore()
  } }
  each(layer => {
    for (const v of layer('landcover')) if (v.type === 3 && COVER[v.kind]) { g.fillStyle = COVER[v.kind]!; g.fill(v.path, 'evenodd') }
    for (const v of layer('landuse')) if (v.type === 3 && USE[v.kind]) { g.fillStyle = USE[v.kind]!; g.fill(v.path, 'evenodd') }
    g.fillStyle = '#6fb1d6'; for (const v of layer('water')) if (v.type === 3) g.fill(v.path, 'evenodd')
    g.strokeStyle = '#6fb1d6'; for (const v of layer('waterway')) if (v.tags.brunnel !== 'tunnel') { g.lineWidth = Math.max((v.kind === 'river' ? 4 : 1.8) * fine, (v.kind === 'river' ? 14 : 4) / meters); g.stroke(v.path) }
    g.fillStyle = 'rgba(96,92,104,.55)'; for (const v of layer('building')) if (v.type === 3) g.fill(v.path, 'evenodd')
  })
  // All borders first, so that no road is cut by the border of another one, even from one tile to the next.
  const order = Object.keys(ROAD).reverse()
  for (const border of [true, false]) for (const kind of order) each(layer => { for (const v of layer('transportation')) if (v.kind === kind && v.type === 2 && v.tags.brunnel !== 'tunnel') {
    const [wide, least] = ROAD[kind]!, line = Math.max(least * fine, wide / meters), small = kind === 'path' || kind === 'track' || kind === 'service'; if (border && small) continue
    g.strokeStyle = border ? 'rgba(40,62,66,.42)' : small ? 'rgba(255,255,255,.42)' : kind === 'minor' ? 'rgba(255,255,255,.78)' : 'rgba(255,253,246,.95)'; g.lineWidth = border ? line + 1.8 * fine : line; g.stroke(v.path)
  } })
  return canvas
}
function trace(rings: Ring[], closed: boolean, x0: number, y0: number, sx: number, sy: number): Path2D {
  const p = new Path2D(); for (const r of rings) { r.forEach(([x, y], i) => i ? p.lineTo(x0 + x * sx, y0 + y * sy) : p.moveTo(x0 + x * sx, y0 + y * sy)); if (closed) p.closePath() } return p
}

const STOPS: [at: number, color: [number, number, number]][] = [[0, [71, 130, 130]], [.43, [130, 180, 159]], [.72, [202, 211, 179]], [1, [242, 242, 226]]]
/** The colors of the elevation with light from the northwest, for the map seen from above. They are the colors of the 3-D view. */
export function paintRelief(land: Land, top: number, dark: boolean): HTMLCanvasElement {
  const { cols, rows, meters, area } = land.grid, canvas = document.createElement('canvas'), g = canvas.getContext('2d')!, image = g.createImageData(cols, rows), step = (area.north - area.south) * 111195 / (rows - 1), low = meters.reduce((a, v) => Math.min(a, v), Infinity), high = meters.reduce((a, v) => Math.max(a, v), top), rise = 1.2 * Math.min(6, Math.max(1, 260 / Math.max(30, high - low)))
  canvas.width = cols; canvas.height = rows
  for (let j = 0; j < rows; j++) for (let i = 0; i < cols; i++) {
    const at = (a: number, b: number) => meters[Math.min(rows - 1, Math.max(0, b)) * cols + Math.min(cols - 1, Math.max(0, a))]!, dx = (at(i + 1, j) - at(i - 1, j)) / (2 * step) * rise, dy = (at(i, j + 1) - at(i, j - 1)) / (2 * step) * rise, n = Math.hypot(dx, dy, 1), light = (dx * .5 + dy * .5 + .707) / n, v = (at(i, j) - low) / Math.max(1, high - low), s = Math.max(1, STOPS.findIndex(q => v <= q[0])), [a, ca] = STOPS[s - 1]!, [b, cb] = STOPS[s]!, f = Math.min(1, Math.max(0, (v - a) / (b - a))), bright = (.42 + .82 * light) * (dark ? .62 : 1)
    for (let c = 0; c < 3; c++) image.data[(j * cols + i) * 4 + c] = Math.min(255, (ca[c]! + (cb[c]! - ca[c]!) * f) * bright); image.data[(j * cols + i) * 4 + 3] = 255
  }
  g.putImageData(image, 0, 0); return canvas
}

/** A name on the map. */
export const nameTag = (n: Name) => h('div', { class: `land-name ${n.kind}` }, h('span', {}, n.text, n.local && h('small', { class: 'local' }, ` ${n.local}`), n.up !== undefined && h('small', {}, ` ${height(n.up)}`)))

/** A larger town outside the map, with how far it is. */
export const awayTag = (t: { text: string; local?: string; away: number }) => h('div', { class: 'land-name away' }, h('span', {}, t.text, t.local && h('small', { class: 'local' }, ` ${t.local}`), h('small', {}, ` ${distance(t.away, 0)}`)))
