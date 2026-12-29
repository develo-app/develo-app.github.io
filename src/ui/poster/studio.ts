// The poster of one climb: the picture that turns under the hand, the choices next to it, and the files for print and posts.
import { clock, bpm, contourGap, distance, height, inUnits, measure, speed, watts } from '../format.ts'
import { countStep } from '../count.ts'
import { h } from '../dom.ts'
import { suggestedName } from '../../calc/land.ts'
import { language, whereFor } from '../land.ts'
import { SHARE_LINK, socialLinks } from '../share.ts'
import type { Road } from '../state.ts'
import { chartOf, type Chart, type Place } from './map.ts'
import { build, sunAt, Trouble, type Pack } from './land.ts'
import { along, lineOf, scaled, type Along, type Time } from './ride.ts'
import { NoGraphics, palOf, Scene, swung, type Camera, type Look, type Metric, type Style, type Tone, type View } from './scene.ts'
import { artOf, dotsOf, inUnit, isWide, marksBy, measureOf, postOf, shapeOf, sheets, sizeText, turned, usualPaper, within, wrongSize, type Layout, type Paper, type Unit } from './size.ts'
import SERIF from './serif.woff2?url'

const TONES: Record<string, Tone> = {
  ivory: { name: 'Ivory', ramp: ['#2f3a4a', '#56606d', '#8f9295', '#c8c2b7', '#ebe4d8', '#fbf7ef'], paper: '#faf7f0', ink: '#2b313a', track: '#c8321f', line: '#8b7a66' },
  dawn: { name: 'Dawn', ramp: ['#33304f', '#665a7c', '#a5808f', '#dba996', '#f5d3b3', '#fff0dc'], paper: '#fdf3e6', ink: '#3a3350', track: '#b3263a', line: '#7a5a78' },
  pine: { name: 'Pine', ramp: ['#1d3230', '#3d5650', '#708376', '#a9b39b', '#d9dabf', '#f5f2dc'], paper: '#f6f3e2', ink: '#1f3431', track: '#d9541e', line: '#8a6f4a' },
  slate: { name: 'Slate', ramp: ['#10161f', '#1d2833', '#35434f', '#5d6b75', '#93a0a6', '#ccd4d5'], paper: '#e4e7e6', ink: '#1d2833', track: '#e8a020', line: '#d8d2c0' },
  clay: { name: 'Clay', ramp: ['#3b1f1a', '#6d382b', '#a45c43', '#cf8d6c', '#ecc3a0', '#fbe8d0'], paper: '#fbf0e0', ink: '#432620', track: '#1f4e6b', line: '#7a4534' },
  night: { name: 'Night', ramp: ['#070b14', '#101828', '#1e2a40', '#38475f', '#5f7088', '#94a5b8'], paper: '#0c121e', ink: '#ece6d8', track: '#ffb52e', line: '#a8b4c4' },
  graphite: { name: 'Graphite', ramp: ['#1b1b1c', '#444446', '#7d7d7e', '#b8b8b7', '#e2e2e0', '#f8f8f6'], paper: '#f7f7f5', ink: '#1f1f20', track: '#e0301e', line: '#6a6a6a' },
  sea: { name: 'Sea', ramp: ['#10304a', '#2d5670', '#5f8798', '#9db9bd', '#d3dfd9', '#f3f4ea'], paper: '#f3f5ec', ink: '#143650', track: '#e2492b', line: '#5d7480' },
}
interface Choice { size: Paper; view: View; tone: string; sun: number; wall: 'none' | Metric; map: 'none' | 'names' | 'map'; contours: boolean; track: { style: Style; color: string; width: number; edge: boolean; ends: boolean }; marks: 'none' | 'distance' | 'time'; moments: boolean; key: boolean; profile: boolean; layout: Layout; font: 'PosterSerif' | 'Archivo Variable'; title: string; place: string; details: string; message: string }
const METRICS: Record<Metric, { name: string; least: number; show: (v: number) => string }> = {
  power: { name: 'Power', least: 40, show: watts }, hr: { name: 'Heart rate', least: 8, show: bpm }, speed: { name: 'Speed', least: .8, show: v => speed(v * 3600 / measure().per) }, steep: { name: 'Gradient', least: 6, show: v => `${Math.round(v)}%` },
}
const ORDER: Metric[] = ['power', 'hr', 'speed', 'steep'], COLORS = ['#c8321f', '#e8641b', '#f0a81e', '#1f4e6b', '#1f7a5c', '#22262d', '#ffffff']
const clamp = (x: number, a: number, b: number) => Math.min(b, Math.max(a, x))

let fonts: Promise<unknown> | undefined
const ready = () => fonts ??= Promise.all([new FontFace('PosterSerif', `url(${SERIF})`).load().then(f => document.fonts.add(f)), document.fonts.load('700 40px "Archivo Variable"')]).catch(() => { fonts = undefined })
/** The names of the roads of short hills, by the link of the hill. */
const streets = new Map<string, string>()
/** The last climbs that were built. Going back to one of them, or to another ride on it, then takes no time. */
const packs = new Map<string, Promise<Pack>>()

/** Everything about the poster on screen. Drawing the page again, as after a resize, goes on with it. */
interface Open { road: Road; time: Time; pack: Pack; scene: Scene; ride: Along; sunlit: boolean; choice: Choice; views: [string, View][]; /** The map, once the rider asked for it. */ chart?: Chart; shots: { choice: Choice; picture: string }[] }
let open: Open | null = null, scene: Scene | null = null
/** What was asked for last. The page can be drawn again while a climb loads, as after a resize, and then goes on with it. Only the
 *  newest request may change the picture, and one waits until the one before has let go of the graphics chip. */
let turn = 0, wanted: { road: Road; time: Time } | null = null, chip: Promise<unknown> = Promise.resolve()
class Late extends Error {}
/** Gives the memory back when the rider leaves the page. */
export function leave() { turn++; wanted = null; open = null; const s = scene; scene = null; void chip.catch(() => {}).then(() => s?.free()) }

function sceneNow(): Scene { return scene ??= new Scene() }
const metricOf = (o: Open, k: string) => { const m = METRICS[k as Metric]; if (!m) return null; const v = k === 'steep' ? o.pack.m.road.map(p => p[3]!) : o.ride[k as Exclude<Metric, 'steep'>]; return v && { ...m, ...scaled(v, m.least, k === 'steep' ? 0 : undefined), raw: v } }
/** A view is kept for a sheet of 3 by 4, with the climb around .605 of the height. This fits it into a picture of another shape, so the climb stays whole
 *  and in the middle. A wide picture shows more land at the sides, and a slim one more above and below, and both come a little closer. */
const broad = (asp: number) => clamp((asp - 1) / .4, 0, 1), slim = (asp: number) => clamp((.75 - asp) / .25, 0, 1), fitOf = (asp: number) => Math.min(1, .75 / asp) * (1 + .13 * broad(asp) + .28 * slim(asp))
const viewIn = (c: Choice, asp: number): View => { const v = c.view, k = fitOf(asp), t = k * asp / .75; return { ...v, zoom: v.zoom * k, cx: .5 + (v.cx - .5) * k, mid: .605 + (v.mid - .605) * t - .055 * broad(asp) - .06 * slim(asp) - (c.layout === 'below' ? .095 - .03 * broad(asp) : 0) } }
/** `part` is the share of the picture's width that tracks and lines are measured by. */
const looks = (o: Open, c: Choice, asp: number, part: number): Look => ({ view: viewIn(c, asp), tone: TONES[c.tone]!, sun: c.sun, wall: c.wall, map: c.map === 'map', contours: c.contours ? contourGap(o.pack.m.gain) : 0, fine: part, track: { ...c.track, width: c.track.width * part } })
function sync(o: Open, c: Choice) { const a = metricOf(o, c.track.style), b = metricOf(o, c.wall); o.scene.values(a?.v ?? null, b?.v ?? null, `${o.time.id} ${a ? c.track.style : ''} ${b ? c.wall : ''}`) }

