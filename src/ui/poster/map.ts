// The map on a poster. It is the one of the 3-D view of a climb: its woods, water, roads and buildings, and the names of towns, peaks and rivers around it.
// It is loaded only when the rider asks for it.
import { nameIn, namesIn, type Name, type Shapes } from '../../calc/land.ts'
import { latAt, lngAt, type Area } from '../../calc/tiles.ts'
import { language, paintMap, shapesIn } from '../land.ts'
import { frame, type Grid, type Pack } from './land.ts'

/** A name with its place in meters from the middle of the climb. */
export interface Place extends Name { spot: [x: number, y: number] }
/** The map of the 3-D view, painted for the land near the climb and for the land far around it, and the names. */
export interface Chart { near: HTMLCanvasElement; far: HTMLCanvasElement; names: Place[] }

type Box = Pick<Grid, 'W' | 'H' | 'res' | 'org'>
/** The corners of a square of ground on the globe. */
export function areaOf(b: Box, lat: number, lng: number): Area {
  // One tile that spans the whole world makes the way back from the flat map short.
  const f = frame(lat, lng), wide = 2 * Math.PI * 6378137, at = (x: number, y: number) => [latAt(.5 - (f.Y - y * f.k) / wide, 0), lngAt((f.X + x * f.k) / wide + .5, 0)] as const, [north, west] = at(b.org[0]!, b.org[1]!), [south, east] = at(b.org[0]! + b.W * b.res, b.org[1]! + b.H * b.res)
  return { north, south, west, east }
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
    return { near: paintMap({ grid: { area: near }, tiles: close }, 4096, true), far: paintMap({ grid: { area: far }, tiles: wide }, 2048, true), names }
  }
  const made = make(); kept.set(p, made); made.catch(() => kept.delete(p)); return made
}
