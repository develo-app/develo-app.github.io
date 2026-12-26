// A map seen from above that can be moved and zoomed, for all rides, one ride, or a route. The page draws its tracks on it. Behind them is nothing, a dark
// map, or a street map. Those two come from OpenFreeMap for the area on screen, and only after the rider allowed it.
import { tileX, tileY } from '../calc/tiles.ts'
import type { Way } from '../calc/track.ts'
import './css/map.css'
import { h } from './dom.ts'
import { shapeTile } from './land.ts'
import { away } from './links.ts'
import { mapLook, setLook, setWide, wideAllowed } from './settings.ts'
import { state } from './state.ts'
import { COLORS, free, paintNames, paintStreets, sortTile, type Box, type Look, type Piece, type Sorted } from './streets.ts'

/** Places are shares of the width of the world. Paths are kept around a middle and in small units, so that numbers stay exact. */
export const X = (lng: number) => tileX(lng, 0), Y = (lat: number) => tileY(lat, 0)
/** The picture reaches this many pixels past the map on every side, so that no empty edge shows while it moves. */
const PAD = 110
const UNIT = 1e6, TILE = 512, WAIT = 140, LEAST = 300, MOST = 1.2e8
export interface Sight { x: number; y: number; /** Pixels for the width of the world. */ size: number }
export interface Line { /** Every point, and every fifth one for a view from far away. */ fine: Path2D; rough: Path2D; box: Box }
export function lineOf(way: Pick<Way, 'lat' | 'lng'>, mid: readonly [number, number]): Line {
  const fine = new Path2D(), rough = new Path2D(), box: Box = [Infinity, Infinity, -Infinity, -Infinity]; let gap = true, n = 0
  for (let i = 0; i < way.lat.length; i++) {
    if (Number.isNaN(way.lat[i]!)) { gap = true; continue }
    const u = X(way.lng[i]!), v = Y(way.lat[i]!), x = (u - mid[0]) * UNIT, y = (v - mid[1]) * UNIT; box[0] = Math.min(box[0], u); box[1] = Math.min(box[1], v); box[2] = Math.max(box[2], u); box[3] = Math.max(box[3], v)
    if (gap) { fine.moveTo(x, y); rough.moveTo(x, y); gap = false } else { fine.lineTo(x, y); if (++n % 5 === 0) rough.lineTo(x, y) }
  }
  return { fine, rough, box }
}
export const inUnit = (u: number, v: number, mid: readonly [number, number]): [number, number] => [(u - mid[0]) * UNIT, (v - mid[1]) * UNIT]
/** The first known place of a way, as the middle for its paths. */
export function startOf(way: Pick<Way, 'lat' | 'lng'>): [number, number] { const i = way.lat.findIndex(v => !Number.isNaN(v)); return [X(way.lng[i]!), Y(way.lat[i]!)] }

export interface FlatMap {
  /** The map with the credits below it. */ readonly el: HTMLElement; readonly frame: HTMLElement; readonly look: Look; readonly sight: Sight; readonly W: number; readonly H: number
  /** Where a place is on the picture, in pixels, and back. */ at(x: number, y: number): [number, number]; from(px: number, py: number): [number, number]
  fit(box: Box): Sight; go(s: Sight): void
  /** Everything again. */ draw(): void
  /** Only what lies on top, which is enough while something moves over the map. */ show(): void
  /** Moves the map when a place nears its edge. */ follow(x: number, y: number): void
  line(g: CanvasRenderingContext2D, l: Pick<Line, 'fine' | 'rough'>, color: string, wide: number): void
  /** The picture below what moves. */ readonly sheet: CanvasRenderingContext2D
}
export interface FlatMapOptions {
  mid: readonly [number, number]; label: string; box: Box
  /** Tracks that stay where they are. */ tracks(g: CanvasRenderingContext2D, look: Look): void
  /** What moves, drawn last. */ over?(g: CanvasRenderingContext2D, look: Look): void
  /** Marks with links. Each asks for its room and is left out when there is none. */ tags?(room: (b: Box) => boolean): HTMLElement[]
  tap?(px: number, py: number): void
  /** The rider moved the map. */ touched?(): void
  /** Set while the page draws on the sheet itself. */ busy?(): boolean
  looked?(): void
  /** One finger scrolls the page past the map and does not move the map up and down. */ calm?: boolean
}
const sorted = new Map<string, Sorted>(), idOf = (z: number, x: number, y: number) => `${z}/${x}/${y}`
const TOWNS: Record<string, [rank: number, from: number]> = { city: [0, 0], town: [1, 0], village: [2, 0], suburb: [3, 9], hamlet: [4, 11.5], neighbourhood: [5, 12.5], quarter: [5, 12] }

