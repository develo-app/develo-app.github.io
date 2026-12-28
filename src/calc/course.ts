// How long a road would take this rider: the power they can hold, against gravity, rolling, and air. The air resistance is fitted to the
// rider's own outdoor rides, and the same rides show how far off the model is. Wind, drafting, corners, and stops are not known.
import { addDetail, apart, findClimbs, joinLong, type Climb, type Route } from './climbs.ts'
import type { RideSummary } from './evaluate.ts'
import { dayOf, isoOf } from './plan.ts'
import { median, rollingMean } from './stats.ts'
import { FINE } from './lines.ts'
import { wayOfRide } from './routes.ts'

/** A road in even steps: meters from the start, meters above the sea, and the positions. */
export interface Course { name: string; meters: number[]; up: number[]; lat: number[]; lng: number[] }
export const COURSE = { step: 25, most: 4000, smooth: 100, least: 500, longest: 700_000 }
/** Null when the points do not make a road with heights. `known` is the length in meters of a road that was thinned out and made smooth before, since few points cut the corners. */
export function courseFrom(name: string, points: readonly (readonly [lat: number, lng: number, up: number])[], known = 0): Course | null {
  const ok = points.filter(p => p.every(Number.isFinite) && Math.abs(p[0]) <= 85 && Math.abs(p[1]) <= 180), far = [0], keep = ok.slice(0, 1)
  for (const p of ok.slice(1)) { const last = keep.at(-1)!, d = apart([last[0], last[1]], [p[0], p[1]]); if (d >= 1) { keep.push(p); far.push(far.at(-1)! + d) } }
  const long = far.at(-1)!; if (keep.length < 10 || long < COURSE.least || long > COURSE.longest) return null
  const n = Math.min(COURSE.most, Math.max(40, Math.round(long / COURSE.step))), c: Course = { name, meters: [], up: [], lat: [], lng: [] }
  for (let k = 0, i = 1; k <= n; k++) { const d = long * k / n; while (i < far.length - 1 && far[i]! < d) i++; const a = keep[i - 1]!, b = keep[i]!, f = Math.min(1, Math.max(0, (d - far[i - 1]!) / (far[i]! - far[i - 1]!))), at = (j: 0 | 1 | 2) => a[j] + (b[j] - a[j]) * f; c.meters.push(d); c.lat.push(at(0)); c.lng.push(at(1)); c.up.push(at(2)) }
  if (known) c.meters = c.meters.map(v => v * known / long); else { const wide = 2 * Math.round(COURSE.smooth / (long / n) / 2) + 1; if (wide > 1) c.up = Array.from(rollingMean(c.up, wide, 'center'), (v, i) => Number.isNaN(v) ? c.up[i]! : v) }
  return c
}
export const climbingOf = (c: Course) => c.up.reduce((s, v, i) => s + (i ? Math.max(0, v - c.up[i - 1]!) : 0), 0)

export interface Body { /** Rider in kg. */ kg: number; /** Bike, clothes, and bottles in kg. */ kit: number; /** Air resistance, in square meters. */ cda: number }
/** Rolling resistance of road tires, the share of the power that reaches the wheel, and a speed that nobody goes past on a descent with corners, in m/s. */
export const MODEL = { rolling: 0.005, drive: 0.975, cda: 0.36, most: 15, kit: 10, /** Share of time the model may be off when the rider's own rides say nothing. */ error: 0.06 }
const G = 9.81, AIR = (up: number) => 1.225 * Math.exp(-Math.max(0, up) / 8400)
export function speedAt(watts: number, grade: number, up: number, b: Body): number {
  const slope = grade / Math.hypot(1, grade), load = (b.kg + b.kit) * G * (slope + MODEL.rolling), air = 0.5 * AIR(up) * b.cda, push = Math.max(0, watts) * MODEL.drive
  let lo = 0.8, hi = MODEL.most; if (air * hi ** 3 + load * hi <= push) return hi
  for (let i = 0; i < 26; i++) { const v = (lo + hi) / 2; if (air * v ** 3 + load * v > push) hi = v; else lo = v } return (lo + hi) / 2
}

