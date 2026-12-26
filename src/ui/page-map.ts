// Every road the rider has been on, in one picture. Roads ridden more often are brighter. Nothing leaves the browser unless the rider asks for
// the names of towns and roads, which come from OpenFreeMap for the area on screen.
import { trackOf, wayOfRide } from '../calc/routes.ts'
import type { RideSummary } from '../calc/evaluate.ts'
import type { Way } from '../calc/track.ts'
import { latAt, lngAt, tileX, tileY, type Area } from '../calc/tiles.ts'
import type { Shapes } from '../calc/land.ts'
import { day, month } from '../words.ts'
import './css/map.css'
import { mapCredits } from './climb-land.ts'
import { climbLink } from './climb-links.ts'
import { h } from './dom.ts'
import { clock, distance, height, hours, measure, watts } from './format.ts'
import { language, paintMap, shapeTile } from './land.ts'
import { setWide, wideAllowed } from './settings.ts'
import { knownRoutes, routeCards } from './routes.ts'
import { figures, go, hero, note, pills, plural, type Page } from './shared.ts'
import { fastest, loaded, state, type Road } from './state.ts'

/** Map units are those of tiles at zoom 0: the world is one wide. Paths are kept around a middle, so that small numbers stay exact. */
const X = (lng: number) => tileX(lng, 0), Y = (lat: number) => tileY(lat, 0), UNIT = 1e6, TILE = 512
interface Drawn { ride: RideSummary; way: Way; fine: Path2D; rough: Path2D; box: [number, number, number, number] }
interface View { x: number; y: number; /** Pixels for the width of the world. */ size: number }

function drawn(rides: RideSummary[], mid: [number, number]): Drawn[] {
  return rides.flatMap(ride => {
    const way = wayOfRide(ride); if (!way) return []
    const fine = new Path2D(), rough = new Path2D(), box: Drawn['box'] = [Infinity, Infinity, -Infinity, -Infinity]; let gap = true, n = 0
    for (let i = 0; i < way.lat.length; i++) {
      if (Number.isNaN(way.lat[i]!)) { gap = true; continue }
      const u = X(way.lng[i]!), v = Y(way.lat[i]!), x = (u - mid[0]) * UNIT, y = (v - mid[1]) * UNIT; box[0] = Math.min(box[0], u); box[1] = Math.min(box[1], v); box[2] = Math.max(box[2], u); box[3] = Math.max(box[3], v)
      if (gap) { fine.moveTo(x, y); rough.moveTo(x, y); gap = false } else { fine.lineTo(x, y); if (++n % 5 === 0) rough.lineTo(x, y) }
    }
    return [{ ride, way, fine, rough, box }]
  })
}
/** All roads in one drawing for each step of how often they were ridden. A road that many rides share is drawn a few times and not hundreds of times. */
const STEPS: [least: number, color: string, wide: number][] = [[1, '#8a5a3c', 1.3], [2, '#b8743a', 1.5], [4, '#e0923a', 1.8], [8, '#ffb52e', 2.1], [16, '#ffd566', 2.5], [32, '#fff0b8', 2.9], [64, '#ffffff', 3.3]]
function heat(all: Drawn[], mid: [number, number]): { fine: Path2D; rough: Path2D }[] {
  const size = 0.001, key = (a: number, b: number) => Math.floor((a + 90) / size) * 1e6 + Math.floor((b + 180) / size), count = new Map<number, number>(), had = new Map<string, number>()
  for (const { way } of all) { const mine = new Set<number>(); for (let i = 0; i < way.lat.length; i++) if (!Number.isNaN(way.lat[i]!)) mine.add(key(way.lat[i]!, way.lng[i]!)); for (const k of mine) count.set(k, (count.get(k) ?? 0) + 1) }
  const out = STEPS.map(() => ({ fine: new Path2D(), rough: new Path2D() })), step = (n: number) => { let i = STEPS.length - 1; while (i && STEPS[i]![0] > n) i--; return i }
  for (const { way } of all) for (let i = 1; i < way.lat.length; i++) {
    const a = way.lat[i - 1]!, b = way.lng[i - 1]!, c = way.lat[i]!, d = way.lng[i]!; if (Number.isNaN(a) || Number.isNaN(c)) continue
    const k = key(c, d), at = step(count.get(k)!), id = `${key(a, b)},${k}`, times = had.get(id) ?? 0; if (times > 11) continue; had.set(id, times + 1)
    for (const p of times ? [out[at]!.fine] : [out[at]!.fine, out[at]!.rough]) { p.moveTo((X(b) - mid[0]) * UNIT, (Y(a) - mid[1]) * UNIT); p.lineTo((X(d) - mid[0]) * UNIT, (Y(c) - mid[1]) * UNIT) }
  }
  return out
}
/** Rides that start near each other, the largest group first. A holiday far away gets a view of its own. */
function regions(all: Drawn[]): Drawn[][] {
  // An hour's drive or more, in shares of the width of the world.
  const far = 0.0022, out: { x: number; y: number; rides: Drawn[] }[] = []
  for (const d of all) { const x = (d.box[0] + d.box[2]) / 2, y = (d.box[1] + d.box[3]) / 2, had = out.find(g => Math.hypot(g.x - x, g.y - y) < far); if (had) had.rides.push(d); else out.push({ x, y, rides: [d] }) }
  return out.sort((a, b) => b.rides.length - a.rides.length).map(g => g.rides)
}

