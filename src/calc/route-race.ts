// Several rides of one route side by side: when each of them passed every place along the way, and what lay between them there.
import type { RideSummary } from './evaluate.ts'
import { FINE } from './lines.ts'
import { movingOf, wayOfRide } from './routes.ts'
import type { Way } from './track.ts'

export const ALONG = { /** Meters between two places that are compared. */ every: 150, most: 400, least: 40, /** A ride that is farther than this from a place, in meters, was not there. */ near: 130,
  /** How far along a ride a place is looked for, in meters and as a share of its length, before and after where it should be. */ reach: 400, share: 0.05,
  /** Meters in five seconds that nobody rides. After a hole in the positions, the kept track catches up in such steps. */ jump: 150,
  /** Meters aside that a meter too early or too late counts for. It keeps the way out apart from the way back on the same road. */ off: 0.06 }
const DEGREE = 111195
/** The seconds of riding after which each place of `lead` was passed, from zero to the time of the whole ride. */
function passed(lead: Way, places: readonly number[], other: Way, whole: number): number[] {
  const n = other.lat.length - 1, long = lead.far.at(-1)!, ratio = other.far.at(-1)! / long, reach = ALONG.reach + ALONG.share * other.far.at(-1)!, out: number[] = [0]; let from = 0, where = 0, l = 0
  for (let p = 1; p < places.length - 1; p++) {
    while (l < lead.far.length - 1 && (lead.far[l]! < places[p]! || Number.isNaN(lead.lat[l]!))) l++
    const lat = lead.lat[l]!, lng = lead.lng[l]!, k = Math.cos(lat * Math.PI / 180), hope = where + (places[p]! - places[p - 1]!) * ratio; let best = Infinity, spot = NaN, aside = Infinity
    for (let i = Math.floor(from); i < n && other.far[i]! <= hope + reach; i++) {
      const a = other.lat[i]!, c = other.lat[i + 1]!; if (Number.isNaN(a) || Number.isNaN(c) || other.far[i + 1]! - other.far[i]! > ALONG.jump) continue
      const ex = (other.lng[i + 1]! - other.lng[i]!) * k, ey = c - a, px = (lng - other.lng[i]!) * k, py = lat - a, f = Math.max(0, Math.min(1, (px * ex + py * ey) / (ex * ex + ey * ey || 1))); if (i + f < from) continue
      const gone = Math.hypot(px - ex * f, py - ey * f) * DEGREE, cost = gone + ALONG.off * Math.abs(other.far[i]! + (other.far[i + 1]! - other.far[i]!) * f - hope); if (cost < best) { best = cost; spot = i + f; aside = gone }
    }
    if (aside <= ALONG.near) { from = spot; const i = Math.floor(spot); where = other.far[i]! + ((other.far[i + 1] ?? other.far[i]!) - other.far[i]!) * (spot - i); out.push(Math.min(whole, spot * FINE)) } else { where = hope; out.push(NaN) }
  }
  out.push(whole)
  // Places that a ride missed get the time in between.
  for (let i = 1; i < out.length; i++) if (Number.isNaN(out[i]!)) { let j = i; while (Number.isNaN(out[j]!)) j++; for (let m = i; m < j; m++) out[m] = out[i - 1]! + (out[j]! - out[i - 1]!) * (m - i + 1) / (j - i + 1) }
  return out
}
export interface Race { rides: RideSummary[]; ways: Way[]; /** Meters from the start of the route at each place. */ places: number[]; /** For each ride, the seconds of riding to each place. */ times: number[][]; /** The index of the ride with the shortest time. */ best: number; /** The longest time. */ last: number }
/** The rides on the roads of the fastest one. Rides without positions are left out. */
export function raceOf(all: readonly RideSummary[]): Race | null {
  const found = all.flatMap(ride => { const way = wayOfRide(ride); return way && (way.far.at(-1) ?? 0) > 0 ? [{ ride, way }] : [] }); if (!found.length) return null
  const whole = found.map(v => movingOf(v.ride)), best = whole.indexOf(Math.min(...whole)), lead = found[best]!.way, long = lead.far.at(-1)!, n = Math.max(ALONG.least, Math.min(ALONG.most, Math.round(long / ALONG.every))), places = Array.from({ length: n + 1 }, (_, i) => long * i / n)
  return { rides: found.map(v => v.ride), ways: found.map(v => v.way), places, times: found.map((v, i) => passed(lead, places, v.way, whole[i]!)), best, last: Math.max(...whole) }
}
/** How far along the places a ride is after some seconds, as a number of places with a part of the next one. */
export function placeOf(times: readonly number[], second: number): number {
  let lo = 0, hi = times.length - 1; if (second >= times[hi]!) return hi; if (second <= 0) return 0
  while (hi - lo > 1) { const mid = (lo + hi) >> 1; if (times[mid]! <= second) lo = mid; else hi = mid }
  return lo + (second - times[lo]!) / (times[hi]! - times[lo]! || 1)
}
export function timeAt(times: readonly number[], place: number): number { const i = Math.min(times.length - 2, Math.max(0, Math.floor(place))); return times[i]! + (times[i + 1]! - times[i]!) * (place - i) }
/** The order on the road after some seconds, with the seconds since the first one was at the place where each ride is now. A ride that has finished keeps its gap at the finish. */
export function standing(race: Race, second: number): { index: number; place: number; behind: number }[] {
  const end = race.places.length - 1, all = race.times.map((t, index) => ({ index, place: placeOf(t, second), done: t[end]! })), first = all.reduce((a, b) => b.place > a.place || b.place === a.place && b.done < a.done ? b : a)
  // What counts is how long ago the first ride was at this place. That is known now, and does not depend on what comes later.
  return all.map(v => ({ index: v.index, place: v.place, behind: Math.max(0, Math.min(second, v.done) - timeAt(race.times[first.index]!, v.place)) })).sort((a, b) => b.place - a.place || a.behind - b.behind)
}
/** Seconds each ride took on even parts of the route. */
export function partsOf(race: Race, parts: number): number[][] { const n = race.places.length - 1; return race.times.map(t => Array.from({ length: parts }, (_, i) => timeAt(t, n * (i + 1) / parts) - timeAt(t, n * i / parts))) }
