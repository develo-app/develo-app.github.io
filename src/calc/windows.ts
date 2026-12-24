// Finds the steady stretches of a ride: 3 min windows, one starting each minute, with
// steady power and a settled heart rate. The R version is submax_windows().
import { correlation, finite, mean, sd } from './stats.ts'

/** One value per second of riding. Missing values are NaN. */
export interface Stream { watts: ArrayLike<number>; hr: ArrayLike<number>; cadence?: ArrayLike<number>; temp?: ArrayLike<number>; meters?: ArrayLike<number>; altitude?: ArrayLike<number>; /** Meters a second. */ speed?: ArrayLike<number>; /** Breaths a minute. */ breaths?: ArrayLike<number>; lat?: ArrayLike<number>; lng?: ArrayLike<number>;
  /** The time of each value in seconds from the start, stops included. */
  clock?: ArrayLike<number> }

export interface Window {
  w: number; hr: number
  /** Work done from the start of the ride to the end of the window, kJ. */
  kj: number
  temp: number; seW: number; seHr: number
}
/** A window, and the ride and week it came from. Weeks are whole numbers. */
export interface RideWindow extends Window { ride: string; week: number; indoor: boolean }

export const WINDOW = { seconds: 180, step: 60, skip: 600, maxVariation: 0.35, maxDrift: 0.5, minPedaling: 0.8, minWatts: 60, minHr: 95 }

export type Reason = 'short' | 'coasting' | 'easy' | 'uneven' | 'drifting'
export interface Found { windows: Window[]; rejected: Record<Reason, number> }

/** How many independent readings a series of linked ones is worth. */
export function effectiveN(x: ArrayLike<number>) {
  const v = finite(x), n = v.length
  if (n < 10) return n
  const r = correlation(v.slice(1), v.slice(0, -1))
  if (!Number.isFinite(r) || r <= 0) return n
  const k = Math.min(r, 0.99)
  return n * (1 - k) / (1 + k)
}

export function findWindows(s: Stream, rule = WINDOW): Found {
  const rejected: Record<Reason, number> = { short: 0, coasting: 0, easy: 0, uneven: 0, drifting: 0 }, windows: Window[] = []
  const n = Math.min(s.watts.length, s.hr.length), at: number[] = [], kj = new Float64Array(n)
  let total = 0
  for (let i = 0; i < n; i++) {
    const w = s.watts[i]!
    total += Number.isFinite(w) ? w : 0; kj[i] = total / 1000
    if (i >= rule.skip && Number.isFinite(s.hr[i]!)) at.push(i)
  }
  const len = rule.seconds
  if (at.length < len * 2) { rejected.short = 1; return { windows, rejected } }

  const pick = (x: ArrayLike<number> | undefined, rows: number[]) => x ? finite(rows.map(i => x[i] ?? NaN)) : []
  for (let start = 0; start < at.length - len; start += rule.step) {
    const rows = at.slice(start, start + len), cad = pick(s.cadence, rows)
    if (cad.length && cad.filter(c => c > 50).length / cad.length < rule.minPedaling) { rejected.coasting++; continue }
    const w = rows.map(i => Number.isFinite(s.watts[i]!) ? s.watts[i]! : 0), hr = rows.map(i => s.hr[i]!)
    const mw = mean(w), mh = mean(hr)
    if (mw < rule.minWatts || mh < rule.minHr) { rejected.easy++; continue }
    if (sd(w) / mw > rule.maxVariation) { rejected.uneven++; continue }
    const mt = mean(rows); let sxy = 0, sxx = 0
    for (let i = 0; i < len; i++) { const d = rows[i]! - mt; sxy += d * (hr[i]! - mh); sxx += d * d }
    if (Math.abs(sxy / sxx * 60) > rule.maxDrift) { rejected.drifting++; continue }
    const temp = pick(s.temp, rows)
    windows.push({ w: mw, hr: mh, kj: kj[rows[len - 1]!]!, temp: temp.length ? mean(temp) : NaN,
      seW: sd(w) / Math.sqrt(effectiveN(w)), seHr: sd(hr) / Math.sqrt(Math.max(effectiveN(hr), 1)) })
  }
  return { windows, rejected }
}