let year = 0, spot = 0, whose = ''
export function mapPage(width: number, render: () => void): Page {
  if (whose !== state.source.id) { whose = state.source.id; year = 0; spot = 0 }
  const { rides, roads } = loaded(), outside = [...rides].reverse().filter(r => !r.indoor && trackOf(r)), back = h('a', { class: 'back', href: go('rides') }, 'Rides and races')
  if (!outside.length) return { hero: hero('ink', back, h('h1', {}, 'Your map'), h('p', { class: 'lead' }, 'Outdoor rides with GPS positions appear here. There are none yet.')), body: [] }
  const { fresh } = knownRoutes(), sum = (x: number[]) => x.reduce((a, b) => a + b, 0), far = (m: number) => `${Math.round(m / measure().per).toLocaleString('en-US')}`
  const years = [...new Set(outside.map(r => r.date.slice(0, 4)))].reverse(), shown = year ? outside.filter(r => r.date.startsWith(String(year))) : outside
  const first = wayOfRide(outside[0]!)!, start = first.lat.findIndex(v => !Number.isNaN(v)), mid: [number, number] = [X(first.lng[start]!), Y(first.lat[start]!)], all = drawn(shown, mid), places = regions(all), warm = heat(all, mid); if (spot >= places.length) spot = 0
  const total = sum(all.map(d => d.way.far.at(-1) || 0)), unique = sum(shown.map(r => fresh.get(r.id) ?? 0))

  const H = Math.round(Math.min(640, Math.max(380, width * .56))), dpr = Math.min(2, devicePixelRatio || 1), W = width, canvas = h('canvas', { width: W * dpr, height: H * dpr, class: 'ride-map', tabindex: 0, role: 'img', 'aria-label': `Map of ${plural(all.length, 'outdoor ride')}. Arrow keys move it, and plus and minus change the size.` })
  const ink = canvas.getContext('2d')!, sheet = document.createElement('canvas'); sheet.width = canvas.width; sheet.height = canvas.height
  const paper = sheet.getContext('2d')!, tags = h('div', { class: 'map-names' }), info = h('div', { class: 'map-info', role: 'status' }), when = h('div', { class: 'map-when', hidden: true })
  const frame = h('div', { class: 'map-frame', style: `height:${H}px` }, canvas, tags, when)
  let view: View, sheetOf: View, picked: Drawn | null = null, playing = 0, timer = 0

  const fit = (group: Drawn[]): View => {
    // The middle part of the rides decides, so that one very long ride does not make the others tiny.
    const edge = (i: 0 | 1 | 2 | 3, share: number) => { const v = group.map(d => d.box[i]).sort((a, b) => a - b); return v[Math.min(v.length - 1, Math.max(0, Math.round(share * (v.length - 1))))]! }
    const x0 = edge(0, .06), y0 = edge(1, .06), x1 = edge(2, .94), y1 = edge(3, .94); return { x: (x0 + x1) / 2, y: (y0 + y1) / 2, size: Math.min(W / Math.max(1e-7, x1 - x0), H / Math.max(1e-7, y1 - y0)) * .9 }
  }
  const at = (v: View, x: number, y: number): [number, number] => [(x - v.x) * v.size + W / 2, (y - v.y) * v.size + H / 2], from = (v: View, px: number, py: number): [number, number] => [(px - W / 2) / v.size + v.x, (py - H / 2) / v.size + v.y]
  const seen = (d: Drawn, v: View) => { const [a, b] = from(v, -4, -4), [c, e] = from(v, W + 4, H + 4); return d.box[0] < c && d.box[2] > a && d.box[1] < e && d.box[3] > b }

  const COLOR = '#ffb52e', WAIT = 140
  function stroke(g: CanvasRenderingContext2D, v: View, d: Pick<Drawn, 'fine' | 'rough'>, color: string, wide: number) {
    const k = v.size / UNIT * dpr; g.save(); g.setTransform(k, 0, 0, k, ((mid[0] - v.x) * v.size + W / 2) * dpr, ((mid[1] - v.y) * v.size + H / 2) * dpr)
    g.lineJoin = g.lineCap = 'round'; g.strokeStyle = color; g.lineWidth = wide * dpr / k; g.stroke(v.size < 1.2e6 ? d.rough : d.fine); g.restore()
  }
  const light = () => all.length > 400 ? .14 : all.length > 80 ? .22 : .5
  const lay = (d: Drawn) => { paper.globalCompositeOperation = 'lighter'; paper.globalAlpha = light(); stroke(paper, view, d, COLOR, 1.7); paper.globalAlpha = 1; paper.globalCompositeOperation = 'source-over' }
  function ground() { paper.setTransform(1, 0, 0, 1, 0, 0); paper.fillStyle = '#10122a'; paper.fillRect(0, 0, sheet.width, sheet.height); tiles() }
  /** Everything again for the view at rest. While the map moves, the last picture is moved with it. */
  function full() { clearTimeout(timer); sheetOf = { ...view }; ground(); if (!playing) warm.forEach((d, i) => stroke(paper, view, d, STEPS[i]![1], STEPS[i]![2])); show(); names(); if (wideAllowed() && state.source.own) void fetchTiles() }
  function show() {
    const k = view.size / sheetOf.size, [x, y] = at(view, sheetOf.x, sheetOf.y); ink.setTransform(1, 0, 0, 1, 0, 0); ink.fillStyle = '#10122a'; ink.fillRect(0, 0, canvas.width, canvas.height)
    ink.drawImage(sheet, (x - W / 2 * k) * dpr, (y - H / 2 * k) * dpr, sheet.width * k, sheet.height * k); if (picked) { stroke(ink, view, picked, '#10122a', 7); stroke(ink, view, picked, '#7db4ff', 3.4) }
  }
  const change = (next: View) => { stop(); view = { ...next, size: Math.max(300, Math.min(6e7, next.size)) }; show(); names(); clearTimeout(timer); timer = window.setTimeout(full, WAIT) }
  const zoom = (by: number, px = W / 2, py = H / 2) => { const size = Math.max(300, Math.min(6e7, view.size * by)), [x, y] = from(view, px, py); change({ size, x: x - (px - W / 2) / size, y: y - (py - H / 2) / size }) }

  // ---- towns and roads ----
  const pictures = new Map<string, { shapes: Shapes; canvas: HTMLCanvasElement } | null>(); let asked = 0
  const needed = () => { const z = Math.max(0, Math.min(14, Math.round(Math.log2(view.size / TILE)))), n = 2 ** z, [a, b] = from(view, 0, 0), [c, e] = from(view, W, H), out: { z: number; x: number; y: number }[] = []; for (let y = Math.max(0, Math.floor(b * n)); y <= Math.min(n - 1, Math.floor(e * n)); y++) for (let x = Math.max(0, Math.floor(a * n)); x <= Math.min(n - 1, Math.floor(c * n)); x++) out.push({ z, x, y }); return out }
  const id = (t: { z: number; x: number; y: number }) => `${t.z}/${t.x}/${t.y}`
  function tiles() {
    paper.globalAlpha = .34
    for (const t of needed()) { const p = pictures.get(id(t)); if (!p) continue; const n = 2 ** t.z, [x0, y0] = at(view, t.x / n, t.y / n), [x1, y1] = at(view, (t.x + 1) / n, (t.y + 1) / n); paper.drawImage(p.canvas, x0 * dpr, y0 * dpr, (x1 - x0) * dpr, (y1 - y0) * dpr) }
    paper.globalAlpha = 1
  }
  async function fetchTiles() {
    const mine = ++asked, want = needed().filter(t => !pictures.has(id(t))); if (!want.length) return
    const got = await Promise.all(want.map(async t => { try { const shapes = await shapeTile(t), area: Area = { north: latAt(t.y, t.z), south: latAt(t.y + 1, t.z), west: lngAt(t.x, t.z), east: lngAt(t.x + 1, t.z) }; pictures.set(id(t), { shapes, canvas: paintMap({ grid: { area }, tiles: [shapes] }, TILE, true) }); return true } catch { return false } }))
    if (mine === asked && canvas.isConnected && got.some(Boolean) && !playing) full()
  }
  const TOWNS: Record<string, number> = { city: 0, town: 1, village: 2, suburb: 3 }
  function names() {
    const out: HTMLElement[] = [], used: [number, number, number, number][] = [], room = (x: number, y: number, w: number, tall: number) => { const b: [number, number, number, number] = [x - w / 2, y - tall, x + w / 2, y + 4]; if (b[0] < 2 || b[2] > W - 2 || b[1] < 2 || b[3] > H - 2 || used.some(u => u[0] < b[2] && u[2] > b[0] && u[1] < b[3] && u[3] > b[1])) return false; used.push(b); return true }
    for (const [i, { road, x: u, y: v }] of tops.entries()) { const [x, y] = at(view, u, v); if (i > 5 && view.size * 6e-7 * road.climb.gain < 60 || x < 0 || y < 0 || x > W || y > H) continue; const text = road.named || road.part ? road.name : `${height(road.climb.gain)} climb`, wide = 20 + 7 * text.length; if (room(x, y - 6, wide, 20)) out.push(h('a', { class: 'map-climb', href: climbLink(road), style: `left:${x.toFixed(0)}px;top:${y.toFixed(0)}px`, title: `${height(road.climb.gain)}, best ${clock(fastest(road).climb.secs)}` }, text)) }
    if (wideAllowed() && state.source.own) {
      const said = new Set<string>(), found = needed().flatMap(t => { const p = pictures.get(id(t))?.shapes, layer = p?.layers.place; return layer ? layer.features.flatMap(f => { const c = String(f.tags.class ?? ''), q = f.rings[0]?.[0], text = String(f.tags[`name:${language()}`] ?? f.tags.name ?? ''); return c in TOWNS && q && text ? [{ text, rank: TOWNS[c]! * 100 + Number(f.tags.rank ?? 50), x: (t.x + q[0]! / layer.extent) / 2 ** t.z, y: (t.y + q[1]! / layer.extent) / 2 ** t.z, city: c === 'city' }] : [] }) : [] }).sort((a, b) => a.rank - b.rank)
      for (const f of found) { if (said.has(f.text) || said.size > 26) continue; const [x, y] = at(view, f.x, f.y); if (room(x, y + 8, 8 * f.text.length + 14, 18)) { said.add(f.text); out.push(h('span', { class: `map-town${f.city ? ' city' : ''}`, style: `left:${x.toFixed(0)}px;top:${y.toFixed(0)}px` }, f.text)) } }
    }
    tags.replaceChildren(...out)
  }
  const tops = roads.filter(r => !r.indoor && r.climb.detail?.road.length).map((road: Road) => { const p = road.climb.detail!.road.at(-1)!; return { road, x: X(p[1]), y: Y(p[0]) } }).sort((a, b) => b.road.climb.gain - a.road.climb.gain)

  // ---- what is under the pointer ----
  function near(px: number, py: number): Drawn[] {
    const [x, y] = from(view, px, py), reach = 12 / view.size, lat = latAt(y, 0), lng = lngAt(x, 0), up = Math.abs(latAt(y + reach, 0) - lat), side = reach * 360
    return all.filter(d => { if (x < d.box[0] - reach || x > d.box[2] + reach || y < d.box[1] - reach || y > d.box[3] + reach) return false
      const { lat: A, lng: B } = d.way; for (let i = 1; i < A.length; i++) { const a0 = A[i - 1]! - lat, a1 = A[i]! - lat; if (Math.min(a0, a1) > up || Math.max(a0, a1) < -up) continue; const p = [(B[i - 1]! - lng) / side, a0 / up, (B[i]! - lng) / side, a1 / up] as const, ex = p[2] - p[0], ey = p[3] - p[1], f = Math.max(0, Math.min(1, -(p[0] * ex + p[1] * ey) / (ex * ex + ey * ey || 1))); if (Math.hypot(p[0] + ex * f, p[1] + ey * f) <= 1) return true } return false }).reverse()
  }
  const rideLine = (d: Drawn) => { const r = d.ride, f = r.facts ?? r.basics; return `${distance(d.way.far.at(-1) || 0)}, ${hours((f?.secs ?? r.minutes * 60) / 60)}${r.facts ? `, ${watts(r.facts.watts)}` : ''}` }
  const hint = () => info.replaceChildren(h('p', { class: 'note' }, 'Select a road to see the rides that went over it. Brighter and wider roads are the ones you ride most.'))
  function choose(found: Drawn[], i = 0) {
    picked = found[i] ?? null; when.hidden = true; show(); if (!picked) return hint()
    const step = (to: number, name: string, text: string) => h('button', { type: 'button', class: 'button small quiet', 'aria-label': name, disabled: !found[to], click: () => { choose(found, to); info.querySelectorAll<HTMLButtonElement>('button')[to > i ? 1 : 0]?.focus() } }, text)
    info.replaceChildren(h('div', { class: 'map-pick' }, h('div', {}, h('b', {}, found.length > 1 ? `${found.length} rides went over this road` : 'One ride went over this road'), h('p', {}, h('a', { href: go(`ride/${picked.ride.id}`) }, picked.ride.name), `, ${day(picked.ride.date, true)}. ${rideLine(picked)}`)), found.length > 1 ? h('div', { class: 'map-step' }, step(i - 1, 'Newer ride', '←'), h('span', {}, `${i + 1} of ${found.length}`), step(i + 1, 'Older ride', '→')) : null))
  }

  // ---- the map growing, ride by ride ----
  const play = h('button', { type: 'button', class: 'button small', click: () => playing ? (stop(), full()) : run() }, 'Watch it grow')
  function stop() { if (!playing) return; cancelAnimationFrame(playing); playing = 0; when.hidden = true; play.textContent = 'Watch it grow' }
  function run() {
    picked = null; hint(); clearTimeout(timer); playing = 1; full(); play.textContent = 'Stop'; when.hidden = false
    const list = all.filter(d => seen(d, view)), secs = Math.min(16, Math.max(5, list.length / 14)); let done = 0, begin = 0, roadsSoFar = 0
    const tick = (now: number) => {
      if (!canvas.isConnected) { playing = 0; return }
      begin ||= now; const until = Math.min(list.length, Math.ceil((now - begin) / 1000 / secs * list.length)); for (; done < until; done++) { lay(list[done]!); roadsSoFar += fresh.get(list[done]!.ride.id) ?? 0 }
      show(); const last = list[done - 1]; if (last) { stroke(ink, view, last, '#ffffff', 2.6); when.replaceChildren(h('b', {}, month(last.ride.date)), h('span', {}, `${plural(done, 'ride')}, ${far(roadsSoFar)} ${measure().farLong} of roads`)) }
      if (done < list.length) playing = requestAnimationFrame(tick); else { playing = 0; full(); play.textContent = 'Watch it again' }
    }
    playing = requestAnimationFrame(tick)
  }

  // ---- hands ----
  const fingers = new Map<number, [number, number]>(); let moved = 0, spread = 0
  const spotOf = (e: PointerEvent | WheelEvent): [number, number] => { const b = canvas.getBoundingClientRect(); return [e.clientX - b.left, e.clientY - b.top] }
  canvas.addEventListener('pointerdown', e => { canvas.setPointerCapture(e.pointerId); fingers.set(e.pointerId, spotOf(e)); if (fingers.size === 1) moved = 0; spread = 0 })
  canvas.addEventListener('pointermove', e => {
    const was = fingers.get(e.pointerId); if (!was) { return } const now = spotOf(e); fingers.set(e.pointerId, now)
    if (fingers.size === 1) { moved += Math.hypot(now[0] - was[0], now[1] - was[1]); if (moved > 5) change({ ...view, x: view.x - (now[0] - was[0]) / view.size, y: view.y - (now[1] - was[1]) / view.size }); return }
    const [a, b] = [...fingers.values()] as [[number, number], [number, number]], gap = Math.hypot(a[0] - b[0], a[1] - b[1]); if (spread) zoom(gap / spread, (a[0] + b[0]) / 2, (a[1] + b[1]) / 2); spread = gap; moved = 99
  })
  const lift = (e: PointerEvent) => { const had = fingers.delete(e.pointerId); spread = 0; if (had && e.type === 'pointerup' && moved <= 5 && !fingers.size) { stop(); full(); choose(near(...spotOf(e))) } }
  canvas.addEventListener('pointerup', lift); canvas.addEventListener('pointercancel', lift)
  // The page keeps scrolling with the wheel. With the key for zooming held, the map changes size.
  canvas.addEventListener('wheel', e => { if (!e.ctrlKey && !e.metaKey) return; e.preventDefault(); zoom(Math.exp(-e.deltaY / 240), ...spotOf(e)) }, { passive: false })
  canvas.addEventListener('dblclick', e => zoom(2, ...spotOf(e as unknown as PointerEvent)))
  canvas.addEventListener('keydown', e => { const by = 60 / view.size, go: Record<string, () => void> = { ArrowLeft: () => change({ ...view, x: view.x - by }), ArrowRight: () => change({ ...view, x: view.x + by }), ArrowUp: () => change({ ...view, y: view.y - by }), ArrowDown: () => change({ ...view, y: view.y + by }), '+': () => zoom(1.5), '=': () => zoom(1.5), '-': () => zoom(1 / 1.5) }; const f = go[e.key]; if (f) { e.preventDefault(); f() } })
  const tool = (name: string, text: string, click: () => void) => h('button', { type: 'button', 'aria-label': name, title: name, click }, text)
  frame.append(h('div', { class: 'map-tools' }, tool('Closer', '+', () => zoom(1.7)), tool('Farther', '−', () => zoom(1 / 1.7)), tool('Show all', '⤢', () => { change(fit(places[spot]!)); full() })))

  view = fit(places[spot]!); sheetOf = { ...view }; hint(); requestAnimationFrame(() => { if (canvas.isConnected) full() })
  const ask = state.source.own ? wideAllowed() ? h('button', { type: 'button', class: 'button small quiet', click: () => { setWide(false); render() } }, 'Hide towns and roads') : h('div', { class: 'land-ask', role: 'group', 'aria-label': 'Towns and roads' }, h('div', {}, h('p', {}, h('b', {}, 'Would you like to see towns and roads on this map?')), h('p', { class: 'note' }, 'Develo then loads maps from OpenFreeMap. It can see your IP address and the areas you look at, which may include where you live. It does not get your rides, times, or name.')), h('button', { type: 'button', class: 'button', id: 'wide-yes', click: () => { setWide(true); render() } }, 'Show towns and roads')) : null
  const elsewhere = places.length > 1 && pills<string>('Region', String(spot), places.slice(0, 7).map((g, i): [string, string] => [String(i), i ? `${plural(g.length, 'ride')}, ${month(g.at(-1)!.ride.date)}` : `Most rides, ${g.length.toLocaleString('en-US')}`]), k => { spot = Number(k); render() })
  return { title: 'Your map', hero: hero('ink', back, h('div', { class: 'rides-title' }, h('h1', {}, 'Your map'), figures([all.length.toLocaleString('en-US'), all.length === 1 ? 'outdoor ride' : 'outdoor rides'], [far(total), `${measure().farLong} ridden`], [far(unique), `${measure().farLong} of ${year ? 'new' : 'different'} roads`]))),
    body: [years.length > 1 && pills<string>('Year', String(year), [['0', 'All years'], ...years.map((y): [string, string] => [y, y])], k => { year = Number(k); spot = 0; render() }), elsewhere, frame, h('div', { class: 'map-bar' }, play, info), ask, wideAllowed() && state.source.own && h('p', { class: 'note land-credits' }, ...mapCredits()), routeCards(width),
      note(`A road counts once for ${year ? 'the year it was new' : 'the total'}, however often you ride it. Indoor rides and rides without GPS are left out.`)] }
}