/** Tries the climb from every side and keeps the views in which the road shows best. */
function viewsOf(s: Scene, look?: number): [string, View][] {
  const road = s.m.road, asp = .75, back = Math.max(480, s.ext * 1.28), n = Math.min(60, road.length), P = Array.from({ length: n }, (_, i) => { const p = road[Math.round(i * (road.length - 1) / (n - 1))]!; return [p[0]!, p[1]!, p[2]! * s.m.ex + 2] })
  const framed = (look: number, down: number, fill = 1) => {
    const v: View = { look, down, back, zoom: 1000 / back, mid: 0, cx: 0 }, cam = s.camera(v, asp), q = P.map(p => s.project(cam, p)), x = q.map(p => p[0]), y = q.map(p => p[1]), x0 = Math.min(...x), x1 = Math.max(...x), y0 = Math.min(...y), y1 = Math.max(...y), z = Math.min(.66 / (x1 - x0), .56 / (y1 - y0), 1.612 * back / s.ext) * fill
    v.zoom *= z; v.cx = .5 - z * (x0 + x1) / 2; v.mid = .605 - z * (y0 + y1) / 2; return { v, wide: z * (x1 - x0), tall: z * (y1 - y0), rise: z * (y[0]! - y.at(-1)!) }
  }
  const all: { look: number; down: number; v: View; score: number }[] = []
  for (let look = 0; look < 360; look += 12) for (const down of [16, 20]) { const f = framed(look, down), cam = s.camera(f.v, asp), seen = P.filter(p => s.seen(cam, p)).length / n; all.push({ look, down, v: f.v, score: 3.2 * seen + 1.5 * Math.min(1, f.tall / .5) + .7 * Math.min(1, f.wide / .45) + 1.1 * clamp(f.rise / .45, -1, 1) }) }
  all.sort((a, b) => b.score - a.score); const best = look === undefined ? all[0]! : { look, down: 19.5, v: framed(look, 19.5).v }, apart = (a: number, b: number) => Math.abs((a - b + 540) % 360 - 180), other = all.find(a => apart(a.look, best.look) >= 48) ?? all[1]!, close = framed(best.look + 8, Math.max(14, best.down - 3), 1.55).v; close.mid += .04
  return [['Suggested', best.v], ['Up close', close], ['From above', framed(best.look, 38).v], ['Another side', other.v]]
}

const longDay = (date: string) => new Date(`${date}T12:00:00Z`).toLocaleDateString('en-US', { month: 'long', day: 'numeric', year: 'numeric', timeZone: 'UTC' })
const FACTS: [string, (o: Open) => string][] = [['Time', o => clock(o.time.climb.secs)], ['Average power', o => o.ride.power ? watts(o.time.climb.watts) : ''], ['Average heart rate', o => o.ride.hr ? bpm(o.time.climb.hr) : ''], ['Length', o => distance(o.time.climb.meters)], ['Climbing', o => height(o.time.climb.gain)], ['Average gradient', o => `${(100 * o.time.climb.gain / o.time.climb.meters).toFixed(1)}%`], ['Date', o => longDay(o.time.ride.date)]]
const factLine = (o: Open, on: ReadonlySet<string>) => FACTS.filter(([k]) => on.has(k)).map(([, f]) => f(o)).filter(Boolean).join(', ')
let facts = new Set(['Time', 'Length', 'Climbing', 'Date'])
/** Shorter names, for the small capitals on the sheet. */
const SHORT: Record<string, string> = { 'Average power': 'Power', 'Average heart rate': 'Heart rate', 'Average gradient': 'Gradient' }

