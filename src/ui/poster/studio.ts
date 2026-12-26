// The poster of one climb: the picture that turns under the hand, the choices next to it, and the files for print and posts.
import { clock, bpm, distance, height, inUnits, measure, speed, watts } from '../format.ts'
import { countStep } from '../count.ts'
import { h } from '../dom.ts'
import { SHARE_LINK, socialLinks } from '../share.ts'
import type { Road } from '../state.ts'
import { build, sunAt, Trouble, type Pack } from './land.ts'
import { along, lineOf, scaled, type Along, type Time } from './ride.ts'
import { NoGraphics, palOf, Scene, type Camera, type Look, type Metric, type Style, type Tone, type View } from './scene.ts'
import SERIF from './serif.woff2?url'

const TONES: Record<string, Tone> = {
  ivory: { name: 'Ivory', ramp: ['#2f3a4a', '#56606d', '#8f9295', '#c8c2b7', '#ebe4d8', '#fbf7ef'], paper: '#faf7f0', ink: '#2b313a', track: '#c8321f' },
  dawn: { name: 'Dawn', ramp: ['#33304f', '#665a7c', '#a5808f', '#dba996', '#f5d3b3', '#fff0dc'], paper: '#fdf3e6', ink: '#3a3350', track: '#b3263a' },
  pine: { name: 'Pine', ramp: ['#1d3230', '#3d5650', '#708376', '#a9b39b', '#d9dabf', '#f5f2dc'], paper: '#f6f3e2', ink: '#1f3431', track: '#d9541e' },
  slate: { name: 'Slate', ramp: ['#10161f', '#1d2833', '#35434f', '#5d6b75', '#93a0a6', '#ccd4d5'], paper: '#e4e7e6', ink: '#1d2833', track: '#e8a020' },
  clay: { name: 'Clay', ramp: ['#3b1f1a', '#6d382b', '#a45c43', '#cf8d6c', '#ecc3a0', '#fbe8d0'], paper: '#fbf0e0', ink: '#432620', track: '#1f4e6b' },
  night: { name: 'Night', ramp: ['#070b14', '#101828', '#1e2a40', '#38475f', '#5f7088', '#94a5b8'], paper: '#0c121e', ink: '#ece6d8', track: '#ffb52e' },
  graphite: { name: 'Graphite', ramp: ['#1b1b1c', '#444446', '#7d7d7e', '#b8b8b7', '#e2e2e0', '#f8f8f6'], paper: '#f7f7f5', ink: '#1f1f20', track: '#e0301e' },
  sea: { name: 'Sea', ramp: ['#10304a', '#2d5670', '#5f8798', '#9db9bd', '#d3dfd9', '#f3f4ea'], paper: '#f3f5ec', ink: '#143650', track: '#e2492b' },
}
type Layout = 'above' | 'below' | 'none'
interface Choice { view: View; tone: string; sun: number; wall: 'none' | Metric; track: { style: Style; color: string; width: number; edge: boolean; ends: boolean }; marks: 'none' | 'distance' | 'time'; moments: boolean; key: boolean; layout: Layout; font: 'PosterSerif' | 'Archivo Variable'; title: string; place: string; details: string; message: string }
const METRICS: Record<Metric, { name: string; least: number; show: (v: number) => string }> = {
  power: { name: 'Power', least: 40, show: watts }, hr: { name: 'Heart rate', least: 8, show: bpm }, speed: { name: 'Speed', least: .8, show: v => speed(v * 3600 / measure().per) }, steep: { name: 'Steepness', least: 6, show: v => `${Math.round(v)}%` },
}
const ORDER: Metric[] = ['power', 'hr', 'speed', 'steep'], COLORS = ['#c8321f', '#e8641b', '#f0a81e', '#1f4e6b', '#1f7a5c', '#22262d', '#ffffff']
const clamp = (x: number, a: number, b: number) => Math.min(b, Math.max(a, x))

let fonts: Promise<unknown> | undefined
const ready = () => fonts ??= Promise.all([new FontFace('PosterSerif', `url(${SERIF})`).load().then(f => document.fonts.add(f)), document.fonts.load('700 40px "Archivo Variable"')]).catch(() => { fonts = undefined })
/** The last climbs that were built. Going back to one of them, or to another ride on it, then takes no time. */
const packs = new Map<string, Promise<Pack>>()

