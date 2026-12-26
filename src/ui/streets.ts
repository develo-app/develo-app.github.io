// Paints a map of streets seen from above, light like a usual street map or dark behind the rider's roads. Every tile is sorted once into shapes of one
// color, and then drawn at the size it has on the screen, so that streets stay sharp when the map comes closer than the closest tiles.
import type { Shapes } from '../calc/land.ts'
import type { Ring } from '../calc/tiles.ts'
import { language } from './land.ts'

export type Look = 'rides' | 'dark' | 'street'
type Road = 'motorway' | 'trunk' | 'primary' | 'secondary' | 'tertiary' | 'minor' | 'service' | 'track' | 'path' | 'cycleway' | 'rail'
interface Colors { paper: string; areas: Record<string, string>; building: string; roads: Record<Road, string>; edge: string; strong: string; name: string; halo: string }
export const COLORS: Record<'dark' | 'street', Colors> = {
  street: {
    paper: '#f4f1ea', areas: { town: '#ebe7df', work: '#e9e4e0', farm: '#eff0dc', grass: '#d3e6bf', wood: '#bfdcae', wet: '#d2e6dc', sand: '#f3e9c6', rock: '#e2dfda', ice: '#f3f9fd', water: '#a5d0ea' }, building: '#ddd6ca',
    roads: { motorway: '#f8c98d', trunk: '#fad39c', primary: '#fbe3ae', secondary: '#fdf3cd', tertiary: '#ffffff', minor: '#ffffff', service: '#ffffff', track: '#c2a777', path: '#cbb9a8', cycleway: '#2f8f7a', rail: '#b3aeb0' }, edge: '#cdc5b8', strong: '#dfa263', name: '#4d4a55', halo: '#ffffff'
  },
  dark: {
    paper: '#10122a', areas: { town: '#171a36', work: '#1a1d3a', farm: '#141830', grass: '#14272f', wood: '#13292e', wet: '#142a38', sand: '#26263a', rock: '#1c1f38', ice: '#2a3152', water: '#1f466b' }, building: '#22264a',
    roads: { motorway: '#4c5484', trunk: '#474f7c', primary: '#434a75', secondary: '#3d446c', tertiary: '#373d63', minor: '#2f3557', service: '#282d4c', track: '#2c3150', path: '#333a5c', cycleway: '#2f6d70', rail: '#33385a' }, edge: '#10122a', strong: '#10122a', name: '#a3abd0', halo: '#10122a'
  }
}
const COVER: Record<string, string> = { wood: 'wood', grass: 'grass', wetland: 'wet', farmland: 'farm', rock: 'rock', sand: 'sand', ice: 'ice' }
const USE: Record<string, string> = { residential: 'town', suburb: 'town', neighbourhood: 'town', commercial: 'work', retail: 'work', industrial: 'work', railway: 'work', cemetery: 'grass', pitch: 'grass', playground: 'grass' }
/** From the least to the most important, which is also the order of drawing: the first zoom at which the road is shown, its width in pixels at zoom 12, and whether it has an edge. */
const ROADS: [Road, from: number, wide: number, edged: boolean][] = [['rail', 11, .9, false], ['path', 14.6, .55, false], ['track', 13, .7, false], ['service', 13.6, .9, true], ['cycleway', 12, 1, false], ['minor', 11.4, 1.25, true], ['tertiary', 9.5, 1.9, true], ['secondary', 8.5, 2.3, true], ['primary', 7, 2.6, true], ['trunk', 5, 2.8, true], ['motorway', 4, 3.1, true]]
const roadWidth = (wide: number, zoom: number) => Math.max(.6, wide * 1.42 ** (zoom - 12))

