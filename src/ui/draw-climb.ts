// Pictures of climbs: the side view, the road from above, and power along the way.
import type { Climb, Point } from '../calc/climbs.ts'
import { attemptAverages, replayPower } from '../calc/effort-average.ts'
import { averageBand, climbSelection } from './effort-average.ts'
import { h, s } from './dom.ts'
import { distance, height as heightOf, inUnits, measure } from './format.ts'

export const GRADES: [up: number, css: string, label: string][] = [[3, 'g1', 'under 3%'], [6, 'g2', '3 to 6%'], [9, 'g3', '6 to 9%'], [12, 'g4', '9 to 12%'], [Infinity, 'g5', 'over 12%']]

export const gradesOf = (c: Climb) => { const y = c.detail!.meters, d = c.meters / (y.length - 1); return y.slice(1).map((_, i) => { const a = Math.max(0, i - 1), b = Math.min(y.length - 1, i + 2); return 100 * (y[b]! - y[a]!) / ((b - a) * d) }) }

/** The color of a grade. Downhill takes the lowest band, since the shape already shows it. */
export const shade = (g: number) => GRADES.find(v => g < v[0])![1]

/** One stretch of a climb in one color, from step `from` to step `to`. */
export interface Band { from: number; to: number; css: string; grade: number }
/**
 * The colored stretches of a climb, shared by every picture. The grade is averaged over a twentieth of
 * the climb, or 100 m if that is longer, and a stretch under 3 percent of the climb joins the
 * neighbor closest in grade. So does one up to 5 percent when its grade is within 3 points of that neighbor. The steepest grade and the readout use the finer gradesOf() instead.
 */
export function bands(c: Climb): Band[] {
  const y = c.detail!.meters, n = y.length - 1, step = c.meters / n, half = Math.max(n / 20, 100 / step) / 2, grade = (a: number, b: number) => 100 * (y[b]! - y[a]!) / ((b - a) * step), out: Band[] = []
  const join = () => { for (let i = 1; i < out.length; i++) if (out[i]!.css === out[i - 1]!.css) { out.splice(i - 1, 2, { ...out[i - 1]!, to: out[i]!.to, grade: grade(out[i - 1]!.from, out[i]!.to) }); i-- } }
  for (let i = 0; i < n; i++) { const g = grade(Math.max(0, Math.round(i + 0.5 - half)), Math.min(n, Math.round(i + 0.5 + half))); out.push({ from: i, to: i + 1, css: shade(g), grade: grade(i, i + 1) }) }
  join()
  while (out.length > 1) {
    const near = out.map((b, i) => Math.min(...[out[i - 1], out[i + 1]].map(v => v ? Math.abs(v.grade - b.grade) : Infinity))), sizes = out.map((b, i) => { const k = b.to - b.from; return k < 2 || (k < 4 && near[i]! < 3) ? k : Infinity }), least = Math.min(...sizes); if (least === Infinity) break
    const i = sizes.indexOf(least), b = out[i]!, p = out[i - 1], q = out[i + 1], into = !q || (p && Math.abs(p.grade - b.grade) <= Math.abs(q.grade - b.grade)) ? p! : q, from = Math.min(b.from, into.from), to = Math.max(b.to, into.to)
    out.splice(into === p ? i - 1 : i, 2, { from, to, css: into.css, grade: grade(from, to) }); join()
  }
  return out
}
export const steepest = (c: Climb) => c.detail ? Math.max(...gradesOf(c)) : NaN

export const gradeKey = () => h('ul', { class: 'key' }, ...GRADES.map(([, css, label]) => h('li', {}, h('i', { class: css }), label)))

