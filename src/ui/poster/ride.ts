// What a poster needs from Develo: which climbs can have one, the line of the road, and the rider's numbers along it.
import type { Climb, Point } from '../../calc/climbs.ts'
import { FINE, unpack } from '../../calc/lines.ts'
import { timedClimb, worldOf } from '../../calc/places.ts'
import type { Road } from '../state.ts'
import ALPE from './alpe-road.json' with { type: 'json' }
import { even, type Line } from './land.ts'

export type Time = Road['times'][number]
/** The worlds of Zwift whose positions are those of the real roads. The others lie in the sea. */
const REAL_WORLDS = new Set(['Innsbruck'])
const isAlpe = (c: Climb) => timedClimb(c) === 'Alpe du Zwift'
/** Whether there is real land to draw this climb on. */
export function canPoster(r: Pick<Road, 'climb' | 'indoor'>): boolean {
  const c = r.climb; if ((c.detail?.road.length ?? 0) < 20) return false
  return !r.indoor || isAlpe(c) || REAL_WORLDS.has(worldOf(c.detail!.from) ?? '')
}
/** The climb to begin with: the one with the most climbing. */
export const firstFor = <T extends Pick<Road, 'climb' | 'indoor'>>(roads: readonly T[]): T | undefined => roads.filter(canPoster).sort((a, b) => b.climb.gain - a.climb.gain)[0]

// Alpe du Zwift copies the road up Alpe d'Huez turn by turn. These numbers lay the one on the other, in meters from this place, y to the south.
const COPY = { lat: -11.685740, lng: 166.923698, a: -.4521716, b: -.8874629, c: .8874629, d: -.4521716, x: -1257.88, y: 1796.38 }, FRANCE: Point = [45.079205, 6.054558], DEG = 111195
/** The place in France of a place on Alpe du Zwift. */
export function inFrance([lat, lng]: Point): Point {
  const e = (lng - COPY.lng) * DEG * Math.cos(COPY.lat * Math.PI / 180), s = -(lat - COPY.lat) * DEG, x = COPY.a * e + COPY.b * s + COPY.x, y = COPY.c * e + COPY.d * s + COPY.y
  // They were measured on the French grid, whose north is turned a little from true north there.
  const t = 2.2093 * Math.PI / 180, east = x * Math.cos(t) - y * Math.sin(t), north = -x * Math.sin(t) - y * Math.cos(t); return [FRANCE[0] + north / DEG, FRANCE[1] + east / (DEG * Math.cos(FRANCE[0] * Math.PI / 180))]
}
/** The road of a climb, foot first. A ride on Alpe du Zwift gets the real road, up to where the ride ended. */
export function lineOf(c: Climb): Line & { copied: boolean } {
  const road = c.detail!.road; if (!isAlpe(c)) return { at: road, gain: c.gain, copied: false }
  const end = inFrance(c.detail!.to ?? [road.at(-1)![0], road.at(-1)![1]]), all = ALPE as unknown as Point[], k = Math.cos(end[0] * Math.PI / 180); let best = all.length - 1, d = Infinity
  all.forEach((p, i) => { const q = Math.hypot(p[0] - end[0], (p[1] - end[1]) * k); if (i > all.length / 2 && q < d) { d = q; best = i } }); return { at: all.slice(0, best + 1), gain: c.gain, copied: true }
}

/** The numbers of one ride at `n` even steps along the road. Null for what the ride did not record. */
export interface Along { secs: number[]; power: number[] | null; hr: number[] | null; speed: number[] | null }
const smooth = (v: readonly number[], half: number) => v.map((_, i) => { let a = 0, b = 0; for (let j = Math.max(0, i - half); j <= Math.min(v.length - 1, i + half); j++) if (Number.isFinite(v[j]!)) { a += v[j]!; b++ } return b ? a / b : NaN })
const most = (v: readonly number[]) => v.filter(Number.isFinite).length >= v.length * .6
export function along(t: Time, n: number): Along {
  const c = t.climb, d = c.detail!, last = d.secs.length - 1, places = d.secs.map((_, i) => i / last), spread = (v: readonly number[]) => even(places, [...v], 1 / (n - 1), n), secs = spread(d.secs), fine = t.ride.facts?.trace.fine
  let power: number[] | null = most(d.watts) && d.watts.some(v => v > 0) ? d.watts : null
  if (fine && power) {
    // Five-second power, over 30 seconds. The recording can hold stops, so its own seconds are used.
    const w = smooth(unpack(fine), Math.round(15 / FINE)), whole = Math.max(1, d.secs[last]!), got = secs.map(s => w[Math.min(w.length - 1, Math.round((c.start + s / whole * (c.end - c.start)) / FINE))]!)
    power = most(got) ? got.map(v => Number.isFinite(v) ? v : 0) : spread(power)
  } else if (power) power = spread(power)
  const hr = most(d.hr) && d.hr.some(v => v > 0) ? spread(smooth(d.hr, 0)) : null, pace = d.secs.map((_, i) => { const a = Math.max(0, i - 2), b = Math.min(last, i + 2), s = d.secs[b]! - d.secs[a]!; return s > 0 ? (b - a) / last * c.meters / s : NaN })
  return { secs, power, hr, speed: most(pace) ? spread(pace) : null }
}
/** Numbers from 0 to 1 for colors and heights, with the numbers at both ends. The lowest and highest few percent share the end colors. */
export function scaled(v: readonly number[], least: number, from?: number): { lo: number; hi: number; v: number[] } {
  const q = v.filter(Number.isFinite).sort((a, b) => a - b); let lo = from ?? q[Math.floor(q.length * .04)]!, hi = q[Math.min(q.length - 1, Math.floor(q.length * .96))]!
  if (hi - lo < least) { const mid = (lo + hi) / 2; lo = from ?? mid - least / 2; hi = lo + least }
  return { lo, hi, v: v.map(x => Math.min(1, Math.max(0, ((Number.isFinite(x) ? x : lo) - lo) / (hi - lo)))) }
}
