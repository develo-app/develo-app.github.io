// The map on a poster, as in the 3-D view of a climb: woods, water and roads painted for the land, and the names of towns, peaks and rivers around it.
// It is loaded only when the rider asks for it.
import { nameIn, namesIn, type Name, type Shapes } from '../../calc/land.ts'
import { latAt, lngAt, tileX, tileY, type Area, type Ring } from '../../calc/tiles.ts'
import { language, shapesIn } from '../land.ts'
import { frame, type Grid, type Pack } from './land.ts'

/** A name with its place in meters from the middle of the climb. */
export interface Place extends Name { spot: [x: number, y: number] }
/** How much wood (red), water (green) and road (blue) there is at every place. Each set of colors tints them in its own way. */
export interface Chart { near: HTMLCanvasElement; far: HTMLCanvasElement; names: Place[] }

type Box = Pick<Grid, 'W' | 'H' | 'res' | 'org'>
const WOOD: Record<string, number> = { wood: 1, wetland: .55, grass: .3 }
/** Width in meters, the smallest width in pixels, and the strength of each kind of road, the largest last. */
const ROAD: [kind: string, meters: number, least: number, much: number][] = [['path', 3, .8, .35], ['track', 4, .8, .4], ['service', 5, .9, .4], ['minor', 7, 1.2, .7], ['tertiary', 10, 1.8, .9], ['secondary', 12, 2.1, 1], ['primary', 14, 2.4, 1], ['trunk', 17, 2.7, 1], ['motorway', 20, 3, 1]]
/** The corners of a square of ground on the globe. */
export function areaOf(b: Box, lat: number, lng: number): Area {
  // One tile that spans the whole world makes the way back from the flat map short.
  const f = frame(lat, lng), wide = 2 * Math.PI * 6378137, at = (x: number, y: number) => [latAt(.5 - (f.Y - y * f.k) / wide, 0), lngAt((f.X + x * f.k) / wide + .5, 0)] as const, [north, west] = at(b.org[0]!, b.org[1]!), [south, east] = at(b.org[0]! + b.W * b.res, b.org[1]! + b.H * b.res)
  return { north, south, west, east }
}
/** Paints the tiles over a square of ground. `least` is the smallest kind of road that is drawn. */
function paint(tiles: readonly Shapes[], area: Area, b: Box, long: number, least: number): HTMLCanvasElement {
  const c = document.createElement('canvas'), k = long / Math.max(b.W, b.H); c.width = Math.round(b.W * k); c.height = Math.round(b.H * k)
  const g = c.getContext('2d', { alpha: false })!, per = b.res / k; g.fillStyle = '#000'; g.fillRect(0, 0, c.width, c.height); g.globalCompositeOperation = 'lighten'; g.lineJoin = g.lineCap = 'round'
  const each = (draw: (t: Shapes, path: (rings: readonly Ring[], extent: number, closed: boolean) => Path2D) => void) => { for (const t of tiles) {
    const u0 = tileX(area.west, t.z), u1 = tileX(area.east, t.z), v0 = tileY(area.north, t.z), v1 = tileY(area.south, t.z), X = (u: number) => (u - u0) / (u1 - u0) * c.width, Y = (v: number) => (v - v0) / (v1 - v0) * c.height, x0 = Math.round(X(t.x)), y0 = Math.round(Y(t.y))
    // Tiles reach over their edges, and end on whole pixels here, so that no seam shows.
    g.save(); g.beginPath(); g.rect(x0, y0, Math.round(X(t.x + 1)) - x0, Math.round(Y(t.y + 1)) - y0); g.clip()
    draw(t, (rings, extent, closed) => { const p = new Path2D(); for (const r of rings) { r.forEach(([x, y], i) => { const a = X(t.x + x / extent), d = Y(t.y + y / extent); if (i) p.lineTo(a, d); else p.moveTo(a, d) }); if (closed) p.closePath() } return p }); g.restore()
  } }, shade = (v: number, at: 0 | 1 | 2) => `rgb(${[0, 1, 2].map(i => i === at ? Math.round(v * 255) : 0).join()})`
  each((t, path) => {
    const { landcover: l, water: w, waterway: r } = t.layers
    for (const v of l?.features ?? []) { const much = WOOD[String(v.tags.class)]; if (v.type === 3 && much) { g.fillStyle = shade(much, 0); g.fill(path(v.rings, l!.extent, true), 'evenodd') } }
    g.fillStyle = g.strokeStyle = shade(1, 1); for (const v of w?.features ?? []) if (v.type === 3) g.fill(path(v.rings, w!.extent, true), 'evenodd')
    for (const v of r?.features ?? []) if (v.type === 2 && v.tags.brunnel !== 'tunnel') { const river = v.tags.class === 'river'; g.lineWidth = Math.max(river ? 2.4 : 1.1, (river ? 14 : 4) / per); g.stroke(path(v.rings, r!.extent, false)) }
  })
  ROAD.forEach(([kind, meters, thin, much], i) => { if (i >= least) each((t, path) => { const l = t.layers.transportation; for (const v of l?.features ?? []) if (v.type === 2 && v.tags.class === kind && v.tags.brunnel !== 'tunnel') { g.strokeStyle = shade(much, 2); g.lineWidth = Math.max(thin, meters / per); g.stroke(path(v.rings, l!.extent, false)) } }) })
  return c
}
/** Rivers and roads run on, so their names can stand at many places. The poster takes the first that is free in its view. */
export function along(tiles: readonly Shapes[], lang: string): Name[] {
  const out: Name[] = [], WAYS: Record<string, number> = { motorway: 0, trunk: 1, primary: 1, secondary: 2, tertiary: 3, minor: 5 }
  for (const t of tiles) for (const layer of ['waterway', 'transportation_name'] as const) { const l = t.layers[layer]; for (const v of l?.features ?? []) {
    const water = layer === 'waterway', kind = String(v.tags.class), text = nameIn(v.tags, lang), rank = water ? kind === 'river' ? .4 : undefined : WAYS[kind]; if (v.type !== 2 || v.tags.brunnel || !text || text.length > 40 || rank === undefined) continue
    for (const line of v.rings) for (const k of line.length > 8 ? [.25, .5, .75] : [.5]) { const [x, y] = line[Math.floor(line.length * k)]!; if (x >= 0 && y >= 0 && x < l!.extent && y < l!.extent) out.push({ text, kind: water ? 'water' : 'road', rank, at: [latAt(t.y + y / l!.extent, t.z), lngAt(t.x + x / l!.extent, t.z)] }) }
  } }
  return out
}
const kept = new WeakMap<Pack, Promise<Chart>>()
/** The map around a climb. A failed one is asked for again the next time. */
export function chartOf(p: Pack): Promise<Chart> {
  const had = kept.get(p); if (had) return had
  const make = async (): Promise<Chart> => {
    const { m, lat, lng } = p, f = frame(lat, lng), near = areaOf(m, lat, lng), far = areaOf(m.far, lat, lng), [close, wide] = await Promise.all([shapesIn(near, 6), shapesIn(far, 4)]), line = m.road.filter((_, i) => i % 20 === 0).map(q => { const a = areaOf({ W: 0, H: 0, res: 1, org: q }, lat, lng); return [a.north, a.west] })
    // Ponds are only on the close tiles. Quarries and the like are kept as peaks without a height, and so are passes, which matter to riders.
    const PASS = /\b(col|pass|passo|joch|sattel|puerto|collado|gap|saddle)\b/i, seen = new Set<string>(), spots = [...namesIn(close, near, line, language()).filter(n => n.kind !== 'water'), ...namesIn(wide, far, line, language())].filter(n => n.kind !== 'road' && (n.kind !== 'peak' || n.up !== undefined || PASS.test(n.text))).filter(n => { const k = `${n.kind}|${n.text}`; return !seen.has(k) && !!seen.add(k) }), names = [...spots, ...along(close, language())].map(n => ({ ...n, spot: f.to(n.at[0], n.at[1]) as [number, number] }))
    return { near: paint(close, near, m, 4096, 0), far: paint(wide, far, m.far, 2048, 4), names }
  }
  const made = make(); kept.set(p, made); made.catch(() => kept.delete(p)); return made
}