export function flatMap(W: number, H: number, o: FlatMapOptions): FlatMap {
  const dpr = Math.min(2, devicePixelRatio || 1), canvas = h('canvas', { width: Math.round(W * dpr), height: Math.round(H * dpr), class: 'flat-map', tabindex: 0, role: 'img', 'aria-label': `${o.label}. The arrow keys move it, plus and minus zoom.` }), ink = canvas.getContext('2d')!, below = document.createElement('canvas'); below.width = Math.round((W + 2 * PAD) * dpr); below.height = Math.round((H + 2 * PAD) * dpr)
  const sheet = below.getContext('2d')!, tags = h('div', { class: 'map-names' }), credits = h('p', { class: 'note land-credits', hidden: true }), frame = h('div', { class: `map-frame${o.calm ? ' calm' : ''}`, style: `height:${H}px` }, canvas, tags), el = h('div', { class: 'map-whole' }, frame, credits)
  const { mid } = o; let look = mapLook(state.source.own), sight: Sight, sheetOf: Sight, tagsOf: Sight | null = null, taken: Box[] = [], timer = 0, asked = 0
  const paper = () => look === 'rides' ? COLORS.dark.paper : COLORS[look].paper, zoomOf = (s: Sight) => Math.log2(s.size / TILE)
  const at = (x: number, y: number, s = sight): [number, number] => [(x - s.x) * s.size + W / 2, (y - s.y) * s.size + H / 2], from = (px: number, py: number): [number, number] => [(px - W / 2) / sight.size + sight.x, (py - H / 2) / sight.size + sight.y]
  function fit(b: Box): Sight { return { x: (b[0] + b[2]) / 2, y: (b[1] + b[3]) / 2, size: Math.min(MOST, Math.min(W / Math.max(1e-7, b[2] - b[0]), H / Math.max(1e-7, b[3] - b[1])) * .88) } }
  function line(g: CanvasRenderingContext2D, l: Pick<Line, 'fine' | 'rough'>, color: string, wide: number) {
    const k = sight.size / UNIT * dpr, pad = g === sheet ? PAD : 0; g.save(); g.setTransform(k, 0, 0, k, ((mid[0] - sight.x) * sight.size + W / 2 + pad) * dpr, ((mid[1] - sight.y) * sight.size + H / 2 + pad) * dpr)
    g.lineJoin = g.lineCap = 'round'; g.strokeStyle = color; g.lineWidth = wide * dpr / k; g.stroke(sight.size < 1.2e6 ? l.rough : l.fine); g.restore()
  }

  // ---- tiles ----
  function needed() {
    const z = Math.max(0, Math.min(14, Math.round(zoomOf(sight)))), n = 2 ** z, [a, b] = from(-PAD, -PAD), [c, e] = from(W + PAD, H + PAD), out: { z: number; x: number; y: number }[] = []
    for (let y = Math.max(0, Math.floor(b * n)); y <= Math.min(n - 1, Math.floor(e * n)); y++) for (let x = Math.max(0, Math.floor(a * n)); x <= Math.min(n - 1, Math.floor(c * n)); x++) out.push({ z, x, y })
    return out
  }
  function pieces(): Piece[] {
    return needed().flatMap(t => { for (let up = 0; up <= Math.min(6, t.z); up++) {
      const had = sorted.get(idOf(t.z - up, t.x >> up, t.y >> up)); if (!had) continue
      const n = 2 ** t.z, long = sight.size / n, cut = at(t.x / n, t.y / n), k = 2 ** (t.z - up), whole = at(had.x / k, had.y / k); return [{ tile: had, x: whole[0], y: whole[1], long: sight.size / k, cut: [cut[0], cut[1], long] }]
    } return [] })
  }
  async function fetchTiles() {
    const mine = ++asked, want = needed().filter(t => !sorted.has(idOf(t.z, t.x, t.y))); if (!want.length) return
    let soon = 0; const again = () => { if (mine === asked && el.isConnected && !o.busy?.()) draw() }
    // Tiles are shown as they come in, a few at a time.
    await Promise.all(want.map(async t => { try { sorted.set(idOf(t.z, t.x, t.y), sortTile(await shapeTile(t))); while (sorted.size > 140) sorted.delete(sorted.keys().next().value!); if (!soon) soon = window.setTimeout(() => { soon = 0; again() }, 180) } catch { /* This part of the map stays empty until the next look at it. */ } }))
    clearTimeout(soon); again()
  }

  // ---- drawing ----
  function names(parts: Piece[]) {
    // Names stay clear of the buttons on the map.
    taken = [[W - 64, 0, W, 170], ...(state.source.own ? [[0, 0, Math.min(330, W), 66] as Box] : [])]; tagsOf = { ...sight }; tags.style.transform = ''
    const room = (b: Box) => { if (b[0] < 2 || b[2] > W - 2 || b[1] < 2 || b[3] > H - 2 || !free(b, taken)) return false; taken.push(b); return true }, out = o.tags?.(room) ?? []
    if (look !== 'rides') {
      const zoom = zoomOf(sight), said = new Set<string>(), found = parts.flatMap(p => p.tile.places.flatMap(v => { const t = TOWNS[v.kind]; return t && zoom >= t[1] ? [{ ...v, order: t[0] * 100 + v.rank, x: p.x + v.at[0] / p.tile.extent * p.long, y: p.y + v.at[1] / p.tile.extent * p.long }] : [] })).sort((a, b) => a.order - b.order)
      for (const f of found) { if (said.has(f.text) || said.size > 26) continue; const wide = (f.kind === 'city' ? 9 : 7.6) * f.text.length + 14; if (room([f.x - wide / 2, f.y - 10, f.x + wide / 2, f.y + 10])) { said.add(f.text); out.push(h('span', { class: `map-town ${f.kind}`, style: `left:${f.x.toFixed(0)}px;top:${f.y.toFixed(0)}px` }, f.text)) } }
    }
    tags.replaceChildren(...out)
  }
  const padded = (parts: Piece[]): Piece[] => parts.map(p => ({ ...p, x: p.x + PAD, y: p.y + PAD, cut: [p.cut[0] + PAD, p.cut[1] + PAD, p.cut[2]] }))
  function draw() {
    clearTimeout(timer); timer = 0; sheetOf = { ...sight }; sheet.setTransform(1, 0, 0, 1, 0, 0); sheet.globalAlpha = 1; sheet.fillStyle = paper(); sheet.fillRect(0, 0, below.width, below.height)
    const parts = look === 'rides' ? [] : pieces(), zoom = zoomOf(sight); if (look !== 'rides') paintStreets(sheet, padded(parts), zoom, look, dpr)
    o.tracks(sheet, look); names(parts); if (look !== 'rides') { paintNames(sheet, padded(parts), zoom, look, dpr, W + 2 * PAD, H + 2 * PAD, taken.map((b): Box => [b[0] + PAD, b[1] + PAD, b[2] + PAD, b[3] + PAD])); void fetchTiles() }
    show()
  }
  /** While the map moves, the last picture is moved with it. */
  function show() {
    const k = sight.size / sheetOf.size, [x, y] = at(sheetOf.x, sheetOf.y); ink.setTransform(1, 0, 0, 1, 0, 0); ink.fillStyle = paper(); ink.fillRect(0, 0, canvas.width, canvas.height)
    ink.drawImage(below, (x - (W / 2 + PAD) * k) * dpr, (y - (H / 2 + PAD) * k) * dpr, below.width * k, below.height * k); o.over?.(ink, look)
  }
  function go(next: Sight) {
    sight = { x: next.x, y: next.y, size: Math.max(LEAST, Math.min(MOST, next.size)) }
    if (tagsOf && tagsOf.size === sight.size) { const [x, y] = at(tagsOf.x, tagsOf.y); tags.style.transform = `translate(${(x - W / 2).toFixed(1)}px, ${(y - H / 2).toFixed(1)}px)` } else names(look === 'rides' ? [] : pieces())
    show(); if (!timer) timer = window.setTimeout(() => { timer = 0; if (el.isConnected && !o.busy?.()) draw() }, WAIT)
  }
  const move = (next: Sight) => { o.touched?.(); go(next) }
  const zoom = (by: number, px = W / 2, py = H / 2) => { const size = Math.max(LEAST, Math.min(MOST, sight.size * by)), [x, y] = from(px, py); move({ size, x: x - (px - W / 2) / size, y: y - (py - H / 2) / size }) }
  function follow(x: number, y: number) {
    const [a, b] = at(x, y), ex = Math.min(90, W * .2), ey = Math.min(70, H * .22), dx = a < ex ? a - ex : a > W - ex ? a - W + ex : 0, dy = b < ey ? b - ey : b > H - ey ? b - H + ey : 0
    if (dx || dy) go({ ...sight, x: sight.x + dx / sight.size, y: sight.y + dy / sight.size })
  }

  // ---- hands ----
  const fingers = new Map<number, [number, number]>(); let moved = 0, spread = 0
  const spot = (e: MouseEvent): [number, number] => { const b = canvas.getBoundingClientRect(); return [(e.clientX - b.left) * W / b.width, (e.clientY - b.top) * H / b.height] }
  canvas.addEventListener('pointerdown', e => { canvas.setPointerCapture(e.pointerId); fingers.set(e.pointerId, spot(e)); if (fingers.size === 1) moved = 0; spread = 0 })
  canvas.addEventListener('pointermove', e => {
    const was = fingers.get(e.pointerId); if (!was) return; const now = spot(e); fingers.set(e.pointerId, now)
    if (fingers.size === 1) { moved += Math.hypot(now[0] - was[0], now[1] - was[1]); if (moved > 5) move({ ...sight, x: sight.x - (now[0] - was[0]) / sight.size, y: sight.y - (now[1] - was[1]) / sight.size }); return }
    const [a, b] = [...fingers.values()] as [[number, number], [number, number]], gap = Math.hypot(a[0] - b[0], a[1] - b[1]); if (spread) zoom(gap / spread, (a[0] + b[0]) / 2, (a[1] + b[1]) / 2); spread = gap; moved = 99
  })
  const lift = (e: PointerEvent) => { const had = fingers.delete(e.pointerId); spread = 0; if (had && e.type === 'pointerup' && moved <= 5 && !fingers.size) o.tap?.(...spot(e)) }
  canvas.addEventListener('pointerup', lift); canvas.addEventListener('pointercancel', lift)
  // The page keeps scrolling with the wheel. With the key for zooming held, the map changes size.
  canvas.addEventListener('wheel', e => { if (!e.ctrlKey && !e.metaKey) return; e.preventDefault(); zoom(Math.exp(-e.deltaY / 240), ...spot(e)) }, { passive: false })
  canvas.addEventListener('dblclick', e => zoom(2, ...spot(e)))
  canvas.addEventListener('keydown', e => { const by = 60 / sight.size, keys: Record<string, () => void> = { ArrowLeft: () => move({ ...sight, x: sight.x - by }), ArrowRight: () => move({ ...sight, x: sight.x + by }), ArrowUp: () => move({ ...sight, y: sight.y - by }), ArrowDown: () => move({ ...sight, y: sight.y + by }), '+': () => zoom(1.5), '=': () => zoom(1.5), '-': () => zoom(1 / 1.5) }, f = keys[e.key]; if (f) { e.preventDefault(); f() } })
  const tool = (name: string, text: string, click: () => void) => h('button', { type: 'button', 'aria-label': name, title: name, click }, text)
  frame.append(h('div', { class: 'map-tools' }, tool('Closer', '+', () => zoom(1.7)), tool('Farther', '−', () => zoom(1 / 1.7)), tool('Show all', '⤢', () => { move(fit(o.box)); draw() })))

  // ---- what lies behind the tracks ----
  const choice = h('div', { class: 'map-look', role: 'group', 'aria-label': 'Map' }), question = h('div', { class: 'map-ask', role: 'group', 'aria-label': 'Towns and roads', hidden: true })
  function dress() {
    frame.dataset.look = look; credits.hidden = look === 'rides'; if (look !== 'rides' && !credits.firstChild) credits.append('Map: ', away('https://www.openstreetmap.org/copyright', '© OpenStreetMap contributors'), ', ', away('https://www.openmaptiles.org/', '© OpenMapTiles'), ', ', away('https://openfreemap.org', 'OpenFreeMap'), '.')
    choice.replaceChildren(...([['rides', 'Rides only'], ['dark', 'Dark map'], ['street', 'Street map']] as [Look, string][]).map(([k, name]) => h('button', { type: 'button', 'aria-pressed': String(k === look), click: () => take(k) }, name)))
  }
  function take(next: Look) {
    if (next !== 'rides' && !wideAllowed()) {
      question.replaceChildren(h('b', {}, 'Show towns and roads?'), h('p', {}, 'Develo then loads maps from OpenFreeMap. It can see your IP address and the areas you look at, which may include where you live. It does not get your rides, times, or name.'),
        h('div', {}, h('button', { type: 'button', class: 'button small', id: 'wide-yes', click: () => { setWide(true); question.hidden = true; take(next) } }, 'Show the map'), h('button', { type: 'button', class: 'button small quiet', click: () => { question.hidden = true; choice.querySelector('button')?.focus() } }, 'Not now')))
      question.hidden = false; question.querySelector('button')!.focus({ preventScroll: true }); return
    }
    question.hidden = true; look = next; setLook(next); dress(); choice.querySelector<HTMLElement>('[aria-pressed=true]')?.focus({ preventScroll: true }); o.looked?.(); if (!o.busy?.()) draw()
  }
  // The made-up riders live in a place that does not exist.
  dress(); if (state.source.own) frame.append(choice, question)
  sight = fit(o.box); sheetOf = { ...sight }; requestAnimationFrame(() => { if (el.isConnected) draw() })
  return { el, frame, get look() { return look }, get sight() { return sight }, W, H, at: (x, y) => at(x, y), from, fit, go, draw, show, follow, line, sheet }
}