// ---- the words, marks and dots over the picture ----
const roundStep = (whole: number, list: readonly number[], many: number) => list.find(x => whole / x <= many) ?? list.at(-1)!
function marksOf(o: Open, c: Choice): [number, string][] {
  const { road, step } = o.pack.m, long = (road.length - 1) * step, out: [number, string][] = []
  if (c.marks === 'distance') { const u = measure(), e = roundStep(long / u.per, inUnits([.1, .25, .5, 1, 2, 5], [.1, .2, .5, 1, 2, 5]), 14); for (let i = 1; i * e * u.per < long - step; i++) out.push([Math.round(i * e * u.per / step), distance(i * e * u.per, e < .2 || e === .5 ? 1 : e < 1 ? 2 : 0)]) }
  if (c.marks === 'time') { const t = o.ride.secs, e = roundStep(t.at(-1)!, [15, 30, 60, 120, 300, 600, 900, 1800], 12); let k = 1; for (let i = 1; i < t.length - 1; i++) if (t[i]! >= k * e) { out.push([i, e < 60 ? clock(k * e) : `${k * e / 60} min`]); k++ } }
  return out
}
function momentsOf(o: Open): [number, string, string][] {
  const top = (v: readonly number[]) => v.reduce((a, x, i) => x > v[a]! ? i : a, 0), out: [number, string, string][] = [], { power, hr } = o.ride, grade = o.pack.m.road.map(p => p[3]!)
  if (power) { const i = top(power); out.push([i, 'Best 30 seconds', watts(power[i]!)]) }
  if (hr) { const i = top(hr); out.push([i, 'Highest heart rate', bpm(hr[i]!)]) }
  const i = top(grade); out.push([i, 'Steepest part', `${Math.round(grade[i]!)}%`]); return out
}
type Rect = [left: number, top: number, right: number, bottom: number]
/** How many names of a kind there can be, how much the kind matters, and the size of its letters. */
const NAMES: Record<Place['kind'], [most: number, first: number, px: number]> = { town: [7, 0, .0165], peak: [5, 1.6, .0128], water: [2, 1.8, .0138], road: [3, 4.5, .0108] }
/** The names of towns, peaks, water and roads. The important and near ones come first, and none covers the track or other words. */
function named(g: CanvasRenderingContext2D, o: Open, c: Choice, chart: Chart, cam: Camera, W: number, tall: number, K: number, track: readonly (readonly number[])[], full: Rect[]) {
  const s = o.scene, T = TONES[c.tone]!, back = c.view.back, count: Partial<Record<Place['kind'], number>> = {}, serif = c.font === 'PosterSerif', top = tall * (c.layout === 'above' ? .25 : .03), used = new Set<string>(), small = o.pack.ext < 2000
  /** Whether a box, or a thin line, meets the track. */
  const hits = (r: Rect) => track.some(l => l[0]! > r[0] - l[2]! && l[0]! < r[2] + l[2]! && l[1]! > r[1] - l[2]! && l[1]! < r[3] + l[2]!)
  const list = chart.names.flatMap(n => { const p = [n.spot[0], n.spot[1], s.height(n.spot[0], n.spot[1]) + 3], [x, y, t] = s.project(cam, p); return t > cam.near && t < back * (n.kind === 'road' ? 1.5 : 2.1) && x > .02 && x < .98 && y > .02 && y < .99 ? [{ n, p, x: x * W, y: y * tall, t, first: NAMES[n.kind][1] + n.rank + 1.6 * Math.max(0, t / back - .8) }] : [] }).sort((a, b) => a.first - b.first)
  g.save(); g.lineJoin = 'round'; g.textBaseline = 'alphabetic'; g.textAlign = 'left'
  for (const { n, p, x, y, t } of list) {
    const [most, , part] = NAMES[n.kind]; if (used.has(n.text) || (count[n.kind] ?? 0) >= most + (small && n.kind === 'road' ? 2 : 0) || n.kind === 'road' && n.rank > (small ? 5 : 3) || !s.seen(cam, p)) continue
    const water = n.kind === 'water', stands = n.kind === 'town' || n.kind === 'peak', px = K * part * clamp(Math.pow(back / t, .3), .8, 1.12) * (n.kind === 'town' ? 1 - .07 * Math.min(4, n.rank) : 1), up = n.kind === 'peak' && n.up !== undefined ? height(n.up) : '', face = () => { g.font = water ? `italic ${serif ? 500 : 550} ${px * (serif ? 1.3 : 1)}px "${c.font}"` : `${n.kind === 'town' ? 650 : 550} ${px}px "Archivo Variable"` }
    const text = neat(n.text); face(); const w1 = g.measureText(text).width; g.font = `500 ${px * .84}px "Archivo Variable"`; const w = Math.max(w1, up ? g.measureText(up).width : 0), rows = up ? px * 1.05 : 0, pad = px * .35
    // The name of a town or peak stands above its place, or beside it where the road is in the way. Farther up, a thin line leads down to the place.
    const tries: [side: number, rise: number, push: number][] = !stands ? [[-.5, 0, 0]] : [...[-.5, 0, -1].map(v => [v, 1.1, 0] as [number, number, number]), ...[.7, 2, 3.4].flatMap(v => [[0, -.35, v], [-1, -.35, -v]] as [number, number, number][]), ...[2, 3.2, 4.6].flatMap(v => [-.5, 0, -1].map(q => [q, v, 0] as [number, number, number]))]
    if (stands && full.some(f => f[0] < x + px * .4 && f[2] > x - px * .4 && f[1] < y + px * .3 && f[3] > y - px * .4)) continue
    let spot: [number, number] | null = null, leads = false; for (const [side, rise, push] of tries) {
      const a = x + w * side + push * px, b = y - rise * px - rows, r: Rect = [a - pad, b - px - pad, a + w + pad, b + rows + pad * .6]; if (r[0] < W * .015 || r[2] > W * .985 || r[1] < top || r[3] > tall * .985) continue
      if (full.some(f => f[0] < r[2] && f[2] > r[0] && f[1] < r[3] && f[3] > r[1]) || hits(r) || rise > 1.5 && hits([x, r[3], x, y - px * .5])) continue
      spot = [a, b]; leads = rise > 0; full.push(r); if (stands) full.push([x - px * .35, y - px * .4, x + px * .35, y + px * .3]); break }
    if (!spot) continue; used.add(n.text); count[n.kind] = (count[n.kind] ?? 0) + 1; const [a, b] = spot, foot = b + rows + px * .28, ink = T.ink
    g.globalAlpha = 1 - .45 * clamp((t / back - 1.1) / 1, 0, 1)
    if (stands) {
      if (leads) for (const [lw, col] of [[px * .22, T.paper], [px * .07, T.ink]] as const) { g.beginPath(); g.moveTo(x, foot); g.lineTo(x, y); g.lineWidth = lw; g.strokeStyle = col; g.stroke() }
      g.beginPath(); if (n.kind === 'peak') { g.moveTo(x - px * .3, y + px * .14); g.lineTo(x + px * .3, y + px * .14); g.lineTo(x, y - px * .4); g.closePath() } else g.arc(x, y, px * .2, 0, 7); g.lineWidth = px * .16; g.strokeStyle = T.paper; g.stroke(); g.fillStyle = T.ink; g.fill()
    }
    const put = (text: string, at: number) => { const left = side(g.measureText(text).width); g.lineWidth = px * .3; g.strokeStyle = T.paper; g.strokeText(text, left, at); g.fillStyle = ink; g.fillText(text, left, at) }, side = (wide: number) => a + (w - wide) / 2
    face(); put(text, b); if (up) { g.font = `500 ${px * .84}px "Archivo Variable"`; put(up, b + rows) }
  }
  g.restore()
}
/** The marks on the picture. Measured from its own corner. */
function over(g: CanvasRenderingContext2D, o: Open, c: Choice, W: number, tall: number, K: number) {
  const s = o.scene, T = TONES[c.tone]!, m = o.pack.m, cam: Camera = s.camera(viewIn(c, W / tall), W / tall), font = (px: number, weight = 600) => { g.font = `${weight} ${px}px "Archivo Variable"` }, road = m.road, on = c.track.style !== 'none', metric = !!metricOf(o, c.track.style)
  const up = (p: number[]) => [p[0]!, p[1]!, p[2]! * m.ex + 2], at = (p: number[]) => { const q = s.project(cam, up(p)); return [q[0] * W, q[1] * tall, q[2]] as const }, seen = (p: number[]) => s.seen(cam, up(p)), size = (t: number) => K * c.track.width / 1000 * Math.pow(c.view.back / t, .62)
  const dot = (x: number, y: number, r: number, fill: string, line = '', lw = 0) => { g.beginPath(); g.arc(x, y, r, 0, 7); g.fillStyle = fill; g.fill(); if (lw) { g.lineWidth = lw; g.strokeStyle = line; g.stroke() } }
  /** Words on a small piece of paper, so they can be read on any ground. */
  const tag = (x: number, y: number, w: number, t: number) => { g.fillStyle = T.paper; g.globalAlpha = .93; g.beginPath(); g.roundRect(x, y, w, t, K * .003); g.fill(); g.globalAlpha = 1 }, say = (t: string, x: number, y: number, side: CanvasTextAlign = 'left') => { g.textAlign = side; g.textBaseline = 'middle'; g.fillStyle = T.ink; g.fillText(t, x, y) }
  g.save(); g.beginPath(); g.rect(0, 0, W, tall); g.clip()
  /** Where words are already. */
  const full: Rect[] = [], line = on ? road.filter((_, i) => i % Math.max(1, Math.floor(road.length / 260)) === 0).map(at) : []
  if (on) {
    const moments = c.moments ? momentsOf(o) : [], taken: [number, number][] = [], busy = [...moments.map(v => at(road[v[0]]!)), ...(c.track.ends ? [at(road[0]!), at(road.at(-1)!)] : [])]
    for (const [i, t] of marksOf(o, c)) {
      const p = road[i]; if (!p || !seen(p)) continue; const q = at(p), z = size(q[2]), px = K * .0115, x = q[0] + z * 1.5
      if (busy.some(b => Math.hypot(b[0] - q[0], b[1] - q[1]) < Math.max(z * 1.9, K * .02))) continue
      dot(q[0], q[1], z * .42, T.paper); font(px); const w = g.measureText(t).width + px * .9, t2 = px * 1.7; let best: [number, number, number] | null = null
      // Beside the road, on the side where the tag covers it least.
      for (const [bx, by] of [[x, q[1] - t2 / 2], [q[0] - z * 1.5 - w, q[1] - t2 / 2], [q[0] - w / 2, q[1] - z * 1.6 - t2], [q[0] - w / 2, q[1] + z * 1.6], [x, q[1] - t2 * 1.3], [x, q[1] + t2 * .3], [q[0] - z * 1.5 - w, q[1] - t2 * 1.3], [q[0] - z * 1.5 - w, q[1] + t2 * .3]] as const) {
        if (bx < W * .01 || bx + w > W * .99 || by < 0 || by + t2 > tall || taken.some(v => v[0] < bx + w && v[0] + w > bx && v[1] < by + t2 && v[1] + t2 > by)) continue; const bad = line.filter(l => l[0] > bx - z * .6 && l[0] < bx + w + z * .6 && l[1] > by - z * .6 && l[1] < by + t2 + z * .6).length; if (!best || bad < best[2]) best = [bx, by, bad]
      }
      if (!best) continue; taken.push([best[0], best[1]]); full.push([best[0], best[1], best[0] + w, best[1] + t2]); tag(best[0], best[1], w, t2); say(t, best[0] + px * .45, best[1] + t2 * .54)
    }
    const used: [number, number, number, number][] = []
    for (const [i, t, v] of moments) {
      const p = road[i]!; if (!seen(p)) continue; const q = at(p), z = size(q[2]); if (q[0] < 0 || q[0] > W || q[1] > tall) continue
      font(K * .0115, 550); const hw = Math.max(g.measureText(t).width / 2, K * .035) + K * .01, hh = K * .0245; let best: [number, number, number] | null = null
      // The words go where they cover the road and other words least.
      for (const far of [.075, .11, .15, .2]) for (let a = 0; a < 16; a++) {
        const x = q[0] + Math.cos(a * Math.PI / 8) * K * far * 1.25, y = q[1] + Math.sin(a * Math.PI / 8) * K * far; if (x - hw < W * .02 || x + hw > W * .98 || y - hh < tall * (c.layout === 'above' ? .24 : .03) || y + hh > tall - K * .075) continue
        let bad = far * 7; for (const l of line) if (Math.abs(l[0] - x) < hw + K * .008 && Math.abs(l[1] - y) < hh + K * .008) bad += 1.6
        for (const u of used) if (Math.abs(u[0] - x) < hw + u[2] && Math.abs(u[1] - y) < hh + u[3] + K * .004) bad += 30
        for (const u of taken) if (Math.abs(u[0] + K * .025 - x) < hw + K * .03 && Math.abs(u[1] - y) < hh + K * .01) bad += 6
        if (!best || bad < best[2]) best = [x, y, bad]
      }
      if (!best) continue; const [x, y] = best, dx = q[0] - x, dy = q[1] - y, k = Math.min(hw / Math.max(1e-6, Math.abs(dx)), hh / Math.max(1e-6, Math.abs(dy)), 1); used.push([x, y, hw, hh]); full.push([x - hw, y - hh, x + hw, y + hh]); g.lineCap = 'round'
      for (const [lw, ink] of [[K * .0036, T.paper], [K * .0012, T.ink]] as const) { g.beginPath(); g.moveTo(q[0], q[1]); g.lineTo(x + dx * k, y + dy * k); g.lineWidth = lw; g.strokeStyle = ink; g.stroke() }
      dot(q[0], q[1], z * .6, T.ink, T.paper, z * .26); tag(x - hw, y - hh, hw * 2, hh * 2); font(K * .0115, 550); say(t, x, y - K * .0105, 'center'); font(K * .0205, 700); say(v, x, y + K * .0095, 'center')
    }
    if (c.track.ends) [road[0]!, road.at(-1)!].forEach((p, k) => { if (!seen(p)) return; const q = at(p), r = size(q[2]) * .9, ink = metric ? T.ink : c.track.color; dot(q[0], q[1], r * 1.22, T.paper); dot(q[0], q[1], r, k ? ink : T.paper, ink, r * .42); full.push([q[0] - r * 1.6, q[1] - r * 1.6, q[0] + r * 1.6, q[1] + r * 1.6]) })
  }
  // Small pictures of the choices have no room for names.
  if (c.map !== 'none' && o.chart && K > 240) named(g, o, c, o.chart, cam, W, tall, K, line.map(l => [l[0], l[1], size(l[2])]), full)
  g.restore()
}
const mix = (list: readonly string[], v: number) => { const x = clamp(v, 0, 1) * (list.length - 1), i = Math.min(list.length - 2, Math.floor(x)), part = (h: string, k: number) => parseInt(h.slice(k, k + 2), 16); return `rgb(${[1, 3, 5].map(k => Math.round(part(list[i]!, k) + (part(list[i + 1]!, k) - part(list[i]!, k)) * (x - i))).join()})` }
/** Curly quotation marks and apostrophes, as in print. */
export const neat = (t: string) => t.replace(/(^|[\s(])"/g, '$1“').replace(/"/g, '”').replace(/(^|[\s(])'(?!\d)/g, '$1‘').replace(/'/g, '’')
/** The words around the picture. */
function words(g: CanvasRenderingContext2D, o: Open, c: Choice, W: number, H: number) {
  c = { ...c, title: neat(c.title), place: neat(c.place), message: neat(c.message) }; const T = TONES[c.tone]!, a = artOf(c.layout, W, H), u = measureOf(W, H) / 1000, wide = c.layout === 'below' && isWide(W, H), serif = c.font === 'PosterSerif', L = a.x, R = a.x + a.w, end = a.y + a.h, on = c.track.style !== 'none', kind = metricOf(o, c.track.style) ? c.track.style : c.wall !== 'none' ? c.wall : '', key = on ? metricOf(o, kind) : null, colors = palOf(kind, T)
  g.save(); g.translate(a.x, a.y); over(g, o, c, a.w, a.h, marksBy(c.layout, W, H)); g.restore(); g.textBaseline = 'alphabetic'; g.lineJoin = 'round'; g.lineCap = 'butt'
  const sans = (px: number, weight: number) => { g.font = `${weight} ${px}px "Archivo Variable"` }, big = (px: number) => { g.font = serif ? `400 ${px}px "PosterSerif"` : `800 ${px}px "Archivo Variable"` }
  /** Small capitals with room between the letters. */
  const caps = (t: string, x: number, y: number, px: number, side: 'left' | 'center' | 'right' = 'left', room = 1e9, soft = .72) => {
    const letters = [...t.toUpperCase()]; let w = 0; const gap = () => px * .16, wide = () => { sans(px, 600); return letters.reduce((n, l) => n + g.measureText(l).width + gap(), -gap()) }; w = wide(); if (w > room) { px *= room / w; w = wide() }
    g.fillStyle = T.ink; g.globalAlpha = soft; g.textAlign = 'left'; let at = side === 'left' ? x : side === 'right' ? x - w : x - w / 2; for (const l of letters) { g.fillText(l, at, y); at += g.measureText(l).width + gap() } g.globalAlpha = 1; return w
  }
  const title = (x: number, y: number, px: number, room: number, side: CanvasTextAlign) => { big(px); const w = g.measureText(c.title).width; if (w > room) big(px * room / w); g.textAlign = side; g.fillStyle = T.ink; g.fillText(c.title, x, y) }
  const rule = (y: number) => { g.fillStyle = T.ink; g.globalAlpha = .28; g.fillRect(L, y, a.w, Math.max(1, u * 1.1)); g.globalAlpha = 1 }
  const line = (t: string, x: number, y: number, px: number, room: number, side: CanvasTextAlign, soft = false) => { const set = (n: number) => soft && serif ? big(n * 1.5) : sans(n, 450); set(px); const w = g.measureText(t).width; if (w > room) set(px * room / w); g.textAlign = side; g.fillStyle = T.ink; g.fillText(t, x, y) }
  /** The facts in columns. Words the rider wrote instead stay one line. */
  const columns = (y: number, room: number, from = L) => {
    const list = FACTS.filter(([k]) => facts.has(k)).map(([k, f]) => [SHORT[k] ?? k, f(o)] as const).filter(v => v[1]); if (!c.details) return
    if (c.details !== factLine(o, facts)) { line(c.details, from, y + 24 * u, 20 * u, room, 'left'); return }
    let px = 21 * u; const small = 10 * u, each = () => list.map(([k, v]) => { sans(px, 500); const w = g.measureText(v).width; sans(small, 600); return Math.max(w, g.measureText(k.toUpperCase()).width + k.length * small * .16) }); let w = each(), used = w.reduce((n, v) => n + v, 0); const least = 22 * u * (list.length - 1); if (used + least > room) { px *= (room - least) / used; w = each(); used = w.reduce((n, v) => n + v, 0) }
    const gap = list.length > 1 ? Math.min(list.length > 2 && (wide || room === a.w) ? 1e9 : 74 * u, (room - used) / (list.length - 1)) : 0; let x = from; list.forEach(([k, v], i) => { caps(k, x, y, small); sans(px, 500); g.textAlign = 'left'; g.fillStyle = T.ink; g.fillText(v, x, y + 27 * u); x += w[i]! + gap })
  }
  /** What the colors stand for: a bar with the numbers at both ends. */
  const scale = (x: number, y: number, side: 'left' | 'right') => {
    if (!key || !c.key) return; const px = 10.5 * u, bar = 96 * u, lo = key.show(key.lo), hi = key.show(key.hi); sans(px, 550); const wl = g.measureText(lo).width, wh = g.measureText(hi).width, name = key.name, wn = [...name.toUpperCase()].reduce((n, l) => { sans(px * .95, 600); return n + g.measureText(l).width + px * .152 }, 0), all = wn + 14 * u + wl + 8 * u + bar + 8 * u + wh; let at = side === 'right' ? x - all : x
    caps(name, at, y, px * .95); at += wn + 14 * u; sans(px, 550); g.textAlign = 'left'; g.fillStyle = T.ink; g.fillText(lo, at, y); at += wl + 8 * u; const f = g.createLinearGradient(at, 0, at + bar, 0); colors.forEach((v, i) => f.addColorStop(i / (colors.length - 1), v)); g.fillStyle = f; g.fillRect(at, y - px * .62, bar, px * .5); at += bar + 8 * u; g.fillStyle = T.ink; g.fillText(hi, at, y)
  }
  /** The climb from the side, in the colors of the track. */
  const profile = (x: number, top: number, w: number, t: number) => {
    const z = o.pack.m.road.map(p => p[2]!), n = z.length - 1, low = Math.min(...z), high = Math.max(...z), X = (i: number) => x + i / n * w, Y = (i: number) => top + t - (z[i]! - low) / Math.max(20, high - low) * t, ink = g.createLinearGradient(x, 0, x + w, 0), road = () => { g.beginPath(); z.forEach((_, i) => i ? g.lineTo(X(i), Y(i)) : g.moveTo(X(i), Y(i))) }
    for (let k = 0; k <= 160; k++) ink.addColorStop(k / 160, key ? mix(colors, key.v[Math.round(k / 160 * (key.v.length - 1))]!) : c.track.color)
    road(); g.lineTo(x + w, top + t); g.lineTo(x, top + t); g.closePath(); g.fillStyle = ink; g.globalAlpha = .2; g.fill(); g.globalAlpha = 1; road(); g.strokeStyle = ink; g.lineWidth = 2.8 * u; g.stroke()
  }
  if (c.layout !== 'none') { const t = a.h * (c.layout === 'above' ? .3 : .1), f = g.createLinearGradient(0, a.y, 0, a.y + t); for (const [q, v] of (c.layout === 'above' ? [[0, 'ff'], [.45, 'd8'], [.7, '80'], [.88, '2a'], [1, '00']] : [[0, 'ff'], [.5, '70'], [1, '00']]) as [number, string][]) f.addColorStop(q, T.paper + v); g.fillStyle = f; g.fillRect(a.x - 1, a.y - 1, a.w + 2, t + 1) }
  // Letters such as p reach down to the line below the title, so there the two stand further apart.
  const tail = serif && /[gjpqyçQ]/.test(c.title)
  if (wide) {
    // The name on the left, and the climb from the side with the numbers of the ride on the right.
    const half = c.details || c.profile ? a.w * .5 : 0, room = a.w - (half ? half + 44 * u : 0), x = R - half, up = tail ? 5 * u : 0, sub = end + (tail ? 119 : 112) * u
    title(L - 3 * u, end + 86 * u - up, (serif ? 98 : 64) * u, room, 'left'); if (c.place) caps(c.place, L, sub, 12 * u, 'left', room); if (c.message) line(c.message, L, sub + 28 * u, 15 * u, room, 'left', true)
    if (c.profile) profile(x, end + 26 * u, half, 48 * u); columns(end + (c.profile ? 98 : 60) * u, half || a.w, x); scale(R, end + (c.profile ? 152 : 114) * u, 'right')
  } else if (c.layout === 'below') {
    const up = tail ? 6 * u : 0, sub = end + (tail ? 142 : 130) * u
    const side = c.profile ? a.w * .36 : 0, room = a.w - (side ? side + 34 * u : 0), named = !c.profile && key && c.key ? a.w * .6 : room; title(L - 3 * u, end + 100 * u - up, (serif ? 110 : 70) * u, room, 'left'); if (c.place) caps(c.place, L, sub, 12 * u, 'left', named)
    if (c.profile) { profile(R - side, end + 34 * u - up, side, 66 * u); scale(R, sub, 'right') } else if (key && c.key) scale(R, sub, 'right')
    rule(end + (tail ? 159 : 153) * u); columns(end + 183 * u, a.w); if (c.message) line(c.message, L, end + 246 * u, 15 * u, a.w, 'left', true)
  }
  if (c.layout === 'above') {
    title(W / 2, a.y + 92 * u, (serif ? 112 : 74) * u, a.w * .96, 'center'); let y = a.y + (tail ? 139 : 126) * u; if (c.place) { caps(c.place, W / 2, y, 12.5 * u, 'center', a.w * .8); y += 26 * u } if (c.message) line(c.message, W / 2, y + 3 * u, 15 * u, a.w * .8, 'center', true)
    columns(end + 40 * u, key && c.key ? a.w * .66 : a.w); scale(R, end + 67 * u, 'right')
  }
  if (c.layout === 'none') { if (key && c.key) { g.save(); const w = 330 * u, x = 30 * u, y = H - 58 * u; g.fillStyle = T.paper; g.globalAlpha = .86; g.beginPath(); g.roundRect(x, y, w, 30 * u, 4 * u); g.fill(); g.globalAlpha = 1; scale(x + 12 * u, y + 19 * u, 'left'); g.restore() } }
  const credit = `Map © OpenStreetMap contributors, OpenMapTiles, OpenFreeMap. Elevation: ${o.pack.source}.${c.contours ? ` Contours every ${height(contourGap(o.pack.m.gain))}.` : ''}`, y = H - (c.layout === 'none' ? 10 : 20) * u; sans(6.2 * u, 450); g.textAlign = c.layout === 'none' ? 'right' : 'left'; g.fillStyle = T.ink; g.globalAlpha = .6; if (c.layout === 'none') { g.lineWidth = 2 * u; g.strokeStyle = T.paper; g.strokeText(credit, W - 30 * u, y) } g.fillText(credit, c.layout === 'none' ? W - 30 * u : L, y); g.globalAlpha = 1
}
const page = (W: number, H: number) => { const c = h('canvas'); c.width = W; c.height = H; const g = c.getContext('2d')!; g.imageSmoothingQuality = 'high'; return [c, g] as const }
/** The poster in one piece, for small pictures and while it moves. */
function sheet(o: Open, c: Choice, W: number, H: number, samples: number): HTMLCanvasElement {
  sync(o, c); const [canvas, g] = page(W, H), a = artOf(c.layout, W, H), asp = a.w / a.h, part = marksBy(c.layout, W, H) / a.w; g.fillStyle = TONES[c.tone]!.paper; g.fillRect(0, 0, W, H); o.scene.draw(looks(o, c, asp, part), a.w * samples, a.h * samples, { asp, fine: .004 }); g.drawImage(o.scene.canvas, a.x, a.y, a.w, a.h); words(g, o, c, W, H); return canvas
}
/** The poster at any size, drawn piece by piece so that large ones fit into the graphics chip. */
async function printed(o: Open, c: Choice, W: number, H: number, tick: (share: number) => void, samples = 2): Promise<HTMLCanvasElement> {
  sync(o, c); const [canvas, g] = page(W, H), a = artOf(c.layout, W, H), asp = a.w / a.h, part = marksBy(c.layout, W, H) / a.w, N = 600, all = Math.ceil(a.w / N) * Math.ceil(a.h / N); let n = 0; g.fillStyle = TONES[c.tone]!.paper; g.fillRect(0, 0, W, H)
  for (let y = 0; y < a.h; y += N) for (let x = 0; x < a.w; x += N) {
    const w = Math.min(N, a.w - x), t = Math.min(N, a.h - y); o.scene.draw(looks(o, c, asp, part), w * samples, t * samples, { asp, tile: [x / a.w, y / a.h, (x + w) / a.w, (y + t) / a.h], fine: .0012, full: a.w * samples }); g.drawImage(o.scene.canvas, 0, 0, w * samples, t * samples, a.x + x, a.y + y, w, t)
    tick(++n / all); if (n % 3 === 0 || n === all) { o.scene.settled(); await new Promise(r => setTimeout(r)) }
  }
  words(g, o, c, W, H); return canvas
}
const blob = (c: HTMLCanvasElement, type = 'image/png', q?: number) => new Promise<Blob>((ok, no) => c.toBlob(b => b ? ok(b) : no(new Error('no picture')), type, q))
/** A PDF with one picture on one page, at its printed size in inches. */
export async function pdfOf(jpeg: Uint8Array<ArrayBuffer>, px: [number, number], inches: [number, number]): Promise<Blob> {
  const text = new TextEncoder(), parts: Uint8Array<ArrayBuffer>[] = [], at: number[] = []; let n = 0
  const put = (x: string | Uint8Array<ArrayBuffer>) => { const b = typeof x === 'string' ? text.encode(x) : x; parts.push(b); n += b.length }, part = (i: number, ...x: (string | Uint8Array<ArrayBuffer>)[]) => { at[i] = n; put(`${i} 0 obj\n`); x.forEach(put); put('\nendobj\n') }, [w, t] = inches.map(v => +(v * 72).toFixed(2)), draw = `q ${w} 0 0 ${t} 0 0 cm /I Do Q`
  put('%PDF-1.4\n'); part(1, '<</Type/Catalog/Pages 2 0 R>>'); part(2, '<</Type/Pages/Kids[3 0 R]/Count 1>>'); part(3, `<</Type/Page/Parent 2 0 R/MediaBox[0 0 ${w} ${t}]/Resources<</XObject<</I 4 0 R>>>>/Contents 5 0 R>>`)
  part(4, `<</Type/XObject/Subtype/Image/Width ${px[0]}/Height ${px[1]}/ColorSpace/DeviceRGB/BitsPerComponent 8/Filter/DCTDecode/Length ${jpeg.length}>>\nstream\n`, jpeg, '\nendstream'); part(5, `<</Length ${draw.length}>>\nstream\n${draw}\nendstream`)
  const x = n; put(`xref\n0 6\n0000000000 65535 f \n${at.slice(1).map(v => `${String(v).padStart(10, '0')} 00000 n \n`).join('')}trailer\n<</Size 6/Root 1 0 R>>\nstartxref\n${x}\n%%EOF`); return new Blob(parts, { type: 'application/pdf' })
}
type Kind = 'pdf' | 'print' | 'post' | 'story'
const FILES: Record<Kind, [name: string, file: string, make: (o: Open, c: Choice, tick: (share: number) => void) => Promise<Blob>]> = {
  post: ['Instagram post', 'post.png', async (o, c, t) => blob(await printed(o, c, ...postOf(c.size), t, 3))],
  story: ['Story', 'story.png', async (o, c, t) => { const [w, l] = within(shapeOf(c.size), 900, 1250), p = await printed(o, c, w, l, t, 3), [s, g] = page(1080, 1920); g.fillStyle = '#d6d1c7'; g.fillRect(0, 0, 1080, 1920); g.shadowColor = '#0006'; g.shadowBlur = 50; g.shadowOffsetY = 20; g.drawImage(p, (1080 - w) / 2, Math.round((1920 - l) / 2)); return blob(s) }],
  pdf: ['PDF for print', 'print.pdf', async (o, c, t) => { const { px, inches } = dotsOf(c.size); return pdfOf(new Uint8Array(await (await blob(await printed(o, c, ...px, t), 'image/jpeg', .96)).arrayBuffer()), px, inches) }],
  print: ['Picture for print', 'print.png', async (o, c, t) => blob(await printed(o, c, ...dotsOf(c.size).px, t))],
}

/** The sheet the rider chose last. It stays for the next climb. */
let paper: Paper | undefined
const choiceFor = (o: Omit<Open, 'choice' | 'shots'>, copied: boolean): Choice => ({
  size: { ...paper ?? usualPaper() }, view: { ...o.views[0]![1] }, tone: 'ivory', sun: o.sunlit ? 2 : 1, wall: 'none', map: 'none', contours: false, marks: 'none', moments: false, key: true, profile: true, layout: 'below', font: 'PosterSerif', message: '', details: '',
  track: { style: o.ride.power ? 'power' : o.ride.hr ? 'hr' : 'solid', color: TONES.ivory!.track, width: o.pack.ext > 2500 ? 6.5 : o.pack.ext > 1200 ? 8.5 : 11, edge: true, ends: true },
  title: copied ? 'Alpe d’Huez' : o.road.named ? o.road.name : o.pack.name || o.pack.town || 'My climb', place: copied ? 'Ridden on Alpe du Zwift' : (o.road.named || o.pack.name) && o.pack.town !== o.pack.name ? o.pack.town : '',
})
/** Builds the poster of one ride up a climb, and keeps the choices when only the ride changes. */
async function prepare(road: Road, time: Time, mine: number, say: (text: string) => void): Promise<Open> {
  const still = () => { if (mine !== turn) throw new Late() }
  const line = lineOf(road.climb), had = packs.get(road.id), making = had ?? build(line, say); packs.delete(road.id); packs.set(road.id, making); making.catch(() => packs.delete(road.id)); while (packs.size > 2) packs.delete(packs.keys().next().value!)
  const pack = await making; still(); const n = pack.m.road.length, t = Date.parse(time.ride.startUtc ?? ''), [az, up] = Number.isFinite(t) ? sunAt(t + time.climb.start * 1000, pack.lat, pack.lng) : [0, -90], sunlit = !road.indoor && up >= 3
  pack.m.suns[2] = sunlit ? [az, clamp(up, 13, 50)] : [265, 28]; say('Lighting the land'); await Promise.all([ready(), new Promise(r => setTimeout(r, 30))])
  // From here on the picture before is gone, so what was open is let go as well.
  const before = open, light = chip.catch(() => {}).then(async () => { still(); if (scene?.g.isContextLost()) scene = null; const s = sceneNow(); open = null; await s.use(pack); if (s.g.isContextLost()) { scene = null; throw new NoGraphics('The graphics chip of this device ran out of memory. Close other tabs and try again.') } return s }); chip = light; const s = await light; still()
  const same = before?.road.id === road.id ? before : null, half = { road, time, pack, scene: s, ride: along(time, n), sunlit, views: same?.views ?? viewsOf(s, line.copied ? 14 : undefined) }, choice = same ? structuredClone(same.choice) : choiceFor(half, line.copied), o: Open = { ...half, choice, shots: same?.shots ?? [] }
  if (!sunlit && choice.sun === 2) choice.sun = 1; if (!metricOf(o, choice.track.style) && choice.track.style in METRICS) choice.track.style = 'solid'; if (!metricOf(o, choice.wall)) choice.wall = 'none'; choice.details = factLine(o, facts); return o
}

/** Puts the studio into `box`. `moved` keeps the address of the page in step with the chosen climb and ride. */
export function studio(box: HTMLElement, roads: readonly Road[], hills: ReadonlySet<Road>, road: Road, time: Time, moved: (r: Road, t: Time) => void): void {
  const said = h('p', { class: 'poster-said', role: 'status' }), say = (t: string) => { said.textContent = t }, stage = h('canvas', { class: 'poster-stage', tabindex: 0, role: 'application', 'aria-label': 'The poster. Arrow keys turn and tilt it, plus and minus zoom.' }), side = h('div', { class: 'poster-side' }), tip = h('p', { class: 'note poster-tip' }, 'Drag to turn and tilt it. Scroll or pinch to zoom.', h('br'), 'This is a preview. The files for print are much sharper.')
  const wall = h('div', { class: 'poster-wall' }, stage, tip); let busy = false, frame = 0, settle: ReturnType<typeof setTimeout> | undefined
  const alive = () => box.isConnected && !!open
  box.replaceChildren(h('div', { class: 'poster' }, wall, side), said); stage.width = 600; stage.height = 800; wall.classList.add('waiting')

  // While it moves, the poster is drawn at half the size. At rest it is drawn like the print, piece by piece, and given up when something changes.
  let ask = 0, soft = false, slow = false, drawing = false
  function show(quick = false) {
    ask++; soft = quick
    frame ||= requestAnimationFrame(() => {
      frame = 0; if (!alive() || busy) return; const o = open!, shape = shapeOf(o.choice.size); stage.style.setProperty('--sheet', `${shape}`); if (o.scene.g.isContextLost()) { void load(o.road, o.time); return }
      const d = Math.min(2, devicePixelRatio || 1), wide = (k: number) => Math.round((stage.getBoundingClientRect().width || 600) * d * k), put = (c: HTMLCanvasElement) => { stage.width = c.width; stage.height = c.height; stage.getContext('2d')!.drawImage(c, 0, 0) }
      if (soft || slow || drawing) { const W = wide(.5); put(sheet(o, o.choice, W, Math.round(W / shape), slow ? 1 : 2)) }
      if (soft) return
      const mine = ask, W = wide(1), t0 = performance.now(), still = () => { if (mine !== ask || open !== o || !alive()) throw new Late() }; drawing = true
      void printed(o, structuredClone(o.choice), W, Math.round(W / shape), still, d > 1 ? 2 : 3).then(c => { still(); put(c); drawing = false; slow = performance.now() - t0 > 700 }).catch(e => { if (!(e instanceof Late)) { drawing = false; throw e } })
    })
    clearTimeout(settle); if (quick) settle = setTimeout(() => { show(); thumbs() }, 220)
  }
  const views = h('div', { class: 'poster-thumbs' }), tones = h('div', { class: 'poster-thumbs' }), shots = h('div', { class: 'poster-thumbs' }), group = (box: HTMLElement, all: [() => Node, string, boolean, () => void][]) => { const at = [...box.children].indexOf(document.activeElement!); box.replaceChildren(...all.map(([make, name, on, go]) => h('button', { type: 'button', 'aria-pressed': String(on), click: go }, make(), h('span', {}, name)))); (box.children[at] as HTMLElement | undefined)?.focus() }
  const near = (v: View) => (Object.keys(v) as (keyof View)[]).every(k => Math.abs(v[k] - open!.choice.view[k]) < .01), small = (c: Partial<Choice>) => () => sheet(open!, { ...open!.choice, layout: 'none', key: false, moments: false, marks: 'none', ...c }, ...within(shapeOf(open!.choice.size), 200, 200), 3)
  const own = (c: Choice) => c.track.color === TONES[c.tone]!.track
  function thumbs() {
    if (!alive() || busy) return; const o = open!, c = o.choice
    group(views, o.views.map(([n, v]) => [small({ view: v }), n, near(v), () => { c.view = { ...v }; all() }]))
    group(tones, Object.entries(TONES).map(([k, t]) => [small({ tone: k, ...(c.map === 'map' ? { layout: 'below' as const } : {}), track: { ...c.track, color: own(c) ? t.track : c.track.color } }), t.name, k === c.tone, () => { if (own(c)) c.track.color = t.track; c.tone = k; all() }]))
    group(shots, o.shots.map((v, i) => [() => h('img', { src: v.picture, alt: '' }), `Shot ${o.shots.length - i}`, false, () => { o.choice = structuredClone(v.choice); paper = o.choice.size; panel(); all(); void charted() }]))
  }
  const all = () => { show(); thumbs(); marks.forEach(f => f()) }
  let marks: (() => void)[] = []
  /** Buttons of which one is chosen. They stay in place, so the keyboard keeps its spot. */
  function choices<T extends string | number>(name: string, list: [T, string][], now: () => T, set: (v: T) => void) {
    const b = list.map(([v, text]) => h('button', { type: 'button', click: () => { set(v); all() } }, text)); marks.push(() => b.forEach((el, i) => el.setAttribute('aria-pressed', String(list[i]![0] === now())))); return h('div', { class: 'poster-row' }, h('span', { id: `poster-${name}`.replace(/\W+/g, '-') }, name), h('div', { class: 'pills', role: 'group', 'aria-label': name }, ...b))
  }
  /** Brings in the map when the rider wants it and it is not there yet. */
  async function charted(): Promise<void> {
    const o = open; if (!o || o.choice.map === 'none' || o.chart) return
    say('Loading the map')
    try { const v = await chartOf(o.pack); if (open !== o) return; o.scene.chart(v.near, v.far); o.chart = v; say('') }
    catch (e) { console.error(e); if (open !== o) return; o.choice.map = 'none'; say('The map could not be loaded. Try again in a minute.') }
    if (alive()) all()
  }
  const check = (text: string, now: () => boolean, set: (v: boolean) => void) => { const i = h('input', { type: 'checkbox', change: () => { set(i.checked); all() } }); i.checked = now(); return h('label', { class: 'poster-check' }, i, text) }
  const field = (name: string, k: 'title' | 'place' | 'details' | 'message', long: number, hint = '') => { const i = h('input', { type: 'text', maxlength: long, value: open!.choice[k], placeholder: hint, input: () => { open!.choice[k] = i.value; show() } }); return [h('label', { class: 'poster-field' }, name, i), i] as const }
  const optionText = (r: Road) => { const up = height(r.climb.gain), name = streets.get(r.id) ?? r.name, often = hills.has(r) && r.times.length > 1 ? `, ridden ${r.times.length} times` : ''; return `${name}${name.includes(up) ? '' : `, ${up}`}${often}` }
  /** A hill is hard to find by its height alone, so the names of the roads are looked up, one after the other. */
  async function nameHills(list: HTMLSelectElement) {
    for (const r of hills) { if (!list.isConnected) return; if (streets.has(r.id)) continue
      const name = await whereFor(r.climb).then(w => suggestedName(w, language()), () => ''); if (!name) continue; streets.set(r.id, name); const o = [...list.options].find(v => v.value === r.id); if (o) o.textContent = optionText(r) }
  }
  let more = false
  function panel() {
    const o = open!, c = o.choice, has = ORDER.filter(k => metricOf(o, k)), named = has.map(k => [k, METRICS[k].name] as [Metric, string]), can = (() => { try { return navigator.canShare?.({ files: [new File([''], 'x.png', { type: 'image/png' })] }) === true } catch { return false } })(); marks = []
    const climb = h('select', { id: 'poster-climb', change: () => { const r = roads.find(v => v.id === climb.value)!; void load(r, r.times.reduce((a, t) => t.climb.secs < a.climb.secs ? t : a)) } }, ...(['Climbs', 'Short hills'] as const).map((name, k) => { const some = roads.filter(r => hills.has(r) === !!k); return some.length ? h('optgroup', { label: name }, ...some.map(r => h('option', { value: r.id, selected: r.id === o.road.id }, optionText(r)))) : null }))
    const best = o.road.times.reduce((a, t) => t.climb.secs < a.climb.secs ? t : a), ride = h('select', { id: 'poster-ride', change: () => void load(o.road, o.road.times.find(t => t.id === ride.value)!) }, ...o.road.times.map(t => h('option', { value: t.id, selected: t.id === o.time.id }, `${clock(t.climb.secs)}, ${longDay(t.ride.date)}${t === best && o.road.times.length > 1 ? ' (best)' : ''}`)))
    const [details, line] = field('Details', 'details', 80), width = h('input', { type: 'range', min: 3, max: 22, step: .5, value: c.track.width, input: () => { c.track.width = +width.value; show(true) } })
    const save = (Object.keys(FILES) as Kind[]).map(k => h('button', { type: 'button', class: k === 'pdf' ? 'button' : 'button quiet', click: () => void file(k).then(f => { if (!f) return; const url = URL.createObjectURL(f); h('a', { href: url, download: f.name }).click(); setTimeout(() => URL.revokeObjectURL(url), 9000); say('The poster is in your downloads.') }) }, FILES[k][0]))
    const send = can && h('button', { type: 'button', class: 'button', click: () => void file('post').then(async f => { if (!f) return; try { await navigator.share({ files: [f], text: SHARE_LINK }); say('') } catch (e) { if ((e as Error).name !== 'AbortError') say('The share menu did not open. Save the poster instead.') } }) }, 'Share')
    const swatches = h('div', { class: 'poster-swatches', role: 'group', 'aria-label': 'Track color' }); marks.push(() => { swatches.hidden = c.track.style !== 'solid' && c.track.style !== 'outline'; swatches.replaceChildren(...[...new Set([TONES[c.tone]!.track, ...COLORS])].map((v, i) => h('button', { type: 'button', 'aria-label': `Color ${i + 1}`, 'aria-pressed': String(v === c.track.color), style: `background:${v}`, click: () => { c.track.color = v; all() } }))) })
    const fold = h('details', { class: 'poster-more', open: more, toggle: () => { more = fold.open } }, h('summary', {}, 'More choices'),
      choices('Light', [[0, 'Morning'], [1, 'Evening'], ...(o.sunlit ? [[2, 'As on this ride'] as [number, string]] : [])], () => c.sun, v => { c.sun = v }),
      swatches, h('label', { class: 'poster-field' }, 'Width', width), h('div', { class: 'poster-checks' }, check('Pale edge', () => c.track.edge, v => { c.track.edge = v }), check('Start and finish', () => c.track.ends, v => { c.track.ends = v }), check('Elevation profile, with the title below', () => c.profile, v => { c.profile = v }), check('Color key', () => c.key, v => { c.key = v }), check('Best moments', () => c.moments, v => { c.moments = v })),
      choices<'none' | Metric>('Wall along the road', [['none', 'None'], ...named], () => c.wall, v => { c.wall = v }), choices<Choice['marks']>('Marks on the road', [['none', 'None'], ['distance', 'Distance'], ['time', 'Time']], () => c.marks, v => { c.marks = v }),
      choices<Layout>('Title', [['below', 'Below'], ['above', 'Above'], ['none', 'None']], () => c.layout, v => { c.layout = v }), choices<Choice['font']>('Letters', [['PosterSerif', 'Serif'], ['Archivo Variable', 'Sans']], () => c.font, v => { c.font = v }))
    // The sheet: upright or wide, a common size, or any other.
    const sized = (p: Paper) => { c.size = paper = p }, wrong = h('p', { class: 'note poster-wrong', role: 'status' }), side2 = (name: string, k: 'w' | 't') => { const i = h('input', { type: 'number', inputmode: 'decimal', min: 0, step: 'any', 'aria-label': `${name} of the poster`, input: () => typed(false), change: () => typed(true) }); return [h('label', {}, name, i), i, k] as const }, sides = [side2('Width', 'w'), side2('Height', 't')] as const
    const unit = h('select', { 'aria-label': 'Unit', change: () => { sized(inUnit(c.size, unit.value as Unit)); wrong.textContent = ''; all() } }, h('option', { value: 'in' }, 'inches'), h('option', { value: 'cm' }, 'cm')), typed = (done: boolean) => { const [w, t] = sides.map(v => parseFloat(v[1].value)) as [number, number], bad = wrongSize(w, t, c.size.unit); if (!bad) { wrong.textContent = ''; if (w !== c.size.w || t !== c.size.t) { sized({ ...c.size, w, t }); show(true); marks.forEach(f => f()) } } else if (done) wrong.textContent = bad }
    const custom = h('div', { class: 'poster-sides' }, sides[0][0], sides[1][0], h('label', {}, 'Unit', unit)), note = h('p', { class: 'note' }), list = sheets(), usual = usualPaper().unit
    marks.push(() => { custom.hidden = !c.size.own; if (!c.size.own) wrong.textContent = ''; unit.value = c.size.unit; for (const [, i, k] of sides) if (document.activeElement !== i && !wrong.textContent) i.value = `${c.size[k]}`; const { per } = dotsOf(c.size); note.textContent = `The files for print are ${sizeText(c.size)}, with ${per} dots per inch, so they are much sharper than the preview. To post a picture, save it first and add it to the new post.` })
    const paperBox = h('section', {}, h('h2', {}, 'Size'), choices<'' | 'tall' | 'wide'>('Direction', [['tall', 'Portrait'], ['wide', 'Landscape']], () => c.size.w === c.size.t ? '' : c.size.w > c.size.t ? 'wide' : 'tall', v => sized(turned(c.size, v === 'wide'))),
      choices<number>(`Paper, in ${usual === 'in' ? 'inches' : 'centimeters'}`, [...list.map(([a, b], i) => [i, `${a} × ${b}`] as [number, string]), [-1, 'Custom']], () => c.size.own || c.size.unit !== usual ? -1 : list.findIndex(([a, b]) => a === Math.min(c.size.w, c.size.t) && b === Math.max(c.size.w, c.size.t)), i => { if (i < 0) sized({ ...c.size, own: true }); else sized(turned({ w: list[i]![0], t: list[i]![1], unit: usual, own: false }, c.size.w > c.size.t)) }), custom, wrong)
    const shown = FACTS.filter(([, f]) => f(o))
    side.replaceChildren(h('div', { class: 'poster-pick' }, h('label', {}, 'Climb', climb), h('label', {}, 'Ride', ride)),
      paperBox, h('section', {}, h('h2', {}, 'View'), views, h('button', { type: 'button', class: 'button poster-snap', click: () => { o.shots.unshift({ choice: structuredClone(o.choice), picture: sheet(o, o.choice, ...within(shapeOf(c.size), 280, 280), 2).toDataURL('image/jpeg', .85) }); o.shots.length = Math.min(o.shots.length, 8); all(); say('Shot taken. It stays here while this page is open.') } }, 'Take the shot'), shots),
      h('section', {}, h('h2', {}, 'Colors'), tones),
      h('section', {}, h('h2', {}, 'Map'), choices<Choice['map']>('Show', [['none', 'Land only'], ['names', 'Names'], ['map', 'Full map']], () => c.map, v => { c.map = v; void charted() }), h('div', { class: 'poster-checks' }, check('Contour lines', () => c.contours, v => { c.contours = v })), h('p', { class: 'note' }, 'Names shows nearby towns, peaks, and rivers. The full map is the one of the 3-D view, with its colors.')), h('section', {}, h('h2', {}, 'Track'), choices<Style>('Colored by', [...named, ['solid', 'One color'], ['outline', 'Outline']], () => c.track.style, v => { c.track.style = v })),
      h('section', {}, h('h2', {}, 'Words'), field('Title', 'title', 40)[0], field('Place', 'place', 60)[0], details, h('div', { class: 'poster-facts' }, ...shown.map(([k]) => check(k, () => facts.has(k), v => { facts = new Set(facts); if (v) facts.add(k); else facts.delete(k); c.details = line.value = factLine(o, facts) }))), field('Message', 'message', 80, 'For someone, or about the day')[0]), fold,
      h('section', {}, h('h2', {}, 'Save or share'), h('div', { class: 'poster-save' }, send, ...save), note, h('p', { class: 'share-to' }, ...socialLinks({ text: 'A poster of my climb, made with Develo.', title: 'A poster of my climb, made with Develo', subject: 'A poster of my climb' }, () => countStep('poster')))))
    marks.forEach(f => f()); void nameHills(climb)
  }
  async function file(k: Kind): Promise<File | null> {
    if (busy || !open) return null; busy = true; const o = open, b = [...side.querySelectorAll<HTMLButtonElement>('.poster-save button')]; b.forEach(v => { v.disabled = true })
    try { await charted(); if (o.scene.g.isContextLost()) throw new Error('graphics lost'); const f = await FILES[k][2](o, structuredClone(o.choice), p => say(`Drawing the poster, ${Math.round(p * 100)}%`)); if (o.scene !== scene || o.scene.g.isContextLost() || o.scene.g.getError()) throw new Error('graphics lost'); countStep('poster'); return new File([f], `develo-poster-${FILES[k][1]}`, { type: f.type }) } catch (e) { console.error(e); say('The poster could not be drawn at this size on this device.'); return null } finally { busy = false; b.forEach(v => { v.disabled = false }); show() }
  }
  async function load(r: Road, t: Time) {
    if (busy) return; const mine = ++turn; wanted = { road: r, time: t }; busy = true; wall.classList.add('waiting'); side.inert = true; say('Fetching the land')
    try { const o = await prepare(r, t, mine, say); open = o; wanted = null; moved(r, t); say(o.pack.fine ? '' : 'There is no detailed survey for this place, so the land looks softer.'); wall.classList.remove('waiting') }
    catch (e) { if (e instanceof Late) return; wanted = null; console.error(e); if (box.isConnected) { say(e instanceof Trouble || e instanceof NoGraphics ? e.message : 'The poster could not be made. Try again in a minute.'); const again = h('button', { type: 'button', class: 'button', click: () => { again.remove(); void load(r, t) } }, 'Try again'); if (!open) said.append(' ', again) }; return }
    finally { busy = false; side.inert = false }
    panel(); all(); void charted()
  }
  // Turning by hand.
  const swing = (dx: number, dy: number) => { open!.choice.view = swung(open!.choice.view, dx, dy) }, zoom = (k: number) => { const v = open!.choice.view, b = open!.views[0]![1].zoom; v.zoom = clamp(v.zoom * k, b * .55, b * 4) }, fingers = new Map<number, [number, number]>()
  stage.addEventListener('pointerdown', e => { stage.setPointerCapture(e.pointerId); fingers.set(e.pointerId, [e.clientX, e.clientY]) }); for (const k of ['pointerup', 'pointercancel'] as const) stage.addEventListener(k, e => { fingers.delete(e.pointerId) })
  stage.addEventListener('pointermove', e => {
    const p = fingers.get(e.pointerId); if (!p || busy || !open) return; const dx = e.clientX - p[0], dy = e.clientY - p[1], sheet = stage.getBoundingClientRect(), a = artOf(open.choice.layout, sheet.width, sheet.height), b = { width: a.w, height: a.h }, fit = fitOf(a.w / a.h), v = open.choice.view, o = [...fingers].find(([i]) => i !== e.pointerId)?.[1]
    if (o) { const was = Math.hypot(p[0] - o[0], p[1] - o[1]); if (was > 5) zoom(Math.hypot(e.clientX - o[0], e.clientY - o[1]) / was); v.cx += dx / b.width / fit / 2; v.mid += dy / b.height / 2 } else if (e.shiftKey) { v.cx = clamp(v.cx + dx / b.width / fit, -.6, 1.6); v.mid = clamp(v.mid + dy / b.height, -.4, 1.5) } else swing(dx * .22, dy * .12)
    fingers.set(e.pointerId, [e.clientX, e.clientY]); show(true)
  })
  stage.addEventListener('wheel', e => { e.preventDefault(); if (busy || !open) return; zoom(Math.exp(-e.deltaY * .0016)); show(true) }, { passive: false })
  stage.addEventListener('keydown', e => { const k = ({ ArrowLeft: () => swing(-4, 0), ArrowRight: () => swing(4, 0), ArrowUp: () => swing(0, 2), ArrowDown: () => swing(0, -2), '+': () => zoom(1.08), '=': () => zoom(1.08), '-': () => zoom(1 / 1.08) } as Record<string, () => void>)[e.key]; if (k && !busy && open) { e.preventDefault(); k(); show(true) } })
  if (wanted) void load(wanted.road, wanted.time)
  else if (open && open.road.id === road.id && open.time.id === time.id) { open = { ...open, road, time }; wall.classList.remove('waiting'); panel(); all(); void charted() } else void load(road, time)
}
