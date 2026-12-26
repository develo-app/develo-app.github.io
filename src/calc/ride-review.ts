// Compare the recording only with rides that had already happened.
import type { RideSummary } from './evaluate.ts'
import { FINE, unpack } from './lines.ts'
import { dayOf } from './plan.ts'
import { median } from './stats.ts'
import { workoutId } from './workouts.ts'

export interface Split { start: number; secs: number; watts: number }
export const beforeRide = (v: RideSummary, r: RideSummary) => v.id !== r.id && (v.date < r.date ||
  (v.date === r.date && !!v.start && !!r.start && v.start < r.start))

/** Split only at the boundaries of the saved five-second averages. Include zeros
 * and weight the last sample by the time it covers. Older charts lack this detail. */
export function rideSplits(r: RideSummary): Split[] {
  const f = r.facts
  if (!f) return []
  if (!r.race && !r.commute && f.workout) return f.workout.blocks.map(b => ({ start: b.start, secs: b.secs, watts: b.w }))
  if (!f.trace.fine || f.secs < 240) return []
  const power = unpack(f.trace.fine)
  if (power.length !== Math.ceil(f.secs / FINE) || !power.every(Number.isFinite)) return []
  const edge = (i: number) => i === 4 ? power.length : Math.round(i * f.secs / (4 * FINE))
  return Array.from({ length: 4 }, (_, i) => {
    const a = edge(i), b = edge(i + 1), start = a * FINE, secs = Math.min(f.secs, b * FINE) - start
    let joules = 0
    for (let j = a; j < b; j++) joules += power[j]! * Math.min(FINE, f.secs - j * FINE)
    return { start, secs, watts: Math.round(joules / secs) }
  })
}

function similar(r: RideSummary, v: RideSummary) {
  const f = r.facts, g = v.facts
  if (!f || !g || v.race !== r.race || v.commute !== r.commute || Math.abs(g.secs - f.secs) > f.secs / 4) return false
  const a = f.workout, b = g.workout
  if (r.race) return true
  if (!a && !b) return !r.intervalTag && !v.intervalTag
  return !!a && !!b && a.kind === b.kind && workoutId(a) === workoutId(b) && a.blocks.length === b.blocks.length &&
    a.blocks.every((k, i) => k.reps === b.blocks[i]!.reps && Math.abs(k.secs - b.blocks[i]!.secs) <= k.secs * 0.1)
}

/** `earlier` are rides before this one, in the same setting. */
export function steadyHeart(r: RideSummary, earlier: readonly RideSummary[]) {
  const windows = (v: RideSummary) => v.windows.filter(w => Number.isFinite(w.w) && w.w > 0 && Number.isFinite(w.hr) && w.hr > 0)
  const mine = windows(r)
  if (mine.length < 3) return null
  const watts = Math.round(median(mine.map(w => w.w)))
  // Each earlier ride gets one vote, even when it has many overlapping windows.
  const pulse = (v: RideSummary) => {
    const readings = windows(v).filter(w => Math.abs(w.w - watts) <= 5).map(w => w.hr)
    return readings.length >= 3 ? median(readings) : NaN
  }
  const hr = pulse(r)
  if (!Number.isFinite(hr)) return null
  const past = earlier.filter(v => dayOf(r.date) - dayOf(v.date) <= 90).map(pulse).filter(Number.isFinite)
  return past.length >= 5 ? { watts, hr: Math.round(hr), typical: Math.round(median(past)), count: past.length } : null
}

export function reviewRide(r: RideSummary, rides: RideSummary[]) {
  const earlier = rides.filter(v => v.facts && v.indoor === r.indoor && beforeRide(v, r) && dayOf(r.date) - dayOf(v.date) <= 365)
  const matches = earlier.filter(v => similar(r, v)).sort((a, b) => (b.start ?? b.date).localeCompare(a.start ?? a.date)).slice(0, 12)
  return { splits: rideSplits(r), matches, heart: steadyHeart(r, earlier) }
}
