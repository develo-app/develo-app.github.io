import { enduranceRange, enduranceReview, enduranceRide } from './endurance.ts'
import type { RideSummary } from './evaluate.ts'
import { dayOf, isoOf } from './plan.ts'
import { within, type Dates, type Reading, type TrainingBlock } from './progress.ts'
import { finite, groupBy, mean, median, sum } from './stats.ts'

export type Measure = 'efficiency' | 'time' | 'continuous'
export type EnduranceRows = Record<Measure, Reading[]>

/** Use the same fixed HR across both blocks. Matches are steady three-minute
 * stretches with one median per ride, independent of the duration of the ride. */
export function enduranceRows(block: TrainingBlock): EnduranceRows {
  const time: Reading[] = [], continuous: Reading[] = []
  for (const ride of block.rides) {
    const review = enduranceReview(ride)
    if (!review || review.total < ride.facts!.secs * .9) continue
    time.push({ ride, value: review.inside })
    continuous.push({ ride, value: review.longest?.secs ?? 0 })
  }
  return { efficiency: block.steady.filter(r => enduranceRide(r.ride)), time, continuous }
}

export function aggregate(rows: Reading[], key: Measure) {
  if (!rows.length) return null
  const values = rows.map(v => v.value)
  return key === 'time' ? sum(values) : median(values)
}

export function byWeek(rows: Reading[], dates: Dates, key: Measure) {
  const start = dayOf(dates.from)
  return Array.from({ length: (dayOf(dates.to) - start + 1) / 7 }, (_, i) => {
    const range = { from: isoOf(start + i * 7), to: isoOf(start + i * 7 + 6) }
    const entries = rows.filter(v => within(v.ride.date, range))
    return { ...range, entries, value: aggregate(entries, key) }
  })
}

export type MeterScope = 'indoor' | 'outdoor' | 'all'
const affected = (indoor: boolean, scope: MeterScope) => scope === 'all' || indoor === (scope === 'indoor')

/** Check the contributing readings, since a date in the calendar alone tells
 * us nothing about which meters were actually used. */
export function spansMeter(rows: Reading[], date: string | undefined, scope: MeterScope) {
  if (!date) return false
  const relevant = rows.filter(r => affected(r.ride.indoor, scope))
  return relevant.some(r => r.ride.date < date) && relevant.some(r => r.ride.date >= date)
}

interface Observation { ride: RideSummary; w: number; hr: number; temp: number }
export interface MatchedDays { recent: Observation; prior: Observation }
function observations(rides: RideSummary[], center: number) {
  const out: Observation[] = []
  for (const ride of rides) {
    const rows = ride.windows.filter(x => x.w >= center - 5 && x.w < center + 5 && x.hr > 0 && Number.isFinite(x.hr))
    if (!rows.length) continue
    const temps = finite(rows.map(r => r.temp))
    out.push({ ride, w: median(rows.map(x => x.w)), hr: median(rows.map(x => x.hr)), temp: temps.length ? median(temps) : NaN })
  }
  // Multiple rides on one day must not inflate support or dominate the averages.
  return [...groupBy(out, v => v.ride.date).values()].map(day =>
    day.sort((a, b) => Math.abs(a.w - center) - Math.abs(b.w - center) || a.ride.id.localeCompare(b.ride.id))[0]!)
}

/** Pair distinct dates using power, setting and meter era, never the pulse outcome.
 * Maximize the number matched, preferring the nearest wattage when looking for a partner. */
function match(a: Observation[], b: Observation[], temperature: boolean, scope: MeterScope, meter?: string) {
  const edges = a.map(x => b.filter(y => x.ride.indoor === y.ride.indoor && Math.abs(x.w - y.w) <= 3 &&
    (!meter || !affected(x.ride.indoor, scope) || (x.ride.date >= meter) === (y.ride.date >= meter)) &&
    (!temperature || Math.abs(x.temp - y.temp) <= 5))
    .sort((u, v) => Math.abs(x.w - u.w) - Math.abs(x.w - v.w)))
  const used = new Map<Observation, number>()
  function visit(i: number, seen: Set<Observation>): boolean {
    for (const q of edges[i]!) {
      if (seen.has(q)) continue
      seen.add(q)
      const other = used.get(q)
      if (other === undefined || visit(other, seen)) { used.set(q, i); return true }
    }
    return false
  }
  a.forEach((_, i) => visit(i, new Set()))
  return [...used].map(([prior, i]) => ({ recent: a[i]!, prior }))
}

export const MIN_PAIRS = 3

/** Both periods use the SAME absolute watts. The current FTP only chooses which
 * 10 W bands to show. Different bands can be supported by different rides. */
export function pulseByPower(recent: TrainingBlock, prior: TrainingBlock, ftp: number, meter?: string, temperature = false, scope: MeterScope = 'all') {
  const range = enduranceRange(ftp)
  if (!range) return []
  const a = recent.rides.filter(enduranceRide), b = prior.rides.filter(enduranceRide)
  const bands = []
  for (let w = range.low + 5; w <= range.high - 4; w++) {
    const first = observations(a, w), second = observations(b, w)
    const pairs = match(first, second, temperature, scope, meter)
    // Count how many more distinct days would pair without each restriction.
    // Only the fully matched set can contribute to the displayed averages.
    const canAdd = pairs.length < Math.min(first.length, second.length)
    const meterLoss = canAdd && meter && meter > prior.dates.from && meter <= recent.dates.to
      ? match(first, second, temperature, scope).length - pairs.length : 0
    const temperatureLoss = canAdd && temperature ? match(first, second, false, scope, meter).length - pairs.length : 0
    const summary = (key: keyof MatchedDays) => {
      if (pairs.length < MIN_PAIRS) return null
      const temps = finite(pairs.map(p => p[key].temp))
      return { hr: mean(pairs.map(p => p[key].hr)), watts: mean(pairs.map(p => p[key].w)),
        temp: temps.length === pairs.length ? mean(temps) : null }
    }
    bands.push({ w, pairs, meterLoss, temperatureLoss, recent: summary('recent'), prior: summary('prior'), days: [first.length, second.length] })
  }
  return bands
}

// Use support and proximity to the middle of the range only. Once both
// estimates have six matched days, prefer the more central power.
export type PowerBand = ReturnType<typeof pulseByPower>[number]
export function suggestedBand(bands: PowerBand[]) {
  const mid = (bands.length - 1) / 2
  const count = (b: PowerBand) => Math.min(2 * MIN_PAIRS, b.pairs.length)
  return bands.reduce((best, b, i) => {
    const current = count(bands[best]!)
    return count(b) > current || count(b) === current && Math.abs(i - mid) < Math.abs(best - mid) ? i : best
  }, 0)
}