/** Everything about the poster on screen. Drawing the page again, as after a resize, goes on with it. */
interface Open { road: Road; time: Time; pack: Pack; scene: Scene; ride: Along; sunlit: boolean; choice: Choice; views: [string, View][]; shots: { choice: Choice; picture: string }[] }
let open: Open | null = null, scene: Scene | null = null
/** What was asked for last. The page can be drawn again while a climb loads, as after a resize, and then goes on with it. Only the
 *  newest request may change the picture, and one waits until the one before has let go of the graphics chip. */
let turn = 0, wanted: { road: Road; time: Time } | null = null, chip: Promise<unknown> = Promise.resolve()
class Late extends Error {}
/** Gives the memory back when the rider leaves the page. */
export function leave() { turn++; wanted = null; open = null; const s = scene; scene = null; void chip.catch(() => {}).then(() => s?.free()) }

function sceneNow(): Scene { return scene ??= new Scene() }
const metricOf = (o: Open, k: string) => { const m = METRICS[k as Metric]; if (!m) return null; const v = k === 'steep' ? o.pack.m.road.map(p => p[3]!) : o.ride[k as Exclude<Metric, 'steep'>]; return v && { ...m, ...scaled(v, m.least, k === 'steep' ? 0 : undefined), raw: v } }
const art = (l: Layout) => l === 'below' ? .83 : 1, looks = (c: Choice): Look => ({ view: c.view, tone: TONES[c.tone]!, sun: c.sun, wall: c.wall, track: c.track })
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
const FACTS: [string, (o: Open) => string][] = [['Time', o => clock(o.time.climb.secs)], ['Date', o => longDay(o.time.ride.date)], ['Average power', o => o.ride.power ? watts(o.time.climb.watts) : ''], ['Average heart rate', o => o.ride.hr ? bpm(o.time.climb.hr) : ''], ['Length', o => distance(o.time.climb.meters)], ['Climbing', o => height(o.time.climb.gain)]]
const factLine = (o: Open, on: ReadonlySet<string>) => FACTS.filter(([k]) => on.has(k)).map(([, f]) => f(o)).filter(Boolean).join(', ')
let facts = new Set(['Time', 'Date'])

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
function words(g: CanvasRenderingContext2D, o: Open, c: Choice, W: number, H: number) {
  const s = o.scene, T = TONES[c.tone]!, m = o.pack.m, tall = H * art(c.layout), cam: Camera = s.camera(c.view, W / tall), sans = c.font !== 'PosterSerif', font = (px: number, bold = false) => { g.font = `${sans ? bold ? 700 : 500 : 400} ${px}px "${c.font}"` }, road = m.road, on = c.track.style !== 'none', metric = !!metricOf(o, c.track.style)
  const up = (p: number[]) => [p[0]!, p[1]!, p[2]! * m.ex + 2], at = (p: number[]) => { const q = s.project(cam, up(p)); return [q[0] * W, q[1] * tall, q[2]] as const }, seen = (p: number[]) => s.seen(cam, up(p)), size = (t: number) => W * c.track.width / 1000 * Math.pow(c.view.back / t, .62)
  const dot = (x: number, y: number, r: number, fill: string, line = '', lw = 0) => { g.beginPath(); g.arc(x, y, r, 0, 7); g.fillStyle = fill; g.fill(); if (lw) { g.lineWidth = lw; g.strokeStyle = line; g.stroke() } }
  const label = (t: string, x: number, y: number, px: number, side: CanvasTextAlign = 'left', bold = false) => { font(px, bold); g.textAlign = side; g.textBaseline = 'middle'; g.lineJoin = 'round'; g.lineWidth = px * .34; g.strokeStyle = T.paper; g.strokeText(t, x, y); g.fillStyle = T.ink; g.fillText(t, x, y) }
  g.save(); g.beginPath(); g.rect(0, 0, W, tall); g.clip()
  if (on) {
    const moments = c.moments ? momentsOf(o) : [], taken: [number, number][] = [], busy = [...moments.map(v => at(road[v[0]]!)), ...(c.track.ends ? [at(road[0]!), at(road.at(-1)!)] : [])]
    for (const [i, t] of marksOf(o, c)) {
      const p = road[i]; if (!p || !seen(p)) continue; const q = at(p), z = size(q[2]), px = clamp(z * 1.9, W * .0135, W * .02), x = q[0] + z * 1.15
      if (busy.some(b => Math.hypot(b[0] - q[0], b[1] - q[1]) < Math.max(z * 1.9, W * .02))) continue
      dot(q[0], q[1], z * .42, T.paper); if (taken.some(v => Math.abs(v[0] - x) < px * 3 && Math.abs(v[1] - q[1]) < px * 1.05)) continue; taken.push([x, q[1]]); label(t, x, q[1], px)
    }
    const line = road.filter((_, i) => i % Math.max(1, Math.floor(road.length / 260)) === 0).map(at), used: [number, number, number, number][] = []
    for (const [i, t, v] of moments) {
      const p = road[i]!; if (!seen(p)) continue; const q = at(p), z = size(q[2]); if (q[0] < 0 || q[0] > W || q[1] > tall) continue
      font(W * .015); const hw = Math.max(g.measureText(t).width / 2, W * .035) + W * .006, hh = W * .024; let best: [number, number, number] | null = null
      // The words go where they cover the road and other words least.
      for (const far of [.075, .11, .15, .2]) for (let a = 0; a < 16; a++) {
        const x = q[0] + Math.cos(a * Math.PI / 8) * W * far * 1.25, y = q[1] + Math.sin(a * Math.PI / 8) * W * far; if (x - hw < W * .02 || x + hw > W * .98 || y - hh < H * (c.layout === 'above' ? .19 : .03) || y + hh > tall - W * .075) continue
        let bad = far * 7; for (const l of line) if (Math.abs(l[0] - x) < hw + W * .008 && Math.abs(l[1] - y) < hh + W * .008) bad += 1.6
        for (const u of used) if (Math.abs(u[0] - x) < hw + u[2] && Math.abs(u[1] - y) < hh + u[3] + W * .004) bad += 30
        for (const u of taken) if (Math.abs(u[0] + W * .025 - x) < hw + W * .03 && Math.abs(u[1] - y) < hh + W * .01) bad += 6
        if (!best || bad < best[2]) best = [x, y, bad]
      }
      if (!best) continue; const [x, y] = best, dx = q[0] - x, dy = q[1] - y, k = Math.min(hw / Math.max(1e-6, Math.abs(dx)), hh / Math.max(1e-6, Math.abs(dy)), 1); used.push([x, y, hw, hh]); g.lineCap = 'round'
      for (const [lw, ink] of [[W * .0046, T.paper], [W * .0016, T.ink]] as const) { g.beginPath(); g.moveTo(q[0], q[1]); g.lineTo(x + dx * k, y + dy * k); g.lineWidth = lw; g.strokeStyle = ink; g.stroke() }
      dot(q[0], q[1], z * .7, T.ink, T.paper, z * .28); label(t, x, y - W * .0125, W * .015, 'center'); label(v, x, y + W * .0095, W * .0245, 'center', true)
    }
    if (c.track.ends) [road[0]!, road.at(-1)!].forEach((p, k) => { if (!seen(p)) return; const q = at(p), r = size(q[2]) * .95, ink = metric ? T.ink : c.track.color; dot(q[0], q[1], r * 1.22, T.paper); dot(q[0], q[1], r, k ? ink : T.paper, ink, r * .42) })
  }
  g.restore(); g.textBaseline = 'alphabetic'; if (c.layout === 'below') { g.fillStyle = T.paper; g.fillRect(0, tall, W, H - tall) }
  if (c.layout === 'above') { const f = g.createLinearGradient(0, 0, 0, H * .27); for (const [q, a] of [[0, 'f2'], [.38, 'e0'], [.62, '99'], [.84, '33'], [1, '00']] as const) f.addColorStop(q, T.paper + a); g.fillStyle = f; g.fillRect(0, 0, W, H * .27) }
  g.fillStyle = T.ink; const fit = (t: string, px: number, room: number, bold = false) => { font(px, bold); const w = g.measureText(t).width; if (w > room) font(px * room / w, bold) }, small = W * (sans ? .0175 : .0212)
  if (c.layout === 'above') { g.textAlign = 'center'; fit(c.title, W * (sans ? .058 : .076), W * .86, true); g.fillText(c.title, W / 2, H * .106); let y = H * .137; for (const t of [c.place, c.details, c.message]) if (t) { fit(t, small, W * .8); g.fillText(t, W / 2, y); y += H * .0212 } }
  if (c.layout === 'below') { const x = W * .07; g.textAlign = 'left'; fit(c.title, W * (sans ? .05 : .066), W * .86, true); g.fillText(c.title, x - W * .002, tall + H * .068); fit(c.place, small, W * .42); g.fillText(c.place, x, tall + H * .099); fit(c.message, small, W * .86); g.fillText(c.message, x, tall + H * .128); g.textAlign = 'right'; fit(c.details, small, W * .42); g.fillText(c.details, W - x, tall + H * .099) }
  const kind = metric ? c.track.style : c.wall !== 'none' ? c.wall : '', key = c.key && on ? metricOf(o, kind) : null
  if (key) {
    const w = W * .17, y = (c.layout === 'below' ? tall : H) - W * .034, crowd = (x: number) => road.filter((_, i) => i % 8 === 0).map(at).filter(q => q[0] > x - W * .03 && q[0] < x + w + W * .03 && q[1] > y - W * .06).length, x = crowd(W * .04) > crowd(W * .79) ? W * .79 : W * .04, f = g.createLinearGradient(x, 0, x + w, 0), px = W * .0135
    palOf(kind, T).forEach((v, i) => f.addColorStop(i / 3, v)); g.lineCap = 'round'; for (const [lw, ink] of [[W * .0095, T.paper], [W * .006, f]] as const) { g.lineWidth = lw; g.strokeStyle = ink; g.beginPath(); g.moveTo(x, y); g.lineTo(x + w, y); g.stroke() }
    label(key.name, x - W * .002, y - W * .034, px * 1.08, 'left', true); label(key.show(key.lo), x - W * .002, y - W * .0155, px); label(key.show(key.hi), x + w + W * .002, y - W * .0155, px, 'right'); g.textBaseline = 'alphabetic'
  }
  const credit = `Map © OpenStreetMap contributors, OpenMapTiles, OpenFreeMap. Elevation: ${o.pack.source}.`; font(W * .0056); g.textAlign = 'right'; g.globalAlpha = .65; if (c.layout !== 'below') { g.lineWidth = W * .002; g.strokeStyle = T.paper; g.strokeText(credit, W * .965, H * .9925) } g.fillText(credit, W * .965, H * .9925); g.globalAlpha = 1
}
const page = (W: number, H: number) => { const c = h('canvas'); c.width = W; c.height = H; const g = c.getContext('2d')!; g.imageSmoothingQuality = 'high'; return [c, g] as const }
/** The poster in one piece, for the screen. */
function sheet(o: Open, c: Choice, W: number, H: number, samples: number): HTMLCanvasElement {
  sync(o, c); const [canvas, g] = page(W, H), tall = Math.round(H * art(c.layout)); o.scene.draw(looks(c), W * samples, tall * samples, { asp: W / tall, fine: .004 }); g.drawImage(o.scene.canvas, 0, 0, W, tall); words(g, o, c, W, H); return canvas
}
/** The poster at any size, drawn piece by piece so that large ones fit into the graphics chip. */
async function printed(o: Open, c: Choice, W: number, H: number, tick: (share: number) => void, samples = 2): Promise<HTMLCanvasElement> {
  sync(o, c); const [canvas, g] = page(W, H), tall = Math.round(H * art(c.layout)), N = 600, all = Math.ceil(W / N) * Math.ceil(tall / N); let n = 0
  for (let y = 0; y < tall; y += N) for (let x = 0; x < W; x += N) {
    const w = Math.min(N, W - x), t = Math.min(N, tall - y); o.scene.draw(looks(c), w * samples, t * samples, { asp: W / tall, tile: [x / W, y / tall, (x + w) / W, (y + t) / tall], fine: .0012, full: W * samples }); g.drawImage(o.scene.canvas, 0, 0, w * samples, t * samples, x, y, w, t)
    tick(++n / all); if (n % 3 === 0) await new Promise(r => setTimeout(r))
  }
  words(g, o, c, W, H); return canvas
}
const blob = (c: HTMLCanvasElement, type = 'image/png', q?: number) => new Promise<Blob>((ok, no) => c.toBlob(b => b ? ok(b) : no(new Error('no picture')), type, q))
/** A PDF with one picture on one page, at its printed size in inches. */
export async function pdfOf(jpeg: Uint8Array<ArrayBuffer>, px: [number, number], inches: [number, number]): Promise<Blob> {
  const text = new TextEncoder(), parts: Uint8Array<ArrayBuffer>[] = [], at: number[] = []; let n = 0
  const put = (x: string | Uint8Array<ArrayBuffer>) => { const b = typeof x === 'string' ? text.encode(x) : x; parts.push(b); n += b.length }, part = (i: number, ...x: (string | Uint8Array<ArrayBuffer>)[]) => { at[i] = n; put(`${i} 0 obj\n`); x.forEach(put); put('\nendobj\n') }, [w, t] = inches.map(v => v * 72), draw = `q ${w} 0 0 ${t} 0 0 cm /I Do Q`
  put('%PDF-1.4\n'); part(1, '<</Type/Catalog/Pages 2 0 R>>'); part(2, '<</Type/Pages/Kids[3 0 R]/Count 1>>'); part(3, `<</Type/Page/Parent 2 0 R/MediaBox[0 0 ${w} ${t}]/Resources<</XObject<</I 4 0 R>>>>/Contents 5 0 R>>`)
  part(4, `<</Type/XObject/Subtype/Image/Width ${px[0]}/Height ${px[1]}/ColorSpace/DeviceRGB/BitsPerComponent 8/Filter/DCTDecode/Length ${jpeg.length}>>\nstream\n`, jpeg, '\nendstream'); part(5, `<</Length ${draw.length}>>\nstream\n${draw}\nendstream`)
  const x = n; put(`xref\n0 6\n0000000000 65535 f \n${at.slice(1).map(v => `${String(v).padStart(10, '0')} 00000 n \n`).join('')}trailer\n<</Size 6/Root 1 0 R>>\nstartxref\n${x}\n%%EOF`); return new Blob(parts, { type: 'application/pdf' })
}
type Kind = 'pdf' | 'print' | 'post' | 'story'
const FILES: Record<Kind, [name: string, file: string, make: (o: Open, c: Choice, tick: (share: number) => void) => Promise<Blob>]> = {
  post: ['Instagram post', 'post.png', async (o, c, t) => blob(await printed(o, c, 1080, 1350, t, 3))],
  story: ['Story', 'story.png', async (o, c, t) => { const p = await printed(o, c, 900, 1200, t, 3), [s, g] = page(1080, 1920); g.fillStyle = '#d6d1c7'; g.fillRect(0, 0, 1080, 1920); g.shadowColor = '#0006'; g.shadowBlur = 50; g.shadowOffsetY = 20; g.drawImage(p, 90, 360); return blob(s) }],
  pdf: ['PDF for print', 'print.pdf', async (o, c, t) => pdfOf(new Uint8Array(await (await blob(await printed(o, c, 5400, 7200, t), 'image/jpeg', .96)).arrayBuffer()), [5400, 7200], [18, 24])],
  print: ['Picture for print', 'print.png', async (o, c, t) => blob(await printed(o, c, 5400, 7200, t))],
}

