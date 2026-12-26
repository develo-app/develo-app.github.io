// Climbs whose best time may fall now. The rider's power on the best attempt is compared with power they have held lately for at least
// as long, so nothing rests on an estimate of FTP. The time comes from the same model as "Try pacing" on the climb page.
import { paceClimb, pacingBounds } from './climb-pacing.ts'
import type { Climb } from './climbs.ts'
import type { RideSummary } from './evaluate.ts'
import type { Equipment } from './fitness-profile.ts'
import { dayOf, isoOf } from './plan.ts'

/** `days` is what counts as lately. The power has to be higher by `share` and by `watts`, because meters differ a little from day to day. */
export const BEAT = { days: 42, share: 1.02, watts: 3 }
interface Attempt { readonly id: string; ride: RideSummary; climb: Climb }
export interface Beatable {
  /** The attempt to beat. */ best: Attempt
  /** Held lately, for at least as long as the best attempt took. */ held: { watts: number; secs: number; ride: RideSummary }
  /** Watts above the best attempt, in whole watts and no more than the pacing model allows. */ more: number
  /** The estimated time with that much more power, in seconds. */ secs: number
}

export function beatable(road: { indoor: boolean; times: readonly Attempt[] }, rides: readonly RideSummary[], today: string, meter: Equipment): Beatable | null {
  const best = road.times.reduce<Attempt | null>((a, t) => !a || t.climb.secs < a.climb.secs ? t : a, null), from = isoOf(dayOf(today) - BEAT.days + 1)
  if (!best || best.ride.date >= from || !best.ride.facts || !(best.climb.watts > 0)) return null
  // Power from before a new meter can't be set against power from after it.
  if (meter.date && meter.date > best.ride.date && meter.date <= today && (meter.scope === 'all' || meter.scope === (road.indoor ? 'indoor' : 'outdoor'))) return null
  let held: Beatable['held'] | null = null
  for (const ride of rides) if (ride.indoor === road.indoor && ride.date >= from && ride.date <= today) for (const e of ride.facts?.efforts ?? []) if (e.secs >= Math.max(60, best.climb.secs) && (!held || e.watts > held.watts)) held = { watts: e.watts, secs: e.secs, ride }
  if (!held || held.watts < best.climb.watts * BEAT.share || held.watts - best.climb.watts < BEAT.watts) return null
  const history = road.times.filter(t => t !== best && t.ride.facts).map(t => t.climb), bounds = pacingBounds(best.climb, 'watts', history); if (!bounds.ok) return null
  const more = Math.min(bounds.max, Math.floor(held.watts - best.climb.watts)), paced = paceClimb(best.climb, { mode: 'watts', watts: more, history })
  return paced.ok && Math.round(paced.secondsSaved) >= 1 ? { best, held, more, secs: paced.climb.secs } : null
}
