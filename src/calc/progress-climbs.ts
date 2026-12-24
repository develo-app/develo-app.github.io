import { sectionStats } from './climb-splits.ts'
import type { Climb } from './climbs.ts'
import type { RideSummary } from './evaluate.ts'
import { dayOf, isoOf } from './plan.ts'
import { median } from './stats.ts'
import { within, type Dates } from './progress.ts'

interface Pass { ride: RideSummary; climb: Climb }
export type ClimbMeasure = 'time' | 'power' | 'pacing'
export function timedPass(t: Pass) {
  const r = t.ride
  return Number.isFinite(t.climb.secs) && t.climb.secs > 0 &&
    (!!r.facts || !!r.basics && Math.abs(r.basics.secs / 60 - r.minutes) <= Math.max(1.5, r.minutes * .05))
}
export function passValue(t: Pass, metric: ClimbMeasure) {
  if (metric === 'time') return t.climb.secs
  if (!t.ride.facts) return NaN
  if (metric === 'power') return Number.isFinite(t.climb.watts) && t.climb.watts > 0 ? t.climb.watts : NaN
  const { firstHalf, secondHalf } = sectionStats(t.climb, { from: 0, to: 1 })
  return secondHalf - firstHalf
}

/** Keep the original attempts so the caller can link directly to an ordered replay. */
export function climbPeriod<T extends Pass>(times: T[], dates: Dates, metric: ClimbMeasure) {
  const all = times.filter(t => timedPass(t) && within(t.ride.date, dates))
  const rows = all.map(t => ({ t, value: passValue(t, metric) })).filter(v => Number.isFinite(v.value))
  return { dates, all, rows, typical: rows.length ? median(rows.map(r => r.value)) : NaN,
    fastest: all.slice().sort((a, b) => a.climb.secs - b.climb.secs)[0] }
}

/** Two equal spans ending on the latest attempt, including roads last ridden years ago. */
export function climbDates(oldest: string, latest: string, days: number): [Dates, Dates] {
  const end = dayOf(latest), span = days || Math.max(1, Math.ceil((end - dayOf(oldest) + 1) / 2))
  const range = (d: number) => ({ from: isoOf(d - span + 1), to: isoOf(d) })
  return [range(end), range(end - span)]
}