const choiceFor = (o: Omit<Open, 'choice' | 'shots'>, copied: boolean): Choice => ({
  view: { ...o.views[0]![1] }, tone: 'ivory', sun: o.sunlit ? 2 : 1, wall: 'none', marks: 'none', moments: false, key: true, layout: 'above', font: 'PosterSerif', message: '', details: '',
  track: { style: o.ride.power ? 'power' : o.ride.hr ? 'hr' : 'solid', color: TONES.ivory!.track, width: o.pack.ext > 2500 ? 9 : o.pack.ext > 1200 ? 12 : 15, edge: true, ends: true },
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
export function studio(box: HTMLElement, roads: readonly Road[], road: Road, time: Time, moved: (r: Road, t: Time) => void): void {
  const said = h('p', { class: 'poster-said', role: 'status' }), say = (t: string) => { said.textContent = t }, stage = h('canvas', { class: 'poster-stage', tabindex: 0, role: 'application', 'aria-label': 'The poster. Arrow keys turn and tilt it, plus and minus zoom.' }), side = h('div', { class: 'poster-side' }), tip = h('p', { class: 'note poster-tip' }, 'Drag to turn and tilt it. Scroll or pinch to zoom.')
  const wall = h('div', { class: 'poster-wall' }, stage, tip); let busy = false, frame = 0, settle: ReturnType<typeof setTimeout> | undefined
  const alive = () => box.isConnected && !!open
  box.replaceChildren(h('div', { class: 'poster' }, wall, side), said); stage.width = 600; stage.height = 800; wall.classList.add('waiting')

  function show(quick = false) {
    frame ||= requestAnimationFrame(() => { frame = 0; if (!alive() || busy) return; if (open!.scene.g.isContextLost()) { void load(open!.road, open!.time); return } const d = Math.min(2, devicePixelRatio || 1), W = Math.round((stage.getBoundingClientRect().width || 600) * (quick ? d * .5 : d)), H = Math.round(W * 4 / 3), c = sheet(open!, open!.choice, W, H, quick || d > 1 ? 1 : 2); stage.width = W; stage.height = H; stage.getContext('2d')!.drawImage(c, 0, 0) })
    clearTimeout(settle); if (quick) settle = setTimeout(() => { show(); thumbs() }, 220)
  }
  const views = h('div', { class: 'poster-thumbs' }), tones = h('div', { class: 'poster-thumbs' }), shots = h('div', { class: 'poster-thumbs' }), group = (box: HTMLElement, all: [() => Node, string, boolean, () => void][]) => { const at = [...box.children].indexOf(document.activeElement!); box.replaceChildren(...all.map(([make, name, on, go]) => h('button', { type: 'button', 'aria-pressed': String(on), click: go }, make(), h('span', {}, name)))); (box.children[at] as HTMLElement | undefined)?.focus() }
  const near = (v: View) => (Object.keys(v) as (keyof View)[]).every(k => Math.abs(v[k] - open!.choice.view[k]) < .01), small = (c: Partial<Choice>) => () => sheet(open!, { ...open!.choice, layout: 'none', key: false, moments: false, marks: 'none', ...c }, 150, 200, 2)
  const own = (c: Choice) => c.track.color === TONES[c.tone]!.track
  function thumbs() {
    if (!alive() || busy) return; const o = open!, c = o.choice
    group(views, o.views.map(([n, v]) => [small({ view: v }), n, near(v), () => { c.view = { ...v }; all() }]))
    group(tones, Object.entries(TONES).map(([k, t]) => [small({ tone: k, track: { ...c.track, color: own(c) ? t.track : c.track.color } }), t.name, k === c.tone, () => { if (own(c)) c.track.color = t.track; c.tone = k; all() }]))
    group(shots, o.shots.map((v, i) => [() => h('img', { src: v.picture, alt: '' }), `Shot ${o.shots.length - i}`, false, () => { o.choice = structuredClone(v.choice); panel(); all() }]))
  }
  const all = () => { show(); thumbs(); marks.forEach(f => f()) }
  let marks: (() => void)[] = []
  /** Buttons of which one is chosen. They stay in place, so the keyboard keeps its spot. */
  function choices<T extends string | number>(name: string, list: [T, string][], now: () => T, set: (v: T) => void) {
    const b = list.map(([v, text]) => h('button', { type: 'button', click: () => { set(v); all() } }, text)); marks.push(() => b.forEach((el, i) => el.setAttribute('aria-pressed', String(list[i]![0] === now())))); return h('div', { class: 'poster-row' }, h('span', { id: `poster-${name}`.replace(/\W+/g, '-') }, name), h('div', { class: 'pills', role: 'group', 'aria-label': name }, ...b))
  }
  const check = (text: string, now: () => boolean, set: (v: boolean) => void) => { const i = h('input', { type: 'checkbox', change: () => { set(i.checked); all() } }); i.checked = now(); return h('label', { class: 'poster-check' }, i, text) }
  const field = (name: string, k: 'title' | 'place' | 'details' | 'message', long: number, hint = '') => { const i = h('input', { type: 'text', maxlength: long, value: open!.choice[k], placeholder: hint, input: () => { open!.choice[k] = i.value; show() } }); return [h('label', { class: 'poster-field' }, name, i), i] as const }
  let more = false
  function panel() {
    const o = open!, c = o.choice, has = ORDER.filter(k => metricOf(o, k)), named = has.map(k => [k, METRICS[k].name] as [Metric, string]), can = (() => { try { return navigator.canShare?.({ files: [new File([''], 'x.png', { type: 'image/png' })] }) === true } catch { return false } })(); marks = []
    const climb = h('select', { id: 'poster-climb', change: () => { const r = roads.find(v => v.id === climb.value)!; void load(r, r.times.reduce((a, t) => t.climb.secs < a.climb.secs ? t : a)) } }, ...roads.map(r => h('option', { value: r.id, selected: r.id === o.road.id }, r.name.includes(height(r.climb.gain)) ? r.name : `${r.name}, ${height(r.climb.gain)}`)))
    const best = o.road.times.reduce((a, t) => t.climb.secs < a.climb.secs ? t : a), ride = h('select', { id: 'poster-ride', change: () => void load(o.road, o.road.times.find(t => t.id === ride.value)!) }, ...o.road.times.map(t => h('option', { value: t.id, selected: t.id === o.time.id }, `${clock(t.climb.secs)}, ${longDay(t.ride.date)}${t === best && o.road.times.length > 1 ? ' (best)' : ''}`)))
    const [details, line] = field('Details', 'details', 80), width = h('input', { type: 'range', min: 3, max: 22, step: .5, value: c.track.width, input: () => { c.track.width = +width.value; show(true) } })
    const save = (Object.keys(FILES) as Kind[]).map(k => h('button', { type: 'button', class: k === 'pdf' ? 'button' : 'button quiet', click: () => void file(k).then(f => { if (!f) return; const url = URL.createObjectURL(f); h('a', { href: url, download: f.name }).click(); setTimeout(() => URL.revokeObjectURL(url), 9000); say('The poster is in your downloads.') }) }, FILES[k][0]))
    const send = can && h('button', { type: 'button', class: 'button', click: () => void file('post').then(async f => { if (!f) return; try { await navigator.share({ files: [f], text: SHARE_LINK }); say('') } catch (e) { if ((e as Error).name !== 'AbortError') say('The share menu did not open. Save the poster instead.') } }) }, 'Share')
    const swatches = h('div', { class: 'poster-swatches', role: 'group', 'aria-label': 'Track color' }); marks.push(() => { swatches.hidden = c.track.style !== 'solid' && c.track.style !== 'outline'; swatches.replaceChildren(...[...new Set([TONES[c.tone]!.track, ...COLORS])].map((v, i) => h('button', { type: 'button', 'aria-label': `Color ${i + 1}`, 'aria-pressed': String(v === c.track.color), style: `background:${v}`, click: () => { c.track.color = v; all() } }))) })
    const fold = h('details', { class: 'poster-more', open: more, toggle: () => { more = fold.open } }, h('summary', {}, 'More choices'),
      choices('Light', [[0, 'Morning'], [1, 'Evening'], ...(o.sunlit ? [[2, 'As on this ride'] as [number, string]] : [])], () => c.sun, v => { c.sun = v }),
      swatches, h('label', { class: 'poster-field' }, 'Width', width), h('div', { class: 'poster-checks' }, check('Pale edge', () => c.track.edge, v => { c.track.edge = v }), check('Start and finish', () => c.track.ends, v => { c.track.ends = v }), check('Color key', () => c.key, v => { c.key = v }), check('Best moments', () => c.moments, v => { c.moments = v })),
      choices<'none' | Metric>('Wall along the road', [['none', 'None'], ...named], () => c.wall, v => { c.wall = v }), choices<Choice['marks']>('Marks on the road', [['none', 'None'], ['distance', 'Distance'], ['time', 'Time']], () => c.marks, v => { c.marks = v }),
      choices<Layout>('Title', [['above', 'Above'], ['below', 'Below'], ['none', 'None']], () => c.layout, v => { c.view.mid += (v === 'below' ? -.06 : 0) - (c.layout === 'below' ? -.06 : 0); c.layout = v }), choices<Choice['font']>('Letters', [['PosterSerif', 'Serif'], ['Archivo Variable', 'Sans']], () => c.font, v => { c.font = v }))
    const shown = FACTS.filter(([, f]) => f(o))
    side.replaceChildren(h('div', { class: 'poster-pick' }, h('label', {}, 'Climb', climb), h('label', {}, 'Ride', ride)),
      h('section', {}, h('h2', {}, 'View'), views, h('button', { type: 'button', class: 'button poster-snap', click: () => { o.shots.unshift({ choice: structuredClone(o.choice), picture: sheet(o, o.choice, 210, 280, 2).toDataURL('image/jpeg', .85) }); o.shots.length = Math.min(o.shots.length, 8); all(); say('Shot taken. It stays here while this page is open.') } }, 'Take the shot'), shots),
      h('section', {}, h('h2', {}, 'Colors'), tones), h('section', {}, h('h2', {}, 'Track'), choices<Style>('Colored by', [...named, ['solid', 'One color'], ['outline', 'Outline']], () => c.track.style, v => { c.track.style = v })),
      h('section', {}, h('h2', {}, 'Words'), field('Title', 'title', 40)[0], field('Place', 'place', 60)[0], details, h('div', { class: 'poster-facts' }, ...shown.map(([k]) => check(k, () => facts.has(k), v => { facts = new Set(facts); if (v) facts.add(k); else facts.delete(k); c.details = line.value = factLine(o, facts) }))), field('Message', 'message', 80, 'For someone, or about the day')[0]), fold,
      h('section', {}, h('h2', {}, 'Save or share'), h('div', { class: 'poster-save' }, send, ...save), h('p', { class: 'note' }, 'The files for print are 18 by 24 inches. To post a picture, save it first and add it to the new post.'), h('p', { class: 'share-to' }, ...socialLinks({ text: 'My climb as a poster, made with Develo.', title: 'My climb as a poster, made with Develo', subject: 'My climb as a poster' }, () => countStep('poster')))))
    marks.forEach(f => f())
  }
  async function file(k: Kind): Promise<File | null> {
    if (busy || !open) return null; busy = true; const o = open, b = [...side.querySelectorAll<HTMLButtonElement>('.poster-save button')]; b.forEach(v => { v.disabled = true })
    try { if (o.scene.g.isContextLost()) throw new Error('graphics lost'); const f = await FILES[k][2](o, structuredClone(o.choice), p => say(`Drawing the poster, ${Math.round(p * 100)}%`)); if (o.scene !== scene || o.scene.g.isContextLost() || o.scene.g.getError()) throw new Error('graphics lost'); countStep('poster'); return new File([f], `develo-poster-${FILES[k][1]}`, { type: f.type }) } catch (e) { console.error(e); say('The poster could not be drawn at this size on this device.'); return null } finally { busy = false; b.forEach(v => { v.disabled = false }); show() }
  }
  async function load(r: Road, t: Time) {
    if (busy) return; const mine = ++turn; wanted = { road: r, time: t }; busy = true; wall.classList.add('waiting'); side.inert = true; say('Fetching the land')
    try { const o = await prepare(r, t, mine, say); open = o; wanted = null; moved(r, t); say(o.pack.fine ? '' : 'There is no detailed survey for this place, so the land looks softer.'); wall.classList.remove('waiting') }
    catch (e) { if (e instanceof Late) return; wanted = null; console.error(e); if (box.isConnected) { say(e instanceof Trouble || e instanceof NoGraphics ? e.message : 'The poster could not be made. Try again in a minute.'); const again = h('button', { type: 'button', class: 'button', click: () => { again.remove(); void load(r, t) } }, 'Try again'); if (!open) said.append(' ', again) }; return }
    finally { busy = false; side.inert = false }
    panel(); all()
  }
  // Turning by hand.
  const swing = (dx: number, dy: number) => { const v = open!.choice.view; v.look = (v.look + dx + 360) % 360; v.down = clamp(v.down + dy, 6, 62) }, zoom = (k: number) => { const v = open!.choice.view, b = open!.views[0]![1].zoom; v.zoom = clamp(v.zoom * k, b * .55, b * 4) }, fingers = new Map<number, [number, number]>()
  stage.addEventListener('pointerdown', e => { stage.setPointerCapture(e.pointerId); fingers.set(e.pointerId, [e.clientX, e.clientY]) }); for (const k of ['pointerup', 'pointercancel'] as const) stage.addEventListener(k, e => { fingers.delete(e.pointerId) })
  stage.addEventListener('pointermove', e => {
    const p = fingers.get(e.pointerId); if (!p || busy || !open) return; const dx = e.clientX - p[0], dy = e.clientY - p[1], b = stage.getBoundingClientRect(), v = open.choice.view, o = [...fingers].find(([i]) => i !== e.pointerId)?.[1]
    if (o) { const was = Math.hypot(p[0] - o[0], p[1] - o[1]); if (was > 5) zoom(Math.hypot(e.clientX - o[0], e.clientY - o[1]) / was); v.cx += dx / b.width / 2; v.mid += dy / b.height / 2 } else if (e.shiftKey) { v.cx = clamp(v.cx + dx / b.width, -.6, 1.6); v.mid = clamp(v.mid + dy / b.height, -.4, 1.5) } else swing(-dx * .22, dy * .12)
    fingers.set(e.pointerId, [e.clientX, e.clientY]); show(true)
  })
  stage.addEventListener('wheel', e => { e.preventDefault(); if (busy || !open) return; zoom(Math.exp(-e.deltaY * .0016)); show(true) }, { passive: false })
  stage.addEventListener('keydown', e => { const k = ({ ArrowLeft: () => swing(-4, 0), ArrowRight: () => swing(4, 0), ArrowUp: () => swing(0, 2), ArrowDown: () => swing(0, -2), '+': () => zoom(1.08), '=': () => zoom(1.08), '-': () => zoom(1 / 1.08) } as Record<string, () => void>)[e.key]; if (k && !busy && open) { e.preventDefault(); k(); show(true) } })
  if (wanted) void load(wanted.road, wanted.time)
  else if (open && open.road.id === road.id && open.time.id === time.id) { open = { ...open, road, time }; wall.classList.remove('waiting'); panel(); all() } else void load(road, time)
}