interface Name { text: string; kind: Road; line: Ring }
export interface Sorted { z: number; x: number; y: number; extent: number; areas: [string, Path2D][]; water: Path2D; streams: Path2D; buildings: Path2D; roads: Map<Road, Path2D>; names: Name[]; places: { text: string; kind: string; rank: number; at: [number, number] }[] }
function trace(p: Path2D, rings: Ring[], closed: boolean) { for (const r of rings) { r.forEach(([x, y], i) => i ? p.lineTo(x, y) : p.moveTo(x, y)); if (closed) p.closePath() } }
const KINDS = new Set<string>(ROADS.map(r => r[0]))
/** A tile with its shapes put together by color. */
export function sortTile(t: Shapes): Sorted {
  const areas = new Map<string, Path2D>(), of = <K>(m: Map<K, Path2D>, k: K) => { let p = m.get(k); if (!p) m.set(k, p = new Path2D()); return p }, layer = (name: string) => t.layers[name]?.features ?? [], extent = Object.values(t.layers)[0]?.extent ?? 4096
  const out: Sorted = { z: t.z, x: t.x, y: t.y, extent, areas: [], water: new Path2D(), streams: new Path2D(), buildings: new Path2D(), roads: new Map(), names: [], places: [] }, called = (tags: Record<string, unknown>) => String(tags[`name:${language()}`] ?? tags.name ?? '')
  for (const v of layer('landuse')) { const k = USE[String(v.tags.class ?? '')]; if (v.type === 3 && k) trace(of(areas, k), v.rings, true) }
  for (const v of layer('landcover')) { const k = COVER[String(v.tags.class ?? '')]; if (v.type === 3 && k) trace(of(areas, k), v.rings, true) }
  out.areas = ['town', 'work', 'farm', 'grass', 'wood', 'wet', 'sand', 'rock', 'ice'].flatMap(k => { const p = areas.get(k); return p ? [[k, p] as [string, Path2D]] : [] })
  for (const v of layer('water')) if (v.type === 3) trace(out.water, v.rings, true)
  for (const v of layer('waterway')) if (v.type === 2 && v.tags.brunnel !== 'tunnel') trace(out.streams, v.rings, false)
  for (const v of layer('building')) if (v.type === 3) trace(out.buildings, v.rings, true)
  const kindOf = (tags: Record<string, unknown>) => { const k = String(tags.class ?? ''); return k === 'path' && tags.subclass === 'cycleway' ? 'cycleway' : k }
  for (const v of layer('transportation')) { const k = kindOf(v.tags); if (v.type === 2 && KINDS.has(k) && v.tags.brunnel !== 'tunnel') trace(of(out.roads, k as Road), v.rings, false) }
  for (const v of layer('transportation_name')) { const k = kindOf(v.tags), text = called(v.tags) || String(v.tags.ref ?? ''); if (v.type === 2 && KINDS.has(k) && k !== 'rail' && text) for (const line of v.rings) if (line.length > 1) out.names.push({ text, kind: k as Road, line }) }
  for (const v of layer('place')) { const at = v.rings[0]?.[0], text = called(v.tags); if (at && text) out.places.push({ text, kind: String(v.tags.class ?? ''), rank: Number(v.tags.rank ?? 50), at }) }
  return out
}

/** One place on the screen that a tile fills. When the tile itself is still on its way, a larger one stands in for it, cut to the same place. */
export interface Piece { tile: Sorted; /** The corner and the length of a side of the whole tile, in pixels. */ x: number; y: number; long: number; /** The part that is shown. */ cut: [x: number, y: number, long: number] }
/** Streets, water and woods, without names. `dpr` is the number of dots in a pixel. */
export function paintStreets(g: CanvasRenderingContext2D, pieces: readonly Piece[], zoom: number, look: 'dark' | 'street', dpr: number) {
  const C = COLORS[look]; g.save(); g.lineJoin = g.lineCap = 'round'
  const each = (f: (t: Sorted, px: number) => void) => { for (const p of pieces) {
    const k = p.long / p.tile.extent * dpr; g.save(); g.setTransform(1, 0, 0, 1, 0, 0); g.beginPath(); g.rect(p.cut[0] * dpr - .5, p.cut[1] * dpr - .5, p.cut[2] * dpr + 1, p.cut[2] * dpr + 1); g.clip(); g.setTransform(k, 0, 0, k, p.x * dpr, p.y * dpr); f(p.tile, dpr / k); g.restore()
  } }
  each((t, px) => {
    for (const [k, path] of t.areas) { g.fillStyle = C.areas[k]!; g.fill(path) }
    g.fillStyle = g.strokeStyle = C.areas.water!; g.fill(t.water, 'evenodd'); g.lineWidth = Math.max(.7, .8 * 1.4 ** (zoom - 12)) * px; g.stroke(t.streams)
    if (zoom >= 13.2) { g.fillStyle = C.building; g.fill(t.buildings) }
  })
  const shown = ROADS.filter(r => zoom >= r[1])
  // All edges come first, so that no street is cut by the edge of another one.
  each((t, px) => { for (const [k, , wide, edged] of shown) { const p = t.roads.get(k); if (!p || !edged) continue; g.strokeStyle = k === 'motorway' || k === 'trunk' ? C.strong : C.edge; g.lineWidth = (roadWidth(wide, zoom) + (zoom > 12 ? 1.6 : 1)) * px; g.stroke(p) } })
  each((t, px) => { for (const [k, , wide] of shown) { const p = t.roads.get(k); if (!p) continue; g.strokeStyle = C.roads[k]; g.lineWidth = roadWidth(wide, zoom) * px; g.setLineDash(k === 'path' || k === 'track' ? [3 * px, 3 * px] : []); g.stroke(p) } })
  g.restore()
}