/** The side view of a climb, colored by how steep it is. With `big`, distances and heights are written in. */
export function profile(c: Climb, width: number, height: number, big = false): SVGElement | HTMLElement {
  if (!c.detail) return h('span')
  const u = measure(), y = c.detail.meters, n = y.length - 1, m = big ? { l: 8, r: 8, t: 46, b: 30 } : { l: 0, r: 0, t: 6, b: 0 }, lo = Math.min(...y, 0), top = Math.max(Math.max(...y) - lo, 110) * 1.04
  const X = (i: number) => m.l + i / n * (width - m.l - m.r), Y = (v: number) => height - m.b - 6 - (v - lo) / top * (height - m.t - m.b - 6), floor = height - m.b
  const svg = s('svg', { viewBox: `0 0 ${width} ${height}`, class: 'profile', role: 'img', 'aria-label': `Side view of the climb, ${(c.meters / u.per).toFixed(1)} ${u.farLong} long with the top ${Math.round((y.at(-1)! - y[0]!) * u.high)} ${u.upLong} above the start`, ...(big ? { width, height } : { preserveAspectRatio: 'none' }) })
  for (const { from, to: i, css } of bands(c)) {
    const pts = Array.from({ length: i - from + 1 }, (_, k) => `${X(from + k).toFixed(1)},${Y(y[from + k]!).toFixed(1)}`)
    svg.append(s('polygon', { points: `${X(from).toFixed(1)},${floor} ${pts.join(' ')} ${(X(i) + (i < n ? 0.6 : 0)).toFixed(1)},${floor}`, class: css }))
  }
  svg.append(s('polyline', { points: y.map((v, i) => `${X(i).toFixed(1)},${Y(v).toFixed(1)}`).join(' '), class: 'ridge', 'vector-effect': 'non-scaling-stroke' }))
  if (big) {
    const whole = c.meters / u.per, unit = [0.25, 0.5, 1, 2, 5].find(k => whole / k <= width / 90) ?? 10, at = (d: number) => d / whole * n
    for (let d = 0; d < whole - unit * 0.3; d += unit) {
      const a = at(d), b = at(Math.min(whole, d + unit)), ia = Math.round(a), ib = Math.round(b), avg = 100 * (y[ib]! - y[ia]!) / ((ib - ia) * c.meters / n), mid = (a + b) / 2
      svg.append(s('text', { x: X(a), y: height - 9, class: 'tick', 'text-anchor': d ? 'middle' : 'start' }, d ? `${d} ${u.far}` : 'Start'))
      if (X(b) - X(a) > 34) svg.append(s('text', { x: X(mid), y: Math.min(...y.slice(ia, ib + 1).map(Y)) - 9, class: 'grade', 'text-anchor': 'middle' }, `${avg.toFixed(avg < 10 ? 1 : 0)}%`))
    }
    svg.append(s('text', { x: X(n), y: height - 9, class: 'tick', 'text-anchor': 'end' }, 'Top'), s('text', { x: X(n), y: 16, class: 'peak', 'text-anchor': 'end' }, `${heightOf(y.at(-1)! - y[0]!)} up`))
  }
  return svg
}

/** The road from above, with a ring at the foot and a solid dot at the top. */
export function map(path: Point[], size: number): SVGElement | null {
  if (path.length < 10) return null
  const k = Math.cos(path[0]![0] * Math.PI / 180), x = path.map(p => p[1] * k), y = path.map(p => -p[0]), x0 = Math.min(...x), y0 = Math.min(...y), w = Math.max(...x) - x0, t = Math.max(...y) - y0, scale = (size - 24) / Math.max(w, t)
  if (!Number.isFinite(scale)) return null
  const P = x.map((v, i) => [12 + (v - x0) * scale + (size - 24 - w * scale) / 2, 12 + (y[i]! - y0) * scale + (size - 24 - t * scale) / 2] as const), end = P.at(-1)!
  return s('svg', { viewBox: `0 0 ${size} ${size}`, width: size, height: size, class: 'map', role: 'img', 'aria-label': 'The road from above' }, s('polyline', { points: P.map(p => p.map(v => v.toFixed(1)).join(',')).join(' ') }), s('circle', { cx: P[0]![0], cy: P[0]![1], r: 5, class: 'foot' }), s('circle', { cx: end[0], cy: end[1], r: 6, class: 'top' }))
}

