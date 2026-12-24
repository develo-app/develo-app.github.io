// Some devices save a point only when something changes, every few seconds. The calculations
// count one value as one second, so such a ride is filled in to one value per second first.
import { median } from './stats.ts'
import type { Stream } from './windows.ts'

/** Longer gaps than this are stops, and are left out as they are in rides saved every second. */
const STOP = 30

/** `time` is the recorded second of each value. A ride already saved every second comes back unchanged. */
export function everySecond(s: Stream, time: ArrayLike<number> | undefined): Stream {
  const n = time?.length ?? 0; if (!time || n < 3) return s
  const clock = Array.from(time, t => t - time[0]!)
  const gaps = Array.from({ length: n - 1 }, (_, i) => time[i + 1]! - time[i]!), moving = gaps.filter(g => g > 0 && g <= STOP)
  if (!moving.length || median(moving) <= 1 && moving.filter(g => g > 1).length < 0.1 * moving.length) return { ...s, clock }
  // Where each new second falls between two recorded points.
  const from: number[] = [], share: number[] = []
  gaps.forEach((g, i) => { const steps = g > STOP || !(g > 0) ? (g > STOP ? 1 : 0) : Math.round(g); for (let k = 0; k < steps; k++) { from.push(i); share.push(k / steps) } })
  from.push(n - 1); share.push(0)
  const fill = (x: ArrayLike<number> | undefined) => !x?.length ? x : from.map((i, k) => { const a = x[i]!, b = x[Math.min(i + 1, n - 1)]!, f = share[k]!; return f === 0 || !Number.isFinite(b) ? a : a + (b - a) * f })
  return { watts: fill(s.watts)!, hr: fill(s.hr)!, cadence: fill(s.cadence), temp: fill(s.temp), meters: fill(s.meters), altitude: fill(s.altitude), speed: fill(s.speed), breaths: fill(s.breaths), lat: fill(s.lat), lng: fill(s.lng), clock: fill(clock) }
}