export type Box = [x0: number, y0: number, x1: number, y1: number]
export const free = (b: Box, used: readonly Box[]) => !used.some(u => u[0] < b[2] && u[2] > b[0] && u[1] < b[3] && u[3] > b[1])
/** The names of streets, along the street, where there is room for them. They are written after the rides, so that a ride does not hide them. */
export function paintNames(g: CanvasRenderingContext2D, pieces: readonly Piece[], zoom: number, look: 'dark' | 'street', dpr: number, W: number, H: number, taken: readonly Box[]) {
  if (zoom < 11.5) return
  const C = COLORS[look], used = [...taken], had = new Map<string, [number, number][]>(), order = new Map(ROADS.map((r, i) => [r[0], i])), least = zoom < 12.5 ? order.get('secondary')! : zoom < 13.7 ? order.get('tertiary')! : zoom < 14.4 ? order.get('minor')! : 0
  const all = pieces.flatMap(p => p.tile.names.filter(n => order.get(n.kind)! >= least).map(n => ({ n, p }))).sort((a, b) => order.get(b.n.kind)! - order.get(a.n.kind)!)
  g.save(); g.setTransform(dpr, 0, 0, dpr, 0, 0); g.textAlign = 'center'; g.textBaseline = 'middle'; g.lineJoin = 'round'
  for (const { n, p } of all) {
    const k = p.long / p.tile.extent, at = n.line.map(([x, y]): [number, number] => [p.x + x * k, p.y + y * k]), size = order.get(n.kind)! >= order.get('secondary')! ? 12 : 11; let long = 0; const far = [0]; for (let i = 1; i < at.length; i++) far.push(long += Math.hypot(at[i]![0] - at[i - 1]![0], at[i]![1] - at[i - 1]![1]))
    if (long < 40) continue; g.font = `560 ${size}px 'Archivo Variable', system-ui, sans-serif`; const wide = g.measureText(n.text).width; if (long < wide + 12) continue
    const spot = (d: number): [number, number] => { let i = 1; while (i < far.length - 1 && far[i]! < d) i++; const f = (d - far[i - 1]!) / (far[i]! - far[i - 1]! || 1); return [at[i - 1]![0] + (at[i]![0] - at[i - 1]![0]) * f, at[i - 1]![1] + (at[i]![1] - at[i - 1]![1]) * f] }
    // The middle is tried first, and then a place to either side. The street has to be nearly straight under its name.
    for (const share of [.5, .3, .7]) {
      const d = Math.max(wide / 2 + 4, Math.min(long - wide / 2 - 4, long * share)), a = spot(d - wide / 2), b = spot(d + wide / 2), m = spot(d), chord = Math.hypot(b[0] - a[0], b[1] - a[1]); if (chord < wide * .97) continue
      const x = (a[0] + b[0]) / 2, y = (a[1] + b[1]) / 2; if (Math.hypot(m[0] - x, m[1] - y) > 3 || x < 4 || y < 4 || x > W - 4 || y > H - 4) continue
      if (had.get(n.text)?.some(q => Math.hypot(q[0] - x, q[1] - y) < 260)) continue
      // A slanted name is kept free with a few small boxes along it.
      const parts = Math.max(1, Math.round(wide / 16)), boxes = Array.from({ length: parts }, (_, i): Box => { const f = (i + .5) / parts, u = a[0] + (b[0] - a[0]) * f, v = a[1] + (b[1] - a[1]) * f; return [u - 10, v - 9, u + 10, v + 9] }); if (boxes.some(v => !free(v, used))) continue
      used.push(...boxes); had.set(n.text, [...had.get(n.text) ?? [], [x, y]]); let turn = Math.atan2(b[1] - a[1], b[0] - a[0]); if (turn > Math.PI / 2 || turn <= -Math.PI / 2) turn += Math.PI
      g.save(); g.translate(x, y); g.rotate(turn); g.strokeStyle = C.halo; g.lineWidth = 3; g.globalAlpha = .9; g.strokeText(n.text, 0, 0); g.globalAlpha = 1; g.fillStyle = C.name; g.fillText(n.text, 0, 0); g.restore(); break
    }
  }
  g.restore()
}
