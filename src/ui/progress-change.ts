import type { Measure } from '../calc/endurance-progress.ts'
import { dayOf, isoOf } from '../calc/plan.ts'
import { periods, type Period } from '../calc/progress.ts'
import { day } from '../words.ts'
import { hours, watts } from './format.ts'
import { dateLabel } from './progress-climbs.ts'

export type ComparisonMetric = Measure | 'pulse'

// The direction to look for is a sentence in the note. An arrow beside the numbers
// reads as a result, even when this pair of readings went the other way.
export const directionGuide = {
  efficiency: 'Higher power at the same heart rate suggests better efficiency.',
  pulse: 'Lower heart rate at the same power suggests better efficiency.',
  time: 'Longer rides and more frequent rides can both raise this total.',
  continuous: 'Only the longest stretch on each ride counts.',
} satisfies Record<ComparisonMetric, string>

/** Where a value stands between the lowest and highest of a chart, in percent, with room for the dot at both ends. */
export const dotPlace = (v: number, low: number, high: number) => high > low ? 4 + 92 * (v - low) / (high - low) : 50

// Report the change at the precision of the displayed values. A missing
// period is different from a measured zero, especially for time in range.
export function progressChange(key: ComparisonMetric, recent: number | null, earlier: number | null) {
  if (recent === null || earlier === null || !Number.isFinite(recent) || !Number.isFinite(earlier)) return null
  const time = key === 'time' || key === 'continuous'
  const displayed = (n: number) => key === 'pulse' ? Number(n.toFixed(1))
    : time && n >= 60 ? Math.round(n / 60) * 60 : Math.round(n)
  const delta = displayed(recent) - displayed(earlier)
  if (delta === 0) return 'No change'
  const size = Math.abs(delta)
  if (time) {
    const amount = size % 60 ? `${size} s` : hours(size / 60)
    const word = key === 'time' ? delta > 0 ? 'more' : 'less' : delta > 0 ? 'longer' : 'shorter'
    return `${amount} ${word}`
  }
  const amount = key === 'pulse' ? `${size.toFixed(1)} bpm` : watts(size)
  return `${amount} ${delta > 0 ? 'higher' : 'lower'}`
}

/** A value in a table cell. Longer times are in tenths of an hour, so that the columns stay narrow. */
export const cellValue = (key: ComparisonMetric, n: number | null) => n === null || !Number.isFinite(n) ? 'no data' : key === 'pulse' ? n.toFixed(1) : key === 'efficiency' ? watts(n)
  : n < 60 ? `${Math.round(n)} s` : n < 3600 ? `${Math.round(n / 60)} min` : `${(n / 3600).toFixed(1)} h`
/** The change between two cells, worked out from the values as shown. */
export function cellChange(key: ComparisonMetric, recent: number | null, earlier: number | null) {
  if (recent === null || earlier === null || !Number.isFinite(recent) || !Number.isFinite(earlier)) return ''
  const time = key === 'time' || key === 'continuous', long = time && recent >= 3600 && earlier >= 3600, unit = long ? 3600 : time ? Math.min(recent, earlier) < 60 ? 1 : 60 : 1, digits = key === 'pulse' || long ? 1 : 0
  const delta = Number((Number((recent / unit).toFixed(digits)) - Number((earlier / unit).toFixed(digits))).toFixed(digits)), size = Math.abs(delta).toFixed(digits)
  return `${delta > 0 ? '+' : delta < 0 ? '−' : ''}${key === 'efficiency' ? watts(Number(size)) : `${size}${time ? long ? ' h' : unit === 60 ? ' min' : ' s' : ''}`}`
}

/** Said in place of the comparisons while there are no rides in the earlier period. */
export function whenCompared(dates: string[], period: Period, today: string, indoor: boolean | null) {
  const [recent, prior] = periods(today, period), apart = dayOf(recent.to) - dayOf(prior.to), first = dates.reduce((a, d) => d < a ? d : a, today), what = indoor === null ? 'rides' : indoor ? 'indoor rides' : 'outdoor rides'
  return first < recent.from ? `There are no ${what} from ${dateLabel(prior)} to compare with. Choose other periods to see a comparison.`
    : `The comparisons start on ${day(isoOf(dayOf(first) + apart), true)}, when the earlier period has its first ${what.slice(0, -1)}.`
}
