// Names for climbs. A climb in Zwift gets a name only when its world, length, and height all
// fit one timed climb on Zwift Insider's list (zwiftinsider.com/koms, read December 2026), and only
// above 90 m, because many small hills are alike. Anything else is left for the rider to name.
import { apart, elapsed, type Climb, type Point, type Route } from './climbs.ts'
import { average, finite, mean, sum } from './stats.ts'

const WORLDS: [name: string, lat: number, lng: number][] = [
  ['Watopia', -11.65, 166.94], ['Richmond', 37.55, -77.45], ['London', 51.5, -0.12], ['New York', 40.75, -73.98], ['Innsbruck', 47.24, 11.41], ['Yorkshire', 54, -1.54],
  ['Makuri Islands', -10.77, 165.84], ['France', -21.71, 166.18], ['Paris', 48.87, 2.31], ['Scotland', 55.65, -5.25],
]
const TIMED: [name: string, world: string, meters: number, gain: number][] = [
  ['Ventoux', 'France', 19000, 1481], ['Alpe du Zwift', 'Watopia', 12200, 1036], ['Epic KOM', 'Watopia', 9500, 415.7], ['Epic KOM Reverse', 'Watopia', 6300, 402.6], ['Innsbruck KOM', 'Innsbruck', 7400, 399.9],
  ['Innsbruck KOM Reverse', 'Innsbruck', 5800, 396.8], ['The Grade', 'Watopia', 3520, 305], ['Keith Hill', 'London', 4300, 225.2], ['Radio Tower', 'Watopia', 1160, 150], ['Box Hill', 'London', 3000, 134.7], ['Leith Hill', 'London', 1900, 132.6],
  ['Volcano KOM', 'Watopia', 3800, 128.6], ['Fox Hill', 'London', 2400, 120.7], ['Petit KOM', 'France', 2700, 105.2], ['Temple KOM', 'Makuri Islands', 2500, 99.4], ['Itza KOM', 'Watopia', 3750, 95],
]

/** The Zwift world a place is in, or null. Only meaningful for indoor rides. */
export const worldOf = (p: Point | null | undefined) => p ? WORLDS.find(w => apart(p, [w[1], w[2]]) < 25000)?.[0] ?? null : null

export function timedClimb(c: Climb): string | null {
  const world = worldOf(c.detail?.from); if (!world) return null
  const fits = TIMED.filter(t => t[1] === world && Math.abs(c.meters / t[2] - 1) <= 0.1 && Math.abs(c.gain / t[3] - 1) <= 0.1)
  return fits.length === 1 ? fits[0]![0] : null
}

const at = (r: Route, i: number): Point | null => Number.isFinite(r.lat?.[i]) && Number.isFinite(r.lng?.[i]) ? [r.lat![i]!, r.lng![i]!] : null
/**
 * Puts a timed climb back together when dips along the way split it, as on Epic KOM. Neighboring climbs
 * are joined only when, from the first foot to the last top, the length and the total height fit one
 * timed climb in that world.
 */
export function joinTimed(r: Route, climbs: readonly Climb[]): Climb[] {
  const out: Climb[] = []
  for (let i = 0; i < climbs.length; i++) {
    const a = climbs[i]!, world = worldOf(at(r, a.start)); let end = i
    if (world) for (let j = i + 1; j < Math.min(climbs.length, i + 6); j++) {
      const meters = r.meters[climbs[j]!.end]! - r.meters[a.start]!, gain = sum(climbs.slice(i, j + 1).map(c => c.gain))
      if (TIMED.filter(t => t[1] === world && Math.abs(meters / t[2] - 1) <= 0.05 && Math.abs(gain / t[3] - 1) <= 0.08).length === 1) end = j
    }
    if (end === i) { out.push(a); continue }
    const z = climbs[end]!, rows = Array.from({ length: z.end - a.start + 1 }, (_, k) => a.start + k), low = r.altitude[a.start]!, rise = r.altitude[z.end]! - low, length = r.meters[z.end]! - r.meters[a.start]!
    const share = (k: number) => { const n = rows.find(v => r.meters[v]! - r.meters[a.start]! >= k * length)!; return (r.altitude[n]! - low) / rise }
    out.push({ start: a.start, end: z.end, secs: elapsed(r, a.start, z.end), meters: length, gain: sum(climbs.slice(i, end + 1).map(c => c.gain)), watts: mean(rows.map(v => finite([r.watts[v]!])[0] ?? 0)), hr: average(rows.map(v => r.hr[v]!)), shape: [share(0.25), share(0.5), share(0.75)] })
    i = end
  }
  return out
}

/** How far a climb is from the timed climb it is named after, as a share of length and height together. */
export function timedMiss(c: Climb) {
  const t = TIMED.find(v => v[0] === timedClimb(c)); return t ? Math.abs(c.meters / t[2] - 1) + Math.abs(c.gain / t[3] - 1) : Infinity
}