// ---- power ----
/** Eight trained endurance athletes lost 6.3 percent of VO2max per 1,000 m in a pressure chamber, in a straight line from 300 to 2,800 m (Wehrlin and Hallén 2006). */
const thin = (up: number) => 1 - 0.063 * Math.max(0, up - 300) / 1000
/** Power falls by about this exponent of time past an hour, a common rule of thumb. */
const FADE = 0.07
/** The highest power the rider has held in the last 90 days for at least this long, or what the FTP allows when that is more. Below 20 minutes the FTP says no more than it does for 20. */
export function powerCurve(rides: readonly RideSummary[], today: string, ftp: number): (secs: number) => number {
  const from = isoOf(dayOf(today) - 90), top = new Map<number, number>(); for (const r of rides) if (r.date >= from && r.date <= today) for (const e of r.facts?.efforts ?? []) if (e.watts > (top.get(e.secs) ?? 0)) top.set(e.secs, e.watts)
  const known = [...top].sort((a, b) => a[0] - b[0]).map(([s, w], i, all) => [s, Math.max(w, ...all.slice(i).map(v => v[1]))] as const)
  return secs => {
    const above = known.find(k => k[0] >= secs), below = known.findLast(k => k[0] <= secs), rode = above && below && above !== below ? below[1] + (above[1] - below[1]) * Math.log(secs / below[0]) / Math.log(above[0] / below[0]) : above?.[1] ?? (below ? below[1] * (secs / below[0]) ** -FADE : 0)
    return Math.max(rode, ftp > 0 ? ftp * (Math.max(secs, 1200) / 3600) ** -FADE : 0)
  }
}
/** More power uphill and less downhill, as good riders do, for the same normalized power. */
const effortOn = (grade: number) => grade >= 0 ? 1 + 0.12 * Math.min(1, grade / 0.06) : Math.max(0.3, 1 + 12 * grade)

export interface Ridden { secs: number[]; watts: number[]; /** Average power over time. */ average: number; time: number }
/** The ride at this normalized power near sea level, with less power in thin air. `home` is the height the rider's power comes from. */
export function rideCourse(c: Course, power: number, b: Body, home = 0): Ridden {
  const n = c.meters.length - 1, grade = Array.from({ length: n }, (_, i) => (c.up[i + 1]! - c.up[i]!) / (c.meters[i + 1]! - c.meters[i]!)), share = grade.map((g, i) => effortOn(g) * thin((c.up[i]! + c.up[i + 1]!) / 2) / thin(home)), plain = grade.map((_, i) => thin((c.up[i]! + c.up[i + 1]!) / 2) / thin(home))
  let k = 1, dt: number[] = []
  for (let round = 0; round < 6; round++) {
    dt = share.map((s, i) => (c.meters[i + 1]! - c.meters[i]!) / speedAt(power * k * s, grade[i]!, c.up[i]!, b)); let a = 0, z = 0; for (let i = 0; i < n; i++) { a += (k * share[i]!) ** 4 * dt[i]!; z += plain[i]! ** 4 * dt[i]! }
    const off = (z / a) ** 0.25; k *= off; if (Math.abs(off - 1) < 1e-4) break
  }
  const secs = [0], watts: number[] = []; let work = 0; for (let i = 0; i < n; i++) { secs.push(secs[i]! + dt[i]!); const w = power * k * share[i]!; watts.push(w); work += w * dt[i]! } watts.push(watts.at(-1)!)
  return { secs, watts, average: work / secs[n]!, time: secs[n]! }
}
/** The time and the power go together: a longer ride has to be easier. `share` is 1 for as hard as possible. */
export function guess(c: Course, curve: (secs: number) => number, b: Body, share = 1, home = 0): Ridden & { power: number } {
  let time = 3600, out: Ridden | null = null, power = 0
  for (let i = 0; i < 24; i++) { power = curve(time) * share; out = rideCourse(c, power, b, home); if (Math.abs(out.time - time) < 1) break; time = (time + out.time) / 2 }
  return { ...out!, power }
}

/** How far up the road a rider is after so many seconds, as a share of it. */
export function shareAt(c: Course, r: Ridden, secs: number): number {
  let lo = 0, hi = r.secs.length - 1; if (secs >= r.secs[hi]!) return 1; while (hi - lo > 1) { const m = (lo + hi) >> 1; if (r.secs[m]! <= secs) lo = m; else hi = m }
  return (c.meters[lo]! + (c.meters[hi]! - c.meters[lo]!) * (secs - r.secs[lo]!) / Math.max(1e-6, r.secs[hi]! - r.secs[lo]!)) / c.meters.at(-1)!
}
/** Seconds until a rider is at a share of the road. Two riders have the same steps, so the difference is the gap between them there. */
export function secsAt(r: Ridden, share: number): number { const at = Math.min(1, Math.max(0, share)) * (r.secs.length - 1), i = Math.min(r.secs.length - 2, Math.floor(at)); return r.secs[i]! + (r.secs[i + 1]! - r.secs[i]!) * (at - i) }

