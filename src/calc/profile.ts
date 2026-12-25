// The rider's fitness in several parts: short, medium, and long best efforts, power on easy
// rides, and power late in a ride. The R version is lib_status.R.
//
// A best effort only says something about fitness when the rider went all out, so a lower
// number is not read as a loss. An effort counts as a real test when it is within 5 percent of
// the best of the year up to then. Six weeks without one give no value at all.
import { afterWork, WORK_STEP } from './durability.ts'
import type { Result, RideSummary } from './evaluate.ts'
import { dayOf, isoOf } from './plan.ts'
import { groupBy, median } from './stats.ts'

export const PROFILE = { days: 42, year: 365, near: 0.95, minWeeks: 3 }
export type Key = 'sprint' | 'oneMinute' | 'fiveMinutes' | 'threshold' | 'easy' | 'late'
/** For `easy`, the value is a median of weekly readings, the ride is the last one behind it, and `indoor` is always
 *  false, because indoor riding has already been corrected to outdoor riding. */
export interface Mark { value: number; date: string; rideId: string; indoor: boolean }
export interface Dimension {
  key: Key
  unit: 'W'
  /** The best of the last 42 days when that counts as a real test, otherwise the last effort that did. */
  now: Mark | null
  /** Whether `now` comes from the last 42 days and was near the rider's best for the year, so it can be trusted as current. */
  current: boolean
  /** All time, in the same setting as `now`. */
  best: Mark | null
  /** The same six weeks a year before, in the same setting. Null without a real test then. */
  yearAgo: Mark | null
  /** One entry per 42-day window since the first ride, oldest first. The mark is null when nothing near a real effort was ridden. */
  history: { end: string; mark: Mark | null; tested: boolean }[]
  /** The same for the other setting (indoors or outdoors), when there is data. */
  other: { indoor: boolean; now: Mark | null; best: Mark | null } | null
}

interface Dated extends Mark { day: number }
const bare = (m: Dated | null): Mark | null => m && { value: m.value, date: m.date, rideId: m.rideId, indoor: m.indoor }

// ---- power that can't be right ----

/** Watts above anything a person has ridden. One such effort means the ride's power is wrong. */
const IMPOSSIBLE: Record<number, number> = { 5: 3000, 15: 2500, 60: 1300, 300: 800, 1200: 600 }
/** A real sprint fades slowly: over 15 seconds, power is nearly always more than half of the best 5 seconds. */
const SPRINT_HELD = 0.5
const watts = (r: RideSummary, secs: number) => r.facts?.efforts.find(e => e.secs === secs)?.watts ?? NaN

/**
 * Rides with a power spike. A second or two of false power gives a high best 5 seconds that the 15
 * seconds around it don't support. Such a ride is left out of the sprint and the 1 minute, but
 * only when the 5 seconds would also be higher than every sprint that is supported, so that an ordinary
 * short kick stays. False power that lasts 10 seconds or more at a believable level can't be found this way.
 */
function spiked(rides: readonly RideSummary[]): Set<string> {
  const loose = (r: RideSummary) => watts(r, 15) < SPRINT_HELD * watts(r, 5)
  const held = Math.max(0, ...rides.filter(r => !loose(r)).map(r => watts(r, 5)).filter(Number.isFinite))
  return new Set(rides.filter(r => loose(r) && watts(r, 5) > held).map(r => r.id))
}

/** Rides whose power can't be right at all, and rides with a short spike. */
export function wrongPower(rides: readonly RideSummary[]) {
  const impossible = new Set(rides.filter(r => r.facts && Object.entries(IMPOSSIBLE).some(([secs, most]) => watts(r, Number(secs)) > most)).map(r => r.id))
  return { impossible, spiked: spiked(rides.filter(r => r.facts && !impossible.has(r.id))) }
}

// ---- best efforts ----

/** The highest value after day `from`, up to and including day `to`. Of equals, the latest. */
function bestIn(x: readonly Dated[], from: number, to: number) {
  let top: Dated | null = null
  for (const m of x) if (m.day > from && m.day <= to && (!top || m.value > top.value || (m.value === top.value && m.day >= top.day))) top = m
  return top
}
/** The best of all windows. When two windows are equal, the earlier one, as in R. */
const record = (x: readonly Dated[], ends: readonly number[]) => ends.map(end => bestIn(x, end - PROFILE.days, end)).reduce((a, b) => b && (!a || b.value > a.value) ? b : a, null)
/** The best of the 42 days up to `end`, if it was a real test. */
function testIn(x: readonly Dated[], end: number) {
  const top = bestIn(x, end - PROFILE.days, end)
  return top && top.value >= PROFILE.near * bestIn(x, end - PROFILE.year, end)!.value ? top : null
}
function latest(x: readonly Dated[], today: number) {
  const test = testIn(x, today); if (test) return { mark: test, current: true }
  // Without a ride in the past year, the best of all time is the measure.
  const enough = PROFILE.near * (bestIn(x, today - PROFILE.year, today) ?? bestIn(x, -Infinity, today)!).value
  const real = x.filter(m => m.value >= enough), day = Math.max(...real.map(m => m.day))
  return { mark: bestIn(real, day - 1, day)!, current: false }
}

