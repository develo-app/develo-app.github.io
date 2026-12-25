// Where a ride went, small enough to keep: a position every five seconds of riding, and the stops in between. With it, every pass over a known climb can be
// found and timed, also when the climb was not noticed on that day because the ride joined it halfway, turned off near the top, or went on climbing.
import { apart, type Climb, type Point } from './climbs.ts'
import { FINE, pack, unpack } from './lines.ts'

/** `way` holds the steps north and east in hundred-thousandths of a degree. `stops` holds pairs of a second of riding and the seconds that passed before it without a recording. */
export interface Track { at: [lat: number, lng: number]; way: string; stops: number[] }
const UNIT = 1e5, MOST = 390
export function trackOf(lat: ArrayLike<number> | undefined, lng: ArrayLike<number> | undefined, clock?: ArrayLike<number>): Track | undefined {
  if (!lat || !lng) return
  const n = Math.min(lat.length, lng.length); let first = 0; while (first < n && !(Number.isFinite(lat[first]!) && Number.isFinite(lng[first]!))) first++
  if (n - first < 60) return
  const at: [number, number] = [Math.round(lat[first]! * UNIT), Math.round(lng[first]! * UNIT)], steps: number[] = []; let y = at[0], x = at[1]
  for (let i = 0; i < n; i += FINE) {
    const a = lat[i]!, b = lng[i]!; if (!Number.isFinite(a) || !Number.isFinite(b)) { steps.push(NaN, NaN); continue }
    // A jump that is too long for one step is caught up with over the next ones.
    const dy = Math.max(-MOST, Math.min(MOST, Math.round(a * UNIT) - y)), dx = Math.max(-MOST, Math.min(MOST, Math.round(b * UNIT) - x)); y += dy; x += dx; steps.push(dy, dx)
  }
  const stops: number[] = []; if (clock) for (let i = 1; i < n; i++) { const more = Math.round(clock[i]! - clock[i - 1]! - 1); if (more > 0) stops.push(i, more) }
  return { at: [at[0] / UNIT, at[1] / UNIT], way: pack(steps), stops }
}
export interface Way { lat: Float64Array; lng: Float64Array; /** Meters ridden, from point to point. */ far: Float64Array; stops: number[] }
const read = new WeakMap<Track, Way>()
export function wayOf(t: Track): Way {
  const had = read.get(t); if (had) return had
  const v = unpack(t.way), n = v.length >> 1, lat = new Float64Array(n), lng = new Float64Array(n), far = new Float64Array(n); let y = Math.round(t.at[0] * UNIT), x = Math.round(t.at[1] * UNIT), last = -1
  for (let i = 0; i < n; i++) {
    const a = v[2 * i]!, b = v[2 * i + 1]!; if (Number.isNaN(a) || Number.isNaN(b)) { lat[i] = lng[i] = NaN; far[i] = i ? far[i - 1]! : 0; continue }
    y += a; x += b; lat[i] = y / UNIT; lng[i] = x / UNIT; far[i] = last < 0 ? 0 : far[last]! + apart([lat[last]!, lng[last]!], [lat[i]!, lng[i]!]); last = i
  }
  const w = { lat, lng, far, stops: t.stops }; read.set(t, w); return w
}
/** Seconds since the start of the ride, stops included, at a moment of riding. */
export function elapsedAt(w: Pick<Way, 'stops'>, second: number): number { let more = 0; for (let i = 0; i < w.stops.length && w.stops[i]! <= second; i += 2) more += w.stops[i + 1]!; return second + more }

/** How near the track has to come to the road, how many places of the road are checked, and how far the lengths may differ. A track of points five seconds apart cuts corners, so it is shorter. */
export const PASS = { near: 42, checks: 12, short: 0.8, long: 1.12 }
/** The distance from a place to the piece of the track after point `i`, and how far along that piece the nearest point is. */
function beside(w: Way, i: number, p: Point): [meters: number, share: number] {
  const a = w.lat[i]!, b = w.lng[i]!, c = w.lat[i + 1]!, d = w.lng[i + 1]!, k = Math.cos(p[0] * Math.PI / 180), ex = (d - b) * k, ey = c - a, px = (p[1] - b) * k, py = p[0] - a, f = Math.max(0, Math.min(1, (px * ex + py * ey) / (ex * ex + ey * ey || 1)))
  return [Math.hypot(px - ex * f, py - ey * f) * 111195, f]
}
export interface Pass { /** The point of the track, with the part to the next one, at even shares of the climb. */ at: number[] }
/** Every time the track goes over the whole road from its foot to its top. `from` are points of the track near the foot. */
export function passesOver(w: Way, places: readonly Point[], meters: number, from: readonly number[]): Pass[] {
  const n = w.lat.length - 1, out: Pass[] = [], feet: number[] = [], foot = places[0]!; let best = Infinity, at = -1, last = -9
  for (const i of [...from, Infinity]) {
    if (i > last + 6 && at >= 0) { feet.push(at); best = Infinity; at = -1 }
    if (i === Infinity || i >= n) continue
    const [q, f] = beside(w, i, foot); last = i; if (q < PASS.near && q <= best) { best = q; at = i + f }
  }
  for (const start of feet) {
    if (out.length && out.at(-1)!.at.at(-1)! > start) continue
    const begin = w.far[Math.floor(start)]!, found = [start]; let ok = true
    for (let k = 1; k < places.length && ok; k++) {
      const most = begin + meters * PASS.long * k / (places.length - 1) + 150, least = Math.floor(found[k - 1]!); let near = Infinity, spot = -1, i = least
      for (; i < n && w.far[i]! <= most; i++) { const [q, f] = beside(w, i, places[k]!); if (q < near && i + f >= found[k - 1]!) { near = q; spot = i + f } else if (near < PASS.near && q > near + 120) break }
      if (near <= PASS.near) found.push(spot); else ok = false
    }
    if (!ok) continue
    const end = found.at(-1)!, ridden = w.far[Math.min(n, Math.round(end))]! - begin; if (ridden > meters * PASS.short - 40 && ridden < meters * PASS.long + 40) out.push({ at: found })
  }
  return out
}