// ---- the rider's own rides as a test ----
export interface Fit { cda: number; /** Rides it comes from. */ rides: number; /** How far the model is off on half of these rides, as a share of the time. */ error: number; own: boolean; /** The height the rider usually rides at. */ home: number }
interface Read { d: number[]; g: number[]; up: number[]; w: number[]; dt: number; secs: number; low: number }
function readRide(r: RideSummary): Read | null {
  const f = r.facts, w = wayOfRide(r), t = f?.trace; if (!f || !w || !t || f.secs < 2400 || !t.feet.some(Number.isFinite)) return null
  const per = Math.max(1, Math.round(t.step / FINE)), d: number[] = [], up: number[] = [], out: Read = { d: [], g: [], up: [], w: [], dt: t.step, secs: 0, low: 0 }
  if (per * FINE !== t.step) { /* The steps of the trace and the track do not meet at the same seconds, so the nearest point is used. */ }
  const far = (s: number) => w.far[Math.min(w.far.length - 1, Math.round(s / FINE))]!
  for (let i = 0; i < t.watts.length - 1; i++) { d.push(far((i + 1) * t.step) - far(i * t.step)); up.push(t.feet[i]! / 3.28084) }
  for (let i = 1; i < d.length - 1; i++) { const long = d[i - 1]! + d[i]!, g = (up[i + 1]! - up[i - 1]!) / long; if (!(d[i]! / t.step > 1) || !Number.isFinite(g) || Math.abs(g) > .2 || !Number.isFinite(t.watts[i]!)) continue; out.d.push(d[i]!); out.g.push(g); out.up.push(up[i]!); out.w.push(t.watts[i]!); out.secs += t.step }
  out.low = median(out.up); return out.secs > 1800 ? out : null
}
const timeFor = (x: Read, b: Body) => x.d.reduce((s, d, i) => s + d / speedAt(x.w[i]!, x.g[i]!, x.up[i]!, b), 0)
export function fitRider(rides: readonly RideSummary[], today: string, kg: number, kit = MODEL.kit): Fit {
  const from = isoOf(dayOf(today) - 365), read = rides.filter(r => !r.indoor && !r.race && !r.commute && r.date >= from && r.date <= today).slice(0, 40).flatMap(r => { const x = readRide(r); return x ? [x] : [] }), home = read.length ? median(read.map(x => x.low)) : 0
  const fits = read.flatMap(x => { let lo = 0.15, hi = 0.9; if (timeFor(x, { kg, kit, cda: lo }) > x.secs || timeFor(x, { kg, kit, cda: hi }) < x.secs) return []; for (let i = 0; i < 18; i++) { const m = (lo + hi) / 2; if (timeFor(x, { kg, kit, cda: m }) > x.secs) hi = m; else lo = m } return [{ x, cda: (lo + hi) / 2 }] })
  if (fits.length < 5) return { cda: MODEL.cda, rides: 0, error: MODEL.error, own: false, home }
  const cda = median(fits.map(f => f.cda)), off = read.map(x => Math.abs(timeFor(x, { kg, kit, cda }) / x.secs - 1)); return { cda, rides: read.length, error: Math.max(0.01, median(off)), own: true, home }
}
/** The likely range of the time. Even with a perfect model a good day and a bad day differ by a few percent. */
export const DAY = 0.03
export const rangeOf = (secs: number, fit: Fit): [number, number] => { const e = Math.hypot(1.5 * fit.error, DAY); return [secs * (1 - e), secs * (1 + e)] }

// ---- as a climb, for the pictures ----
const routeOf = (c: Course, r: Ridden): Route => ({ watts: r.watts, hr: c.meters.map(() => NaN), meters: c.meters, altitude: c.up, lat: c.lat, lng: c.lng, clock: r.secs.map(Math.round) })
/** The whole course as one climb. */
export function wholeClimb(c: Course, r: Ridden): Climb {
  const n = c.meters.length - 1, meters = c.meters[n]!, base = c.up[0]!, rise = Math.max(1, c.up[n]! - base), at = (q: number) => (c.up[Math.round(q * n)]! - base) / rise
  return addDetail(routeOf(c, r), { start: 0, end: n, secs: Math.round(r.time), meters, gain: climbingOf(c), watts: r.average, hr: NaN, shape: [at(.25), at(.5), at(.75)] })
}
/** The climbs along a longer course, in the order they come. */
export function climbsOn(c: Course, r: Ridden): Climb[] {
  const route = routeOf(c, r); return joinLong(route, findClimbs(route)).map(v => { const secs = r.secs[v.end]! - r.secs[v.start]!; let work = 0; for (let i = v.start; i < v.end; i++) work += r.watts[i]! * (r.secs[i + 1]! - r.secs[i]!); return addDetail(route, { ...v, secs: Math.round(secs), watts: work / secs }) })
}