/** Power along the climb for two rides, at the same places on the road. */
export function alongClimb(lines: { name: string; css: string; y: number[] }[], meters: number, width: number): HTMLElement {
  const H = 190, m = { l: 44, r: 12, t: 14, b: 26 }, all = lines.flatMap(l => l.y.filter(Number.isFinite)), lo = Math.floor((Math.min(...all) - 5) / 25) * 25, hi = Math.ceil((Math.max(...all) + 5) / 25) * 25, n = lines[0]!.y.length - 1
  const X = (i: number) => m.l + i / n * (width - m.l - m.r), Y = (v: number) => H - m.b - (v - lo) / (hi - lo) * (H - m.t - m.b), svg = s('svg', { viewBox: `0 0 ${width} ${H}`, width, height: H, role: 'img', 'aria-label': 'Power at each place on the climb' })
  const step = [25, 50, 100, 200].find(k => (hi - lo) / k <= 4) ?? 400
  for (let v = Math.ceil(lo / step) * step; v <= hi; v += step) svg.append(s('line', { x1: m.l, x2: width - m.r, y1: Y(v), y2: Y(v), class: 'grid' }), s('text', { x: m.l - 8, y: Y(v) + 4, class: 'tick', 'text-anchor': 'end' }, `${v} W`))
  svg.append(s('text', { x: m.l, y: H - 7, class: 'tick' }, 'Start'), s('text', { x: width - m.r, y: H - 7, class: 'tick', 'text-anchor': 'end' }, `Top, ${distance(meters)}`))
  for (const l of lines) svg.append(s('polyline', { points: l.y.map((v, i) => Number.isFinite(v) ? `${X(i).toFixed(1)},${Y(v).toFixed(1)}` : '').join(' '), class: `curve ${l.css}` }))
  return h('div', { class: 'chart climbs-power' }, h('ul', { class: 'key' }, ...lines.map(l => h('li', {}, h('i', { class: `line ${l.css}` }), l.name))), svg)
}

// Card pictures share three sizes of frame, so climbs of the same kind can be compared by eye.
interface Frame { far: number; high: number; lines: number[] }
const IN_MILES: Frame[] = [{ far: 2.5, high: 500, lines: [200, 400] }, { far: 5, high: 1500, lines: [500, 1000] }, { far: 14, high: 5500, lines: [2000, 4000] }]
const IN_KILOMETERS: Frame[] = [{ far: 4, high: 150, lines: [50, 100] }, { far: 8, high: 450, lines: [200, 400] }, { far: 22, high: 1700, lines: [500, 1000] }]
/** The size of the smallest frame in words, for the note under the cards. */
export const smallestFrame = () => { const u = measure(), f = inUnits(IN_MILES, IN_KILOMETERS)[0]!; return `${f.high} ${u.upLong} and ${f.far} ${u.farLong}` }
const rise = (c: Climb) => { const y = c.detail!.meters, lo = Math.min(...y); return { y: y.map(v => v - lo), top: Math.max(...y) - lo } }

/** The colored stretches and the ridge line. */
function slopes(c: Climb, X: (i: number) => number, Y: (v: number) => number, floor: number) {
  const { y } = rise(c), n = y.length - 1, out: SVGElement[] = []
  for (const { from, to: i, css } of bands(c)) {
    const pts = Array.from({ length: i - from + 1 }, (_, k) => `${X(from + k).toFixed(1)},${Y(y[from + k]!).toFixed(1)}`)
    out.push(s('polygon', { points: `${X(from).toFixed(1)},${floor} ${pts.join(' ')} ${(X(i) + (i < n ? 0.5 : 0)).toFixed(1)},${floor}`, class: css }))
  }
  return [...out, s('polyline', { points: y.map((v, i) => `${X(i).toFixed(1)},${Y(v).toFixed(1)}`).join(' '), class: 'ridge' })]
}

