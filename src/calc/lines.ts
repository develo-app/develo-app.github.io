// Extra lines for the picture of a ride: cadence, speed, steepness, temperature, and breathing.
import type { Stream } from './windows.ts'
import { average, finite, interpolate, rollingMean } from './stats.ts'

export const LINES = ['cadence', 'speed', 'steepness', 'temperature', 'breathing'] as const
export type Line = typeof LINES[number]
/** One value per step of the trace, packed. Speed, steepness, and breathing are in tenths. */
export type Extra = Partial<Record<Line, string>>
const PER: Record<Line, number> = { cadence: 1, speed: 10, steepness: 10, temperature: 1, breathing: 10 }

// Two characters hold one whole number from -400 to 7880, and two spaces a missing one. As text a ride stays small
// and is only taken apart when it is opened. The characters are those that JSON keeps as they are.
const MARKS = Array.from({ length: 92 }, (_, i) => String.fromCharCode(35 + i)).filter(c => c !== '\\'), BASE = MARKS.length, LOW = 400, VALUE = new Map(MARKS.map((c, i) => [c, i]))
export const pack = (x: ArrayLike<number>, per = 1) => Array.from(x, v => { if (!Number.isFinite(v)) return '  '; const u = Math.min(BASE * BASE - 1, Math.max(0, Math.round(v * per) + LOW)); return MARKS[Math.floor(u / BASE)]! + MARKS[u % BASE]! }).join('')
export const unpack = (text: string, per = 1) => Array.from({ length: text.length >> 1 }, (_, i) => text[2 * i] === ' ' ? NaN : (VALUE.get(text[2 * i]!)! * BASE + VALUE.get(text[2 * i + 1]!)! - LOW) / per)
/** The values of one line, with NaN where nothing is known, or null when the ride does not have it. */
export function readLine(more: Extra | undefined, line: Line): number[] | null { const text = more?.[line]; return text ? unpack(text, PER[line]) : null }

/** Seconds in each step of the power kept for drawing, short enough for intervals of 15 seconds. */
export const FINE = 5
export const finePower = (w: ArrayLike<number>) => pack(Array.from({ length: Math.ceil(w.length / FINE) }, (_, i) => average(Array.from({ length: Math.min(FINE, w.length - i * FINE) }, (_, j) => w[i * FINE + j]!))))

/** Seconds at each whole watt from zero up, as text with commas and nothing for none. Time in any zone can be counted from it exactly, for any threshold. */
export function spreadOf(w: ArrayLike<number>): string {
  const out: number[] = []; for (let i = 0; i < w.length; i++) { const k = Math.max(0, Math.round(w[i]!)); out[k] = (out[k] ?? 0) + 1 } return Array.from(out, v => v ?? '').join(',')
}
/** The share of the time under each of the limits, given in watts from low to high, the last of them without end. */
export function sharesOf(spread: string, limits: number[]): number[] {
  const out = limits.map(() => 0); let all = 0; spread.split(',').forEach((v, w) => { const n = Number(v); if (n) { out[limits.findIndex(k => w < k)]! += n; all += n } }); return out.map(v => v / all)
}

// Anything outside these is a fault of the sensor. A cadence of zero is time without pedaling.
const inside = (lo: number, hi: number) => (v: number) => v >= lo && v <= hi ? v : NaN
const CADENCE = inside(10, 200), SPEED = inside(0, 70), STEEP = inside(-35, 35), WARMTH = inside(-40, 140), BREATHS = inside(5, 80)

/** Steepness in percent along each step, from heights smoothed over 100 m as for the climbs, and never read over less than 100 m. */
function steepness(meters: ArrayLike<number>, altitude: ArrayLike<number>, step: number, count: number): number[] {
  const n = Math.min(meters.length, altitude.length), x: number[] = [], y: number[] = []
  for (let i = 0; i < n; i++) if (Number.isFinite(altitude[i]!) && meters[i]! > (x.at(-1) ?? -Infinity)) { x.push(meters[i]!); y.push(altitude[i]!) }
  const length = x.length < 10 ? 0 : x.at(-1)! - x[0]!; if (length < 250) return new Array(count).fill(NaN)
  const raw = Array.from({ length: Math.floor(length / 10) + 1 }, (_, i) => interpolate(x, y, x[0]! + i * 10)), flat = Array.from(rollingMean(raw, 11, 'center'), (v, i) => Number.isNaN(v) ? raw[i]! : v), top = flat.length - 1
  const at = (m: number) => { const k = Math.max(0, Math.min(top, (m - x[0]!) / 10)), i = Math.min(top - 1, Math.floor(k)); return flat[i]! + (flat[i + 1]! - flat[i]!) * (k - i) }
  return Array.from({ length: count }, (_, i) => {
    const d = finite(Array.from({ length: Math.min(step, n - i * step) }, (_, j) => meters[i * step + j]!)); if (!d.length) return NaN
    const mid = (d[0]! + d.at(-1)!) / 2, a = Math.max(x[0]!, Math.min(d[0]!, mid - 50)), b = Math.min(x.at(-1)!, Math.max(d.at(-1)!, mid + 50))
    return b - a < 50 ? NaN : STEEP(100 * (at(b) - at(a)) / (b - a))
  })
}

/** Every line this ride has, in steps of `step` seconds over `n` seconds. Nothing at all when it has none. */
export function extraOf(s: Stream, n: number, step: number): { more?: Extra } {
  const count = Math.ceil(n / step), more: Extra = {}
  const cells = (x: ArrayLike<number> | undefined, clean: (v: number) => number, least = 0) => !x?.length ? [] : Array.from({ length: count }, (_, i) => {
    const size = Math.min(step, n - i * step), v = finite(Array.from({ length: size }, (_, j) => clean(x[i * step + j] ?? NaN))); return v.length && v.length >= least * size ? average(v) : NaN
  })
  // Recorded speed where there is one, and otherwise the distance covered from second to second.
  const speed = s.speed?.length ? s.speed : s.meters && Array.from(s.meters, (v, i) => i ? v - s.meters![i - 1]! : NaN)
  const add = (line: Line, x: number[]) => { if (x.filter(Number.isFinite).length >= 3) more[line] = pack(x, PER[line]) }
  // A step counts as pedaling when at least a third of it was.
  add('cadence', cells(s.cadence, CADENCE, 1 / 3)); add('speed', cells(speed, v => SPEED(v * 2.236936)))
  if (s.meters && s.altitude) add('steepness', steepness(s.meters, s.altitude, step, count))
  add('temperature', cells(s.temp, v => WARMTH(v * 1.8 + 32))); add('breathing', cells(s.breaths, BREATHS))
  return Object.keys(more).length ? { more } : {}
}
