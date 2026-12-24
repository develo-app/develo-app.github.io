// Descriptive comparisons for two periods, optionally filtered by riding setting.
// The tested steady-power answer still comes from evaluate().
import { intervalRide } from './interval-tags.ts'
import type { RideSummary } from './evaluate.ts'
import { EFFORTS } from './facts.ts'
import { FINE, unpack } from './lines.ts'
import { dayOf, isoOf } from './plan.ts'
import { PROFILE } from './profile.ts'
import { median, sum } from './stats.ts'
import { fade, workoutId, workoutPower } from './workouts.ts'

export type Period = 'six' | 'twelve' | 'year'
export interface Dates { from: string; to: string }
export function periods(today: string, period: Period): [Dates, Dates] {
  const n = period === 'twelve' ? 84 : 42, end = dayOf(today)
  const range = (d: number) => ({ from: isoOf(d - n + 1), to: isoOf(d) })
  return [range(end), range(end - (period === 'year' ? 364 : n))]
}
export const within = (date: string, range: Dates) => date >= range.from && date <= range.to
const powerAt = (r: RideSummary, seconds: number) => r.facts?.efforts.find(e => e.secs === seconds)?.watts ?? NaN
const valid = (n: number) => Number.isFinite(n) && n > 0
export interface Reading { ride: RideSummary; value: number }
export interface Repeats extends Reading { format: string; name: string; watts: number }

function repeat(r: RideSummary): Repeats[] {
  const w = r.facts?.workout
  if (r.race || r.commute || !w || w.blocks.length < 2 || w.blocks.some(b => !valid(b.w))) return []
  // Keep differing set counts, repetitions and identified protocols apart.
  const format = JSON.stringify([workoutId(w), w.kind, w.blocks.map(b => b.reps)])
  return [{ ride: r, format, name: w.label, value: 100 - fade(w), watts: workoutPower(w) }]
}

// Compare two five-minute maxima on the same five-second grid. Skip incomplete traces.
export function lateShare(ride: RideSummary): number {
  const f = ride.facts
  if (!f?.trace?.fine || f.secs < 3600 || !valid(powerAt(ride, 300))) return NaN
  const count = Math.floor(f.secs / FINE), n = 300 / FINE
  const values = unpack(f.trace.fine.slice(0, 2 * count))
  if (values.length < count || values.some(w => !Number.isFinite(w) || w < 0)) return NaN
  let best = 0, late = 0, running = 0
  for (let i = 0; i < count; i++) {
    running += values[i]!
    if (i >= n) running -= values[i - n]!
    const start = i + 1 - n
    if (start >= 0) best = Math.max(best, running)
    if (start * FINE >= 45 * 60) late = Math.max(late, running)
  }
  return best ? 100 * late / best : NaN
}

function block(all: RideSummary[], dates: Dates, hr: number) {
  const rides = all.filter(r => within(r.date, dates))
  const reference = { from: isoOf(dayOf(dates.to) - PROFILE.year + 1), to: dates.to }
  const year = all.filter(r => within(r.date, reference))
  const power = EFFORTS.map(seconds => {
    const entries = rides.flatMap((ride): Reading[] => {
      const value = powerAt(ride, seconds)
      return valid(value) ? [{ ride, value }] : []
    })
    const best = entries.sort((a, b) => b.value - a.value || b.ride.date.localeCompare(a.ride.date))[0]
    const peak = Math.max(...year.map(r => powerAt(r, seconds)).filter(valid))
    return { seconds, count: entries.length, best, tested: !!best && best.value >= PROFILE.near * peak }
  })
  const late: Reading[] = [], steady: Reading[] = []
  for (const ride of rides) {
    const value = lateShare(ride)
    if (Number.isFinite(value)) late.push({ ride, value })
    // A long ride with many overlapping windows gets the same weight as a short ride.
    const close = ride.windows.filter(w => valid(w.w) && Math.abs(w.hr - hr) <= 3)
    if (close.length) steady.push({ ride, value: median(close.map(w => w.w)) })
  }
  return { dates, rides, power, late, steady, repeats: rides.flatMap(repeat),
    minutes: sum(rides.map(r => r.minutes)), races: rides.filter(r => r.race).length,
    workouts: rides.filter(intervalRide).length }
}
export type TrainingBlock = ReturnType<typeof block>

export function trainingBlocks(rides: readonly RideSummary[], today: string, period: Period, indoor: boolean | null, hr: number) {
  const all = rides.filter(r => (indoor === null || r.indoor === indoor) && r.date <= today)
  const [a, b] = periods(today, period)
  const recent = block(all, a, hr), prior = block(all, b, hr)
  const formats = [...new Set([...recent.repeats, ...prior.repeats].map(v => v.format))].map(format => {
    const first = recent.repeats.filter(v => v.format === format), second = prior.repeats.filter(v => v.format === format)
    return { name: (first[0] ?? second[0])!.name, first, second, pairs: Math.min(first.length, second.length) }
  }).sort((a, b) => b.pairs - a.pairs || b.first.length - a.first.length || b.second.length - a.second.length)
  return { recent, prior, formats }
}