/** Which points of a track are near the foot of which climb, without comparing all with all. */
export function feetIndex(feet: readonly Point[]) {
  const size = 0.002, cells = new Map<string, number[]>(), key = (i: number, j: number) => `${i},${j}`
  feet.forEach((p, k) => { const i = Math.floor(p[0] / size), j = Math.floor(p[1] / size); for (let a = -1; a <= 1; a++) for (let b = -1; b <= 1; b++) { const c = key(i + a, j + b), had = cells.get(c); if (had) had.push(k); else cells.set(c, [k]) } })
  return (w: Way): Map<number, number[]> => { const out = new Map<number, number[]>(); let was = '', now: number[] | undefined
    for (let i = 0; i < w.lat.length; i++) { const a = w.lat[i]!; if (Number.isNaN(a)) continue; const c = key(Math.floor(a / size), Math.floor(w.lng[i]! / size)); if (c !== was) { was = c; now = cells.get(c) } if (now) for (const k of now) { const had = out.get(k); if (had) had.push(i); else out.set(k, [i]) } }
    return out }
}
const STEPS = 60
/** Even places along a road, for finding passes. */
export function placesOn(c: Climb): Point[] { const road = c.detail!.road, n = Math.max(PASS.checks, Math.min(60, Math.round(c.meters / 200))); return Array.from({ length: n + 1 }, (_, k) => { const p = road[Math.round(k / n * (road.length - 1))]!; return [p[0], p[1]] }) }
/** The attempt of a pass: the road of the known climb with the times, power and heart rate of this ride. */
export function attemptOf(c: Climb, pass: Pass, w: Way, power: readonly number[], hr: readonly number[], hrStep: number): Climb {
  const n = pass.at.length - 1, moment = (share: number) => { const v = Math.min(1, Math.max(0, share)) * n, i = Math.min(n - 1, Math.floor(v)); return (pass.at[i]! + (pass.at[i + 1]! - pass.at[i]!) * (v - i)) * FINE }, begin = moment(0), end = moment(1), zero = elapsedAt(w, begin)
  const mean = (x: readonly number[], step: number, from: number, to: number) => { let sum = 0, all = 0; for (let i = Math.max(0, Math.floor(from / step)); i <= Math.floor(to / step) && i < x.length; i++) if (Number.isFinite(x[i]!)) { sum += x[i]!; all++ } return all ? sum / all : NaN }
  const around = (x: readonly number[], step: number) => Array.from({ length: STEPS + 1 }, (_, k) => Math.round(mean(x, step, moment((k - 1.5) / STEPS), moment((k + 1.5) / STEPS))))
  return { ...c, start: Math.round(begin), end: Math.round(end), secs: Math.round(elapsedAt(w, end) - zero), watts: mean(power, FINE, begin, end), hr: mean(hr, hrStep, begin, end), detail: { ...c.detail!, watts: around(power, FINE), hr: around(hr, hrStep), secs: Array.from({ length: STEPS + 1 }, (_, k) => Math.round(elapsedAt(w, moment(k / STEPS)) - zero)) } }
}
/** Whether two climbs are mostly the same road in the same direction. */
export function mostlySame(a: Climb, b: Climb): boolean {
  const p = a.detail?.road, q = b.detail?.road; if (!p?.length || !q?.length) return false
  const ratio = a.meters / b.meters; if (ratio < .8 || ratio > 1.25 || apart([p[0]![0], p[0]![1]], [q[0]![0], q[0]![1]]) > .25 * a.meters + 200) return false
  const share = (x: typeof p, y: typeof p) => { const few = Array.from({ length: 25 }, (_, i) => x[Math.round(i / 24 * (x.length - 1))]!); let on = 0, last = -1; for (const v of few) { let near = Infinity, at = -1; for (let i = 0; i < y.length; i++) { const d = apart([v[0], v[1]], [y[i]![0], y[i]![1]]); if (d < near) { near = d; at = i } } if (near < 45 && at >= last - 2) { on++; last = at } } return on / 25 }
  return share(p, q) >= .8 && share(q, p) >= .8
}