/** The side view on a card, on one of three shared scales, with lines that mark the height. */
export function framed(c: Climb, width = 340, height = 118): SVGElement {
  const { y, top } = rise(c), u = measure(), far = c.meters / u.per, high = top * u.high, big = inUnits(1000, 500), f = inUnits(IN_MILES, IN_KILOMETERS).find(v => far <= v.far && high <= v.high) ?? { far: Math.ceil(far), high: Math.ceil(high / big) * big, lines: inUnits([3000, 6000], [1000, 2000]).filter(v => v < high) }
  const floor = height - 1, left = 54, right = 14, X = (i: number) => left + i / (y.length - 1) * far / f.far * (width - left - right), Y = (v: number) => floor - v * u.high / f.high * (height - 12) - 2
  return s('svg', { viewBox: `0 0 ${width} ${height}`, class: 'climbs-side', 'aria-hidden': 'true' },
    ...f.lines.map(v => s('line', { x1: left, x2: width - right, y1: Y(v / u.high), y2: Y(v / u.high), class: 'climbs-height' })), ...slopes(c, X, Y, floor),
    ...f.lines.map(v => s('text', { x: left - 7, y: Y(v / u.high) + 4, class: 'climbs-feet', 'text-anchor': 'end' }, `${v.toLocaleString('en-US')} ${u.up}`)))
}

/** One climb in a row of climbs that all share a scale. */
export function outline(c: Climb, wide: number, perMeter: number, height: number): SVGElement {
  const { y } = rise(c), n = y.length - 1
  return s('svg', { viewBox: `0 0 ${wide} ${height}`, width: wide, height, 'aria-hidden': 'true' }, ...slopes(c, i => i / n * wide, v => height - 1 - v * perMeter, height))
}

