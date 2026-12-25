// Easier days after time without riding, after being sick, and after a main race. The sizes are common practice, not tested in
// trials. They only take hours and hard workouts away, and the rider can skip them.
import { isoOf, mondayBefore, type Done } from './plan.ts'
import { groupBy } from './stats.ts'

export const RETURN = {
  /** Days without a ride that count as a break. A rider with fewer than `often` rides a week needs the longer one. */ gap: 10, rareGap: 21, often: 1.5,
  /** From this many days without a ride, two easier weeks instead of one. */ long: 21, /** Sick days that count. Two easy days follow a shorter illness, as in plan.ts. */ sick: 4,
  /** Days without a hard workout, and the share of the usual hours. */ short: { days: 7, easy: 4, share: 0.75 }, first: { days: 7, share: 0.5 }, second: { days: 7, share: 0.75 },
  /** After a main race. A race of `hours` or more takes the longer time. */ race: { hours: 3, days: 3, longer: 5, share: 0.75 } }
export type Cause = 'break' | 'sick' | 'race'
/** `one` marks a week with at most one hard workout, and `feel` a day on which a workout by feel is allowed. */
export interface ReturnDay { date: number; share: number; noHard: boolean; one: boolean; feel: boolean }
export interface Returning { cause: Cause; /** Names this return, so that a rider can skip it. */ key: string; /** Days without a ride, or hours of the race. */ size: number; /** The first day back. */ from: number; /** The last easier day. */ until: number; skipped: boolean; days: ReturnDay[] }
export interface ReturnOptions { /** First sick day and the day the rider had recovered. */ sick?: { from: number; well: number } | null; mainRaces?: readonly number[]; skipped?: readonly string[] }

/** The easier days among the `n` from `start`, or null. `days` are the days ridden. */
export function returning(days: readonly Done[], start: number, o: ReturnOptions = {}, n = 7): Returning | null {
  const ridden = [...new Set(days.filter(d => d.date < start).map(d => d.date))].sort((a, b) => a - b), all: Returning[] = []
  const add = (cause: Cause, key: string, size: number, from: number, plan: (day: number) => Omit<ReturnDay, 'date'> | null) => {
    let until = from; while (plan(until + 1 - from)) until++
    all.push({ cause, key, size, from, until, skipped: (o.skipped ?? []).includes(key), days: Array.from({ length: n }, (_, i) => start + i).flatMap(date => { const d = date >= from ? plan(date - from) : null; return d ? [{ date, ...d }] : [] }) })
  }
  const back = (off: number) => (day: number) => {
    const { short, first, second } = RETURN
    if (off < RETURN.long) return day < short.days ? { share: short.share, noHard: day < short.easy, one: true, feel: false } : null
    return day < first.days ? { share: first.share, noHard: true, one: true, feel: false } : day < first.days + second.days ? { share: second.share, noHard: false, one: true, feel: true } : null
  }
  const sick = o.sick && o.sick.well - o.sick.from >= RETURN.sick ? o.sick : null
  if (sick) {
    const before = ridden.findLast(d => d < sick.from) ?? sick.from - 1, from = ridden.find(d => d >= sick.well) ?? Math.max(start, sick.well)
    add('sick', `sick:${isoOf(sick.well)}`, sick.well - before - 1, from, back(sick.well - before - 1))
  }
  // The latest break, with today as the first day back until there is a ride.
  for (let i = ridden.length; i > 0; i--) {
    const last = ridden[i - 1]!, from = i < ridden.length ? ridden[i]! : start; if (from < start - RETURN.first.days - RETURN.second.days) break
    const before = ridden.filter(d => d <= last && d > last - 56), weeks = Math.max(1, groupBy(before, mondayBefore).size), off = from - last - 1
    // A handful of rides does not say what is usual for this rider.
    if (before.length < 4 || off < (before.length / Math.max(weeks, (last - before[0]! + 1) / 7) < RETURN.often ? RETURN.rareGap : RETURN.gap) || sick && last < sick.well && from >= sick.from) continue
    add('break', `break:${isoOf(last)}`, off, from, back(off)); break
  }
  for (const race of o.mainRaces ?? []) {
    const hours = days.filter(d => d.date === race && race < start).reduce((a, d) => a + d.hours, 0); if (!hours) continue
    const length = hours >= RETURN.race.hours ? RETURN.race.longer : RETURN.race.days
    add('race', `race:${isoOf(race)}`, hours, race + 1, day => day < length ? { share: RETURN.race.share, noHard: true, one: false, feel: true } : null)
  }
  // The one that asks for the longest easy time counts. One the rider skipped is still named, so it can be taken back.
  const open = all.filter(r => r.days.length); return open.filter(r => !r.skipped).sort((a, b) => b.until - a.until)[0] ?? open[0] ?? null
}
