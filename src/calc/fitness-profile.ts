// A snapshot of what the rider has demonstrated. The inputs are the same
// deduplicated, spike-screened rides used by Fitness progress.
import { enduranceRows, type MeterScope } from './endurance-progress.ts'
import type { RideSummary } from './evaluate.ts'
import { EFFORTS, type Effort } from './facts.ts'
import { afterWork, suggestedWork, WORK_STEP } from './durability.ts'
import { dayOf, isoOf } from './plan.ts'
import { PROFILE } from './profile.ts'
import { periods, trainingBlocks, within, type Reading, type TrainingBlock } from './progress.ts'
import { groupBy, median, sum } from './stats.ts'

export type ProfilePeriod = 'six' | 'twelve'
export interface Equipment { date?: string; scope: MeterScope }
export interface Peak extends Effort { ride: RideSummary }
const dates = (rows: Reading[]) => new Set(rows.map(v => v.ride.date)).size
const ranked = (a: Peak, b: Peak) => b.watts - a.watts || b.ride.date.localeCompare(a.ride.date) || a.ride.id.localeCompare(b.ride.id)
const valid = (w: number) => Number.isFinite(w) && w > 0

export function profilePool(all: readonly RideSummary[], today: string, indoor: boolean, meter: Equipment) {
  const start = isoOf(dayOf(today) - PROFILE.year + 1)
  const changed = meter.scope === 'all' || meter.scope === (indoor ? 'indoor' : 'outdoor') ? meter.date : undefined
  const reset = changed && changed > start && changed <= today ? changed : undefined
  const from = reset ?? start
  const rides = all.filter(r => !r.commute && r.indoor === indoor && r.date >= from && r.date <= today &&
    r.facts?.efforts.some(e => valid(e.watts)))
  return { from, reset, rides }
}

// Prefer the setting with more recent dates with power. A choice in the page
// takes precedence. A rider returning after a break sees the better populated history.
export function defaultSetting(all: readonly RideSummary[], today: string, period: ProfilePeriod, meter: Equipment) {
  const [recent] = periods(today, period)
  function count(indoor: boolean) {
    const days = new Set(profilePool(all, today, indoor, meter).rides.map(r => r.date))
    return { now: [...days].filter(d => within(d, recent)).length, total: days.size }
  }
  const inside = count(true), outside = count(false)
  return inside.now !== outside.now ? inside.now > outside.now : inside.total > outside.total
}

function duration(rides: RideSummary[], from: string, seconds: number) {
  const bestByDay = new Map<string, Peak>()
  for (const ride of rides) {
    const e = ride.facts!.efforts.find(e => e.secs === seconds)
    if (!e || !valid(e.watts) || e.start < 0 || e.start + seconds > ride.facts!.secs) continue
    const peak = { ...e, ride }, prev = bestByDay.get(ride.date)
    if (!prev || ranked(peak, prev) < 0) bestByDay.set(ride.date, peak)
  }
  const history = [...bestByDay.values()].sort(ranked)
  const recent = history.filter(e => e.ride.date >= from), best = history[0]
  const close = best ? history.filter(e => e.watts >= best.watts * PROFILE.near) : []
  const near = close.filter(e => e.ride.date >= from).length
  const lastNear = close.sort((a, b) => b.ride.date.localeCompare(a.ride.date))[0]
  // Don't use a newly established best as evidence of a long-standing strength.
  const established = history.length >= 3 && history.length > recent.length
  return { seconds, best, recent, near, lastNear, established }
}
export type DurationPoint = ReturnType<typeof duration>

export { WORK_STEP }
/** The strongest five minutes after each amount of work. */
export const effortsAfterWork = (ride: RideSummary) => afterWork(ride, 300)

function durability(rides: RideSummary[], target: number) {
  const rows = rides.flatMap(ride => {
    const curve = effortsAfterWork(ride)
    return curve.slice(1).map((e, i) => ({ ...e, ride, kj: (i + 1) * WORK_STEP, full: curve[0]!.watts }))
  })
  const levels = [...groupBy(rows, r => r.kj)].map(([kj, values]) => {
    const best = values.sort(ranked)[0]!
    return { kj, best, days: new Set(values.map(r => r.ride.date)).size, efforts: values }
  })
  const supported = levels.filter(v => v.days >= 3)
  const available = supported.length ? supported : levels
  const suggested = available.slice().sort((a, b) => Math.abs(a.kj - target) - Math.abs(b.kj - target))[0]
  return { levels, suggested }
}

function steady(block: TrainingBlock) {
  const { efficiency, time, continuous } = enduranceRows(block)
  const days = dates(efficiency), power = days >= 3 ? median(efficiency.map(v => v.value)) : null
  const longest = continuous.sort((a, b) => b.value - a.value)[0]
  return { days, power, efficiency, longest, seconds: time.length ? sum(time.map(r => r.value)) : null }
}

export function fitnessProfile(all: readonly RideSummary[], today: string, period: ProfilePeriod, indoor: boolean,
    meter: Equipment, hr: number, ftp: number, late = suggestedWork(ftp)) {
  const { from, reset, rides } = profilePool(all, today, indoor, meter)
  const { recent, prior } = trainingBlocks(rides, today, period, indoor, hr)
  const curve = EFFORTS.map(s => duration(rides, recent.dates.from, s))
  const known = curve.filter(v => v.established && v.recent.length)
  const strength = known.filter(v => v.near >= 2).sort((a, b) => b.near - a.near || b.seconds - a.seconds)[0]
  const gap = known.filter(v => !v.near).sort((a, b) => a.recent[0]!.watts / a.best!.watts - b.recent[0]!.watts / b.best!.watts)[0]
  return { today, indoor, from, reset, start: recent.dates.from, count: recent.rides.length,
    curve, strength, gap, hr, endurance: steady(recent), previous: steady(prior), durability: durability(recent.rides, late) }
}
export type FitnessProfile = ReturnType<typeof fitnessProfile>
