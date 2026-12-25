// What a ride's page shows, worked out once when the ride is read.
import { addDetail, findClimbs, joinLong, terrainOf, type Climb, type Terrain } from './climbs.ts'
import { enduranceTrace } from './endurance.ts'
import { extraOf, finePower, pack, spreadOf, type Extra } from './lines.ts'
import { joinTimed } from './places.ts'
import { trackOf, type Track } from './track.ts'
import { average, finite, mean, roundEven } from './stats.ts'
import type { Stream } from './windows.ts'
import { findWorkout, type Workout } from './workouts.ts'

export const EFFORTS = [5, 15, 60, 300, 600, 1200, 2400, 3600]
export interface Effort { secs: number; watts: number; start: number }
/** The ride in steps of `step` seconds, for drawing. These are averages over up to a minute and more, so numbers must not be worked out from them. */
export interface Trace {
  /** Paired power and heart-rate averages for complete 30-second bins. */
  endurance?: string
  step: number; watts: number[]; hr: number[]; feet: number[]; /** Only the lines this ride has. */ more?: Extra; /** Power every 5 seconds, packed. */ fine?: string; /** Power of every second, packed. Only for workouts with repeats of up to 90 seconds. */ sharp?: string; /** The highest recorded point, in feet. */ high?: number; /** Where the ride went. */ track?: Track }
export interface Facts { secs: number; /** Seconds with 30 s power above the threshold passed in. */ above: number; watts: number; np: number; hr: number; kj: number; miles: number; efforts: Effort[]; sprintBests?: Effort[]; workout: Workout | null; climbs: Climb[]; terrain: Terrain[]; trace: Trace; /** Seconds at each watt, see spreadOf(). */ spread?: string; /** Best 5 minutes after much work; `kj` is the work done before it. Null when the ride was too short, or the threshold is not known. */ late: Late | null }
export interface Late { watts: number; start: number; kj: number }
/** Work that has to come first: 4 kJ for each watt of threshold power, to the nearest 50 kJ. */
export const LATE = { kjPerWatt: 4, secs: 300 }
export const lateKj = (ftp: number) => Math.round(LATE.kjPerWatt * ftp / 50) * 50

export function bestEfforts(watts: ArrayLike<number>, lengths = EFFORTS): Effort[] {
  const n = watts.length, sum = new Float64Array(n + 1)
  for (let i = 0; i < n; i++) sum[i + 1] = sum[i]! + (Number.isFinite(watts[i]!) ? watts[i]! : 0)
  return lengths.filter(s => s <= n).map(secs => {
    let best = -1, start = 0
    for (let i = 0; i + secs <= n; i++) { const v = sum[i + secs]! - sum[i]!; if (v > best) { best = v; start = i } }
    return { secs, watts: best / secs, start }
  })
}

/** Best 5 minutes that starts once `after` kJ of work is done. The R version is late_effort(). */
export function lateEffort(w: ArrayLike<number>, after: number): Late | null {
  let work = 0, from = 0
  while (from < w.length) { work += w[from]!; if (work / 1000 >= after) break; from++ }
  if (!(after > 0) || w.length - from < LATE.secs) return null
  const { watts, start } = bestEfforts(Array.prototype.slice.call(w, from) as number[], [LATE.secs])[0]!
  let before = 0; for (let i = 0; i < from + start; i++) before += w[i]!
  return { watts, start: from + start, kj: roundEven(before / 1000) }
}

/** Normalized power: the average of 30 s power, with hard stretches counting for more. */
export function normalizedPower(w: ArrayLike<number>) {
  let run = 0, total = 0
  for (let i = 0; i < w.length; i++) { run += w[i]!; if (i >= 30) run -= w[i - 30]!; total += (run / Math.min(i + 1, 30)) ** 4 }
  return (total / w.length) ** 0.25
}

/** What can still be shown of a ride without power. */
export interface Basics { secs: number; hr: number; miles: number; climbs: Climb[]; trace: Trace }
type Read = Stream & { indoor?: boolean }
function roadOf(s: Read, watts: ArrayLike<number>) {
  const n = watts.length, step = Math.max(5, Math.ceil(n / 260)), none = new Float64Array(n).fill(NaN), route = { watts, hr: s.hr, meters: s.meters ?? none, altitude: s.altitude ?? none, lat: s.lat, lng: s.lng, clock: s.clock }
  const way = trackOf(s.lat, s.lng, s.clock), climbs = (s.indoor ? joinTimed(route, findClimbs(route)) : joinLong(route, findClimbs(route))).map(c => addDetail(route, c)), far = finite(route.meters), top = finite(route.altitude).reduce((a, v) => Math.max(a, v), -Infinity)
  const thin = (x: ArrayLike<number>, k = 1) => Array.from({ length: Math.ceil(n / step) }, (_, i) => { const v = average(Array.from({ length: Math.min(step, n - i * step) }, (_, j) => x[i * step + j]!)); return Math.round(v * k) })
  return { route, climbs, miles: far.length ? (far.at(-1)! - far[0]!) / 1609.344 : NaN, trace: { step, watts: thin(watts), hr: thin(s.hr), feet: thin(route.altitude, 3.28084), ...(Number.isFinite(top) ? { high: Math.round(top * 3.28084) } : {}), ...extraOf(s, n, step), ...(way ? { track: way } : {}) } }
}
export function basicsOf(s: Read): Basics {
  const n = Math.max(s.hr.length, s.meters?.length ?? 0, s.altitude?.length ?? 0), hr = Array.from({ length: n }, (_, i) => s.hr[i] ?? NaN), { climbs, miles, trace } = roadOf({ ...s, hr }, new Float64Array(n).fill(NaN))
  return { secs: n, hr: average(hr), miles, climbs, trace }
}

/** A ride with this many seconds above threshold counts as a hard day, as in the R version. */
export const HARD_SECS = 600
function secondsAbove(w: ArrayLike<number>, ftp: number) {
  let run = 0, n = 0
  for (let i = 0; i < w.length; i++) { run += w[i]!; if (i >= 30) run -= w[i - 30]!; if (i >= 29 && run / 30 > ftp) n++ }
  return n
}

export function factsOf(s: Read, ftp: number): Facts {
  const w = Float64Array.from(s.watts, v => Number.isFinite(v) ? v : 0), n = w.length, { route, climbs, miles, trace } = roadOf(s, w)
  const workout = findWorkout(w, s.hr, ftp), brief = workout?.blocks.some(b => b.reps > 1 || b.secs <= 90)
  return { secs: n, above: ftp > 0 ? secondsAbove(w, ftp) : 0, watts: mean(w), np: normalizedPower(w), hr: average(s.hr), kj: mean(w) * n / 1000, miles, efforts: bestEfforts(w), sprintBests: bestEfforts(w, [6, 10, 20, 30]), workout, climbs, terrain: terrainOf(route, climbs), trace: { ...trace, fine: finePower(w), ...(!workout && n >= 1800 ? { endurance: enduranceTrace(s) } : {}), ...(brief ? { sharp: pack(w) } : {}) }, spread: spreadOf(w), late: lateEffort(w, lateKj(ftp)) }
}