/** The road from above, with a ring at the foot and a solid dot at the top. With a `height` it fills that size, keeps clear of the top left `corner`, and can be drawn on. */
export interface RoadMap { svg: SVGElement; /** The space in pixels between stretches of road that run beside each other, as in hairpins. */ room: number; xy: (share: number) => [x: number, y: number]; /** Where a place on earth is in the picture, and the place on earth of a point in it. */ place: (lat: number, lng: number) => [x: number, y: number]; earth: (x: number, y: number) => [lat: number, lng: number]; /** The points of the road between two places. */ line: (from: number, to: number) => string; /** The place nearest to a point, or null when the road is farther away than `reach`. */ nearest: (x: number, y: number, reach: number) => number | null }
export function roadMap(c: Climb, width: number, height = 0, corner: [number, number] = [0, 0]): RoadMap | null {
  const d = c.detail, path: ArrayLike<number>[] = height && (d?.road.length ?? 0) >= 10 ? d!.road : d?.path ?? []; if (path.length < 10) return null
  const pad = height ? 24 : 8, k = Math.cos(path[0]![0]! * Math.PI / 180), x = path.map(p => p[1]! * k), y = path.map(p => -p[0]!), x0 = Math.min(...x), y0 = Math.min(...y), w = Math.max(...x) - x0, t = Math.max(...y) - y0
  if (!(w > 0 || t > 0)) return null
  // Where the road would run under the names in the corner, it moves to the right of them or below them, whichever leaves it larger.
  const fit = (left: number, top: number) => { const scale = Math.min((width - left - pad) / w, ((height || width) - top - pad) / t), W = height ? width : Math.max(width / 2, w * scale + 2 * pad), H = height || Math.max(width / 2, t * scale + 2 * pad); return { scale, W, H, P: x.map((v, i): [number, number] => [left + (v - x0) * scale + (W - left - pad - w * scale) / 2, top + (y[i]! - y0) * scale + (H - top - pad - t * scale) / 2]) } }
  const plain = fit(pad, pad), covered = corner[0] > 0 && plain.P.some(p => p[0] < corner[0] + 16 && p[1] < corner[1] + 16), { W, H, P, scale } = covered ? [fit(corner[0] + 18, pad), fit(pad, corner[1] + 18)].reduce((a, b) => b.scale > a.scale ? b : a) : plain
  if (!Number.isFinite(scale)) return null
  const last = P.length - 1, n = d!.meters.length - 1, text = P.map(p => p.map(v => v.toFixed(1)).join(',')), line = (a: number, b: number) => text.slice(a, b + 1).join(' '), r = height ? 6 : 3
  const xy = (share: number): [number, number] => { const v = Math.max(0, Math.min(1, share)) * last, i = Math.min(last - 1, Math.floor(v)), p = P[i]!, q = P[i + 1]!; return [p[0] + (q[0] - p[0]) * (v - i), p[1] + (q[1] - p[1]) * (v - i)] }
  const svg = s('svg', { viewBox: `0 0 ${W.toFixed(0)} ${H.toFixed(0)}`, width: W.toFixed(0), height: H.toFixed(0), class: `climbs-map${height ? ' climbs-large' : ''}`, role: 'img', 'aria-label': 'The road from above, with north up. The open dot is the start, and the solid dot is the top.' }, s('polyline', { points: line(0, last), class: 'climbs-casing' }),
    ...bands(c).map(b => s('polyline', { points: line(Math.round(b.from / n * last), Math.round(b.to / n * last)), class: b.css })), s('circle', { cx: P[0]![0], cy: P[0]![1], r, class: 'climbs-foot' }), s('circle', { cx: P[last]![0], cy: P[last]![1], r, class: 'climbs-top' }))
  const gaps: number[] = [], hop = Math.max(1, Math.round(last / 250)), gone = [0]; for (let i = 1; i <= last; i++) gone.push(gone[i - 1]! + Math.hypot(P[i]![0] - P[i - 1]![0], P[i]![1] - P[i - 1]![1]))
  if (height) for (let i = 0; i <= last; i += hop) { let near = Infinity; for (let j = 0; j <= last; j += hop) { const arc = Math.abs(gone[i]! - gone[j]!), q = Math.hypot(P[i]![0] - P[j]![0], P[i]![1] - P[j]![1]); if (arc > 12 && arc > q * 2.2 && q < near) near = q } gaps.push(near) }
  const room = gaps.sort((a, b) => a - b)[Math.floor(gaps.length * 0.15)] ?? Infinity
  const ox = P[0]![0] - x[0]! * scale, oy = P[0]![1] - y[0]! * scale
  return { svg, xy, room, place: (lat, lng) => [lng * k * scale + ox, -lat * scale + oy], earth: (px, py) => [(oy - py) / scale, (px - ox) / scale / k],
    line: (from, to) => { const a = xy(from), b = xy(to), i = Math.floor(from * last) + 1, j = Math.ceil(to * last) - 1; return [`${a[0].toFixed(2)},${a[1].toFixed(2)}`, ...text.slice(i, j + 1), `${b[0].toFixed(2)},${b[1].toFixed(2)}`].join(' ') },
    nearest: (px, py, reach) => { let least = reach, found: number | null = null; for (let i = 0; i < last; i++) { const p = P[i]!, q = P[i + 1]!, ex = q[0] - p[0], ey = q[1] - p[1], v = Math.max(0, Math.min(1, ((px - p[0]) * ex + (py - p[1]) * ey) / (ex * ex + ey * ey || 1))), far = Math.hypot(p[0] + ex * v - px, p[1] + ey * v - py); if (far < least) { least = far; found = (i + v) / last } } return found } }
}

/**
 * One place on the climb, from 0 at the foot to 1 at the top, shared by every picture on the page.
 * `set` moves it, and `listen` calls back at once and after every move, until the returned function is called.
 */
export interface ClimbPlace { get: () => number; set: (share: number) => void; listen: (f: (share: number) => void) => () => void; /** True while the climb is played. A pointer that only passes over a picture leaves the place alone then. */ moving?: () => boolean; pause?: () => void }
export function climbPlace(start: number): ClimbPlace {
  let now = start; const all = new Set<(share: number) => void>()
  return { get: () => now, set: v => { const to = Math.max(0, Math.min(1, v)); if (to !== now) { now = to; for (const f of [...all]) f(now) } }, listen: f => { all.add(f); f(now); return () => { all.delete(f) } } }
}

