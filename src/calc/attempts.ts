// All attempts at every climb. The climbs a ride was noticed on come first. Then the way of each ride is searched for passes that were not noticed.
import { mostlySame, passesOver, placesOn, attemptOf, feetIndex, wayOf } from './track.ts'
import { shareGates } from './fair.ts'
import type { Climb } from './climbs.ts'
import type { RideSummary } from './evaluate.ts'
import { unpack } from './lines.ts'
import { median } from './stats.ts'

export interface Attempt { readonly id: string; ride: RideSummary; climb: Climb }
export interface Found { climb: Climb; indoor: boolean; times: Attempt[]; /** Links to climbs that turned out to be this one. */ also?: string[] }
const traceOf = (r: RideSummary) => r.facts?.trace ?? r.basics?.trace
const powers = new WeakMap<object, number[]>(), powerOf = (r: RideSummary) => { const t = r.facts?.trace; if (!t?.fine) return []; let v = powers.get(t); if (!v) powers.set(t, v = unpack(t.fine)); return v }

/** The share of its rise that the middle one of all rides has to show, when there are at least three. In a check with 1,404 rides, real climbs had 0.77 to 0.99 and flat roads up to 0.33. */
export const REAL = 0.5
/** `keep` says which climbs carry a name from the rider, so that a name is never lost to a climb without one. */
export function allAttempts<R extends Found>(roads: R[], rides: readonly RideSummary[], keep: (c: Climb) => boolean = () => false): R[] {
  for (const r of roads) shareGates(r.times.map(t => t.climb))
  const known = roads.filter(r => (r.climb.detail?.road.length ?? 0) >= 20), places = known.map(r => placesOn(r.climb)), near = feetIndex(places.map(p => p[0]!)), before = new Map(roads.map(r => [r, r.times.length]))
  for (const ride of rides) {
    const t = traceOf(ride); if (!t?.track) continue
    const way = wayOf(t.track)
    for (const [k, from] of near(way)) {
      const r = known[k]!; if (r.indoor !== ride.indoor) continue
      for (const pass of passesOver(way, places[k]!, r.climb.meters, from)) {
        const climb = attemptOf(r.climb, pass, way, powerOf(ride), t.hr, t.step), mid = (climb.start + climb.end) / 2
        if (climb.secs > 0 && !r.times.some(v => v.ride === ride && v.climb.start <= mid && v.climb.end >= mid)) r.times.push({ id: `${ride.id}-${climb.start}`, ride, climb })
      }
    }
  }
  // An elevation sensor can drift while the rider stands still, and a flat road then looks like a climb. Other rides over the same road tell.
  const rise = (t: Attempt) => { const q = traceOf(t.ride); if (!q || q.feet.length < 2) return NaN; const at = (s: number) => { const v = s / q.step - .5, i = Math.max(0, Math.min(q.feet.length - 2, Math.floor(v))), f = Math.max(0, Math.min(1, v - i)); return (q.feet[i]! + (q.feet[i + 1]! - q.feet[i]!) * f) / 3.28084 }; return at(t.climb.end) - at(t.climb.start) }
  const flat = (r: R) => { const v = r.times.map(rise).filter(Number.isFinite); return v.length >= 3 && median(v) < REAL * r.climb.gain && !keep(r.climb) }
  // Two climbs that are mostly the same road become one. The one the rider named stays, then the one with more attempts.
  const drift = new Set(known.filter(flat)), order = known.filter(r => !drift.has(r)).sort((a, b) => Number(keep(b.climb)) - Number(keep(a.climb)) || b.times.length - a.times.length || b.climb.meters - a.climb.meters), gone = new Set<R>()
  order.forEach((a, i) => { if (gone.has(a)) return; for (const b of order.slice(i + 1)) if (!gone.has(b) && a.indoor === b.indoor && !(keep(a.climb) && keep(b.climb)) && mostlySame(a.climb, b.climb)) {
    // An attempt that covers only the other version, because it began or ended elsewhere, would be lost. Then both stay.
    if (!b.times.every(t => a.times.some(v => v.ride === t.ride && v.climb.start <= t.climb.end && v.climb.end >= t.climb.start))) continue
    gone.add(b); (a.also ??= []).push(...b.times.map(t => t.id), ...(b.also ?? []))
  } })
  const rank = new Map(rides.map((r, i) => [r, i])), left = roads.filter(r => !gone.has(r) && !drift.has(r)); for (const r of left) if (r.times.length !== before.get(r)) r.times.sort((a, b) => rank.get(a.ride)! - rank.get(b.ride)! || b.climb.start - a.climb.start)
  return left
}
