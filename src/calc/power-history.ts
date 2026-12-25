// Critical power, W′ and the compound score over time. Each point uses only what was known at the end of its six weeks, and only efforts that qualify:
// within 5 percent of the rider's best of the year before. Six weeks without them give no value, so the line has gaps instead of false drops.
import type { RideSummary } from './evaluate.ts'
import { profilePool, type Equipment, type Peak } from './fitness-profile.ts'
import { dayOf, isoOf } from './plan.ts'
import { agreement, compoundScore, powerEstimates } from './power-estimates.ts'
import { PROFILE } from './profile.ts'

export interface PowerPoint {
  from: string; to: string
  /** `range` is what the model gives when one of the three days is left out. */
  /** Null when no efforts qualify. Either value is null when it rests too much on one ride. */ model: { cp: number | null; reserve: number | null; cpRange: [number, number]; reserveRange: [number, number]; efforts: Peak[] } | null
  score: { value: number; watts: number; kg: number; /** The weight came with the ride, not from Settings. */ own: boolean; effort: Peak } | null
}
export const HISTORY_YEARS = 3
/** The running FTP estimate of intervals.icu, one value for each week in which it was reported. It covers indoor and outdoor rides together. */
export function reportedFtp(all: readonly RideSummary[], today: string): { date: string; watts: number }[] {
  const from = dayOf(today) - 365 * HISTORY_YEARS, weeks = new Map<number, { date: string; watts: number }>()
  for (const r of [...all].sort((a, b) => a.date.localeCompare(b.date))) if ((r.ftpAfter ?? 0) > 0 && r.date <= today && dayOf(r.date) >= from) weeks.set(Math.floor(dayOf(r.date) / 7), { date: r.date, watts: r.ftpAfter! })
  return [...weeks.values()]
}
export function powerHistory(all: readonly RideSummary[], today: string, indoor: boolean, meter: Equipment, kg?: number): PowerPoint[] {
  const mine = all.filter(r => r.indoor === indoor && r.facts && !r.commute && r.date <= today); if (!mine.length) return []
  const end = dayOf(today), first = Math.max(Math.min(...mine.map(r => dayOf(r.date))), end - 365 * HISTORY_YEARS), n = Math.ceil((end - first + 1) / PROFILE.days)
  return Array.from({ length: n }, (_, i) => end - (n - 1 - i) * PROFILE.days).map(day => {
    const to = isoOf(day), known = mine.filter(r => r.date <= to), e = powerEstimates(known, to, indoor, meter), c = e.critical, five = e.five, firm = agreement(c)
    // The five minutes have to be a real test as well, in the same power meter history.
    const best = Math.max(0, ...profilePool(known, to, indoor, meter).rides.map(r => r.facts!.efforts.find(v => v.secs === 300)?.watts ?? 0))
    const weight = five?.ride.weightKg ?? kg, score = five && five.watts >= PROFILE.near * best ? compoundScore(five.watts, weight) : null
    const span = (v: number[]): [number, number] => [Math.min(...v), Math.max(...v)]
    return { from: isoOf(day - PROFILE.days + 1), to,
      model: c.reason === null && (firm.cp || firm.reserve) ? { cp: firm.cp ? c.cp : null, reserve: firm.reserve ? c.reserve : null, cpRange: span(c.pairs.map(p => p.cp)), reserveRange: span(c.pairs.map(p => p.reserve)), efforts: c.efforts } : null,
      score: score && five ? { value: score.score, watts: five.watts, kg: score.kg, own: five.ride.weightKg !== undefined, effort: five } : null }
  })
}