/** One attempt in the explorer. `css` is gold for the best, easy (blue, dashed) for the one compared, and plain when neither is the best. */
export interface Attempt { short: string; full: string; virtual?: boolean; fine?: string | null; css: 'gold' | 'easy' | 'plain'; climb: Climb }

/** Profile, power, and heart rate above each other, all against the same road, with one marker through them. */
export function explorer(c: Climb, tries: Attempt[], width: number, place: ClimbPlace, section = false): { el: HTMLElement; stop: () => void } {
  const small = width < 560, { y, top } = rise(c), n = y.length - 1, m = { l: small ? 40 : 52, r: tries.length ? 50 : 14 }, u = measure(), whole = c.meters / u.per, g = gradesOf(c)
  const X = (i: number) => m.l + i / n * (width - m.l - m.r), pH = small ? 176 : 236 + (tries.length < 2 ? 54 : 0) + (tries.some(v => v.climb.detail!.watts.some(Number.isFinite)) ? 0 : 60), floor = pH - 24, Y = (v: number) => floor - 2 - v / Math.max(top, 30) * (floor - 26)
  const svg = s('svg', { width, class: 'climbs-explorer', 'aria-hidden': 'true' }), tall = top * u.high, every = inUnits([50, 100, 200, 500, 1000, 2000], [10, 20, 50, 100, 200, 500]).find(v => tall / v <= 3.5) ?? inUnits(5000, 1000)
  for (let v = 0; v <= tall; v += every) svg.append(s('line', { x1: m.l, x2: width - m.r, y1: Y(v / u.high), y2: Y(v / u.high), class: 'grid' }), s('text', { x: m.l - 7, y: Y(v / u.high) + 4, class: 'tick', 'text-anchor': 'end' }, v ? v.toLocaleString('en-US') : `0 ${u.up}`))
  const cursor = s('line', { y1: 4, class: 'climbs-cursor' }); svg.append(...slopes(c, X, Y, floor), cursor)
  const unit = [0.25, 0.5, 1, 2, 5].find(k => whole / k <= width / (small ? 80 : 120)) ?? 10
  for (let d = 0; d < whole - unit * 0.25; d += unit) {
    const a = d / whole * n, b = Math.min(whole, d + unit) / whole * n, ia = Math.round(a), ib = Math.round(b), avg = 100 * (y[ib]! - y[ia]!) / ((ib - ia) * c.meters / n)
    if (X(n) - X(a) > 52) svg.append(s('text', { x: X(a), y: pH - 7, class: 'tick', 'text-anchor': d ? 'middle' : 'start' }, d ? `${d} ${u.far}` : 'Start'))
    if (X(b) - X(a) > 34) svg.append(s('text', { x: X((a + b) / 2), y: Math.min(...y.slice(ia, ib + 1).map(Y)) - 9, class: 'climbs-grade', 'text-anchor': 'middle' }, `${avg.toFixed(1)}%`))
  }
  svg.append(s('text', { x: X(n), y: pH - 7, class: 'tick', 'text-anchor': 'end' }, section ? 'End' : 'Top'))
  const marks: { el: SVGElement; y: (i: number) => number }[] = [{ el: s('circle', { r: 7, class: 'climbs-spot' }), y: i => Y(y[i]!) }]
  let base = pH
  const strip = (title: string, high: number, rows: { css: string; short: string; y: number[] }[], steps: number[], format: (v: number) => string, least: number, missing = '', extra: number[] = []) => {
    const all = rows.flatMap(r => r.y).concat(extra).filter(Number.isFinite), without = rows.filter(r => !r.y.some(Number.isFinite))
    if (!all.length) { svg.append(s('text', { x: 2, y: base + 14, class: 'climbs-strip' }, missing)); base += 24; return }
    if (without.length) title += `. ${missing} for ${without[0]!.short}`
    const mid = (Math.min(...all) + Math.max(...all)) / 2, half = Math.max(least, Math.max(...all) - Math.min(...all)) / 2
    // On the two measurement panels, round the bounds more finely than the
    // ticks so close averages do not get squeezed together by empty space.
    const step = steps.find(k => 2 * half / k <= (missing ? (high - 30) / 18 : 2.2)) ?? steps.at(-1)!
    const unit = missing ? Math.min(10, step) : step
    const lo = Math.max(missing ? 0 : -Infinity, Math.floor((mid - half) / unit) * unit)
    const hi = Math.max(lo + step, Math.ceil((mid + half) / unit) * unit)
    const t = base + 24, b = base + high - 6, V = (v: number) => b - (v - lo) / (hi - lo) * (b - t)
    svg.append(s('text', { x: 2, y: base + 14, class: 'climbs-strip' }, title))
    for (let v = Math.ceil(lo / step) * step; v <= hi + step / 1e6; v += step) svg.append(s('line', { x1: m.l, x2: width - m.r, y1: V(v), y2: V(v), class: 'grid' }), s('text', { x: m.l - 7, y: V(v) + 4, class: 'tick', 'text-anchor': 'end' }, format(v)))
    const drawn = rows.filter(r => r.y.some(Number.isFinite)), ends = drawn.map(r => V(r.y.findLast(Number.isFinite)!) + 4)
    if (ends.length === 2 && Math.abs(ends[0]! - ends[1]!) < 15) { const c0 = (ends[0]! + ends[1]!) / 2, up = ends[0]! <= ends[1]! ? -1 : 1; ends[0] = c0 + up * 7.5; ends[1] = c0 - up * 7.5 }
    // The dashed line goes over the solid one, so both can be seen even where they run together.
    for (const r of [...drawn].sort((p, q) => Number(p.css === 'easy') - Number(q.css === 'easy'))) { const points = r.y.map((v, i) => Number.isFinite(v) ? `${X(i).toFixed(1)},${V(v).toFixed(1)}` : '').join(' '); svg.append(s('polyline', { points, class: `climbs-line ${r.css}` })) }
    drawn.forEach((r, k) => { svg.append(s('text', { x: width - m.r + 8, y: ends[k]!, class: 'climbs-end' }, r.short)); marks.push({ el: s('circle', { r: 5, class: `climbs-at ${r.css}` }), y: i => Number.isFinite(r.y[i]!) ? V(r.y[i]!) : -20 }) })
    base += high
    return V
  }
  const rows = (pick: (a: Attempt) => number[]) => tries.map(a => ({ css: a.css, short: a.short, y: pick(a) })), a = tries[0]?.climb.detail!.secs, b = tries[1]?.climb.detail!.secs
  const lines = tries.map(v => replayPower(v))
  // The average of a short range may exceed the peaks in the simplified profile.
  const fine = lines.flatMap(v => v.fine ? v.samples.map(p => p.w) : [])
  const powerY = strip('Power in watts', small ? 112 : 132, rows(v => v.fine === null ? [] : v.climb.detail!.watts),
    [10, 25, 50, 100, 200, 250, 500, 1000], String, 60, 'No power data', fine)
  const measured = rows(v => v.climb.detail!.hr).filter((_, i) => !tries[i]!.virtual)
  const pulseY = strip(measured.length < tries.length ? 'Heart rate in bpm · recorded ride' : 'Heart rate in bpm', small ? 100 : 112, measured, [5, 10, 20, 50], String, 20, 'No heart rate data')
  if (a && b) strip(`Time ahead of ${tries[1]!.full}`, small ? 80 : 84, [{ css: tries[0]!.css, short: tries[0]!.short, y: a.map((v, i) => (b[i]! - b[0]!) - (v - a[0]!)) }], [5, 10, 20, 30, 60, 120, 300, 600, 1200], v => { const x = Math.abs(v); return `${v < 0 ? '−' : ''}${x < 60 ? x ? `${x} s` : '0' : `${Math.floor(x / 60)}:${String(x % 60).padStart(2, '0')}`}` }, 10)
  cursor.setAttribute('y2', String(base - 6)); svg.append(...marks.map(v => v.el)); svg.setAttribute('viewBox', `0 0 ${width} ${base}`); svg.setAttribute('height', String(base))
  const say = (i: number) => [`${(i / n * whole).toFixed(1)} ${u.farLong}`, `${g[Math.min(i, n - 1)]!.toFixed(0)} percent`, `${Math.round(c.detail!.meters[i]! * u.high)} ${u.upLong} above the start`, ...tries.map(v => `${v.full}: ${[Number.isFinite(v.climb.detail!.watts[i]!) ? `${Math.round(v.climb.detail!.watts[i]!)} watts` : '', Number.isFinite(v.climb.detail!.hr[i]!) ? `${v.climb.detail!.hr[i]} beats per minute` : ''].filter(Boolean).join(', ')}`)].join(', ')
  let now = 0
  const box = h('div', { class: 'climbs-slide', tabindex: 0, role: 'slider', 'aria-label': 'Place on the climb', 'aria-valuemin': 0, 'aria-valuemax': n })
  const draw = (share: number) => {
    const v = share * n, i = Math.min(n - 1, Math.floor(v)), x = X(v).toFixed(1); now = Math.round(v); cursor.setAttribute('x1', x); cursor.setAttribute('x2', x)
    for (const m of marks) { const a = m.y(i), b = m.y(i + 1); m.el.setAttribute('cx', x); m.el.setAttribute('cy', (a + (b - a) * (v - i)).toFixed(1)) }
    box.setAttribute('aria-valuenow', String(now)); box.setAttribute('aria-valuetext', say(now))
  }
  const across = width - m.l - m.r
  const at = (e: PointerEvent) => {
    const r = svg.getBoundingClientRect()
    return Math.min(1, Math.max(0, ((e.clientX - r.left) * width / r.width - m.l) / across))
  }
  const key = (name: string) => {
    const k = { ArrowRight: 1, ArrowUp: 1, ArrowLeft: -1, ArrowDown: -1, PageUp: 10, PageDown: -10, Home: -n, End: n }[name]
    return typeof k === 'number' ? Math.min(1, Math.max(0, (now + k) / n)) : undefined
  }
  box.append(svg)
  if (!powerY && !pulseY) {
    const point = (e: PointerEvent) => { if (e.buttons || !place.moving?.()) place.set(at(e)) }
    box.addEventListener('pointermove', point); box.addEventListener('pointerdown', point)
    box.addEventListener('keydown', e => { const v = key(e.key); if (v !== undefined) { e.preventDefault(); place.set(v) } })
    return { el: box, stop: place.listen(draw) }
  }
  const band = averageBand({
    start: 0, end: 1, top: 4, bottom: base - 6, x: q => X(q * n), powerY, pulseY,
    marker: place.get, pause: () => place.pause?.(), distance: q => distance(q * c.meters, 2),
    series: tries.map((run, i) => ({
      name: run.short, css: run.css, read: attemptAverages(run.climb, lines[i]!, run.virtual).road,
    })),
    source: 'Same road · estimated from timed samples',
  })
  svg.insertBefore(band.layer, marks[0]!.el)
  climbSelection(box, band, {
    at, key, marker: place.get, move: v => { place.pause?.(); place.set(v) },
    radius: e => (e.pointerType === 'touch' ? 22 : 12) * width / svg.getBoundingClientRect().width / across,
    hover: e => { if (e.pointerType === 'mouse' && !band.selection && !place.moving?.()) place.set(at(e)) },
  })
  const stop = place.listen(share => {
    draw(share)
    const selected = band.selection
    if (!selected || selected.mode === 'range') return
    if (place.moving?.()) band.render(selected.end > selected.start ? { ...selected, mode: 'range' } : undefined)
    else if (share !== (selected.mode === 'from' ? selected.start : selected.end)) band.marker(share)
  })
  return { el: h('div', {}, box, band.controls), stop }
}