/** `x` holds one value for each ride. Indoor and outdoor efforts are never mixed. */
function effortDimension(key: Key, x: readonly Dated[], today: number, ends: readonly number[]): Dimension | null {
  if (!x.length) return null
  const settings = [...groupBy(x, m => m.indoor).values()].map(all => ({ all, ...latest(all, today) }))
  // The stronger of the settings tested lately, otherwise the one tested last.
  settings.sort((a, b) => Number(b.current) - Number(a.current) || (a.current ? 0 : b.mark.day - a.mark.day) || b.mark.value - a.mark.value)
  const [main, rest] = settings, best = (v: readonly Dated[]) => bare(record(v, ends))
  return { key, unit: 'W', now: bare(main!.mark), current: main!.current, best: best(main!.all), yearAgo: bare(testIn(main!.all, today - PROFILE.year)),
    history: ends.map(end => { const m = testIn(main!.all, end); return { end: isoOf(end), mark: bare(m), tested: !!m } }),
    other: rest ? { indoor: rest.mark.indoor, now: bare(rest.mark), best: best(rest.all) } : null }
}

// ---- easy rides ----

/** The median of the weekly readings, so one unusual week changes little. It takes 3 weeks out of the 6. */
function easyDimension(rides: readonly RideSummary[], result: Result | null, today: number, ends: readonly number[]): Dimension | null {
  const byWeek = groupBy(rides.filter(r => r.windows.length), r => r.week)
  const weeks = (result?.weeks ?? []).flatMap((w): Dated[] => {
    const last = byWeek.get(w.week)?.at(-1)
    return w.status === 'ok' && last ? [{ value: w.power, date: last.date, day: dayOf(last.date), rideId: last.id, indoor: false }] : []
  })
  if (!weeks.length) return null
  const middle = (end: number, min = PROFILE.minWeeks): Dated | null => {
    const v = weeks.filter(m => m.day > end - PROFILE.days && m.day <= end)
    return v.length >= min ? { ...v.reduce((a, b) => b.day >= a.day ? b : a), value: median(v.map(m => m.value)) } : null
  }
  const all = ends.map(end => middle(end)), known = all.filter(m => m !== null), now = middle(today)
  return { key: 'easy', unit: 'W', current: !!now, best: bare(known.reduce<Dated | null>((a, b) => !a || b.value > a.value ? b : a, null)), yearAgo: bare(middle(today - PROFILE.year)),
    // With too few weeks in every window, the newest weeks still give a first number, marked as not current.
    now: bare(now ?? known.at(-1) ?? ends.map(end => middle(end, 1)).findLast(m => m !== null) ?? null),
    history: all.map((m, i) => ({ end: isoOf(ends[i]!), mark: bare(m), tested: !!m })), other: null }
}

/**
 * `threshold` is the best 20 minutes as ridden, with nothing taken off. A best 40 or 60 minutes always
 * holds 20 minutes at least as hard, so this one length covers all three, and it can be compared over the
 * years, which a mix of lengths can't. It is a little higher than the power held for an hour. The threshold
 * estimate of each ride is not used: it comes from a model, belongs to no ride, and can fall by itself.
 */
export function profileOf(all: readonly RideSummary[], result: Result | null, today: string, /** What counts as late, in kJ. Without it, the amount kept with each ride is used, as in R. */ work?: number): Dimension[] {
  const end = dayOf(today), rides = all.filter(r => dayOf(r.date) <= end).sort((a, b) => (a.start ?? a.date).localeCompare(b.start ?? b.date))
  if (!rides.length) return []
  const n = Math.floor((end - dayOf(rides[0]!.date)) / PROFILE.days), ends = Array.from({ length: n + 1 }, (_, i) => end - (n - i) * PROFILE.days)
  const right = rides.filter(r => r.facts && !Object.entries(IMPOSSIBLE).some(([secs, most]) => watts(r, Number(secs)) > most)), bad = spiked(right), clean = right.filter(r => !bad.has(r.id))
  const marks = (from: readonly RideSummary[], value: (r: RideSummary) => number) => from.flatMap((r): Dated[] => { const v = value(r); return v > 0 ? [{ value: v, date: r.date, day: dayOf(r.date), rideId: r.id, indoor: r.indoor }] : [] })
  const effort = (key: Key, from: readonly RideSummary[], value: (r: RideSummary) => number) => effortDimension(key, marks(from, value), end, ends)
  return [effort('sprint', clean, r => watts(r, 5)), effort('oneMinute', clean, r => watts(r, 60)), effort('fiveMinutes', right, r => watts(r, 300)), effort('threshold', right, r => watts(r, 1200)),
    easyDimension(rides, result, end, ends), effort('late', right, r => (work ? afterWork(r)[work / WORK_STEP] : r.facts!.late)?.watts ?? NaN)].filter(d => d !== null)
}
