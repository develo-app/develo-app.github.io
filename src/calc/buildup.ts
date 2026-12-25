// Building up to the weekly hours a rider wants. No trial has tested a rate for this in cyclists, so the steps are cautious choices, and
// each week starts from what was ridden the week before. A rider who has held about these hours before takes larger steps than one
// who has not, even when both ride the same amount now. docs/adaptive-intervals.md has the evidence.
import { mondayBefore, type Done, type UsualWeek } from './plan.ts'
import { groupBy, sum } from './stats.ts'

export const PACES = { gentle: 0.10, quick: 0.20 } as const
export type Pace = keyof typeof PACES
export const BUILD = {
  /** The smallest step, in hours. */ least: 0.5, /** A week this far below the one before counts as a low week. */ low: 0.8, /** One very long week does not set the level by itself. */ jump: 1.3,
  /** Hours count as held before when this many weeks in a row averaged at least this share of the target, within these years. */ held: { weeks: 8, share: 0.8, years: 3 },
  /** Most weeks drawn ahead. */ ahead: 16
}
const quarter = (h: number) => Math.round(4 * h + 1e-6) / 4
/** Hours in each week from Monday to Sunday, by its Monday. */
export const weekHours = (days: readonly Done[]) => new Map([...groupBy(days, d => mondayBefore(d.date))].map(([w, x]) => [w, sum(x.map(d => d.hours))]))

export interface Held { from: number; to: number; hours: number }
/** The best stretch of eight weeks in the last three years, weeks without riding included. */
export function bestStretch(days: readonly Done[], today: number): Held | null {
  const weeks = weekHours(days), monday = mondayBefore(today), n = BUILD.held.weeks, first = Math.max(monday - 364 * BUILD.held.years, Math.min(...weeks.keys())); let best: Held | null = null
  for (let end = monday - 7; end - 7 * (n - 1) >= first; end -= 7) {
    const hours = sum(Array.from({ length: n }, (_, i) => weeks.get(end - 7 * i) ?? 0)) / n
    if (hours > (best?.hours ?? 0)) best = { from: end - 7 * (n - 1), to: end + 6, hours }
  }
  return best
}
/** The hours the next week starts from. `skip` are Mondays of weeks that were easier on purpose. */
export function levelOf(days: readonly Done[], today: number, skip: ReadonlySet<number> = new Set()): number {
  const weeks = weekHours(days), monday = mondayBefore(today), x: number[] = []
  for (let w = monday - 7; x.length < 3 && w >= monday - 42; w -= 7) if (!skip.has(w)) x.push(weeks.get(w) ?? 0)
  const [last = 0, before = 0, third = 0] = x, usual = Math.max(before, third)
  if (last < BUILD.low * before) return (last + before) / 2
  return usual > 0 ? Math.min(last, BUILD.jump * usual) : last
}
// ---- power after time off ----
/** Share of the last known power after this many days without any ride. The falls in the studies were about 4 percent of VO2max in up to 30 days and 9 percent
    after longer, and about 12 percent of threshold power in 10 elite cyclists after 5 weeks. They differ between riders, so the first workout by feel sets the target again. */
export const RESTED = [[56, 0.9], [28, 0.92], [14, 0.96]] as const
export interface Rested { share: number; days: number; /** The last ride before the time off. */ since: number }
/** Time off that no hard day has followed yet, within the last six weeks. */
export function restedSince(days: readonly Done[], start: number): Rested | null {
  const x = [...new Set(days.filter(d => d.date < start).map(d => d.date))].sort((a, b) => a - b)
  for (let i = x.length; i > 0; i--) {
    const last = x[i - 1]!, back = i < x.length ? x[i]! : start, off = back - last - 1; if (back < start - 42) return null
    if (days.some(d => d.hard && d.date === last)) { if (off < RESTED[2][0]) return null }
    const share = RESTED.find(([n]) => off >= n)?.[1]; if (share) return { share, days: off, since: last }
  }
  return null
}

export interface Target { hours: number; /** Null follows the rider's history. */ pace: Pace | null }
export interface BuildUp {
  target: number; pace: Pace; chosen: boolean; /** The stretch that shows the rider has held about these hours. */ held: Held | null
  /** Hours the steps start from, and hours for this week. */ level: number; now: number; /** Hours by Monday, from this week until the target. */ path: { week: number; hours: number }[]; reached: boolean
}
export const stepUp = (level: number, pace: Pace, target: number) => Math.min(target, Math.max(quarter(level * (1 + PACES[pace])), quarter(level) + BUILD.least))
/** `easier` gives the hours of the coming weeks while the rider returns from a break. */
export function buildUp(days: readonly Done[], today: number, t: Target, o: { skip?: ReadonlySet<number>; easier?: readonly number[] } = {}): BuildUp {
  const best = bestStretch(days, today), held = best && best.hours >= BUILD.held.share * t.hours ? best : null, pace = t.pace ?? (held ? 'quick' : 'gentle'), level = levelOf(days, today, o.skip), monday = mondayBefore(today)
  const path: BuildUp['path'] = []; let hours = level
  for (let i = 0; i < BUILD.ahead; i++) { hours = o.easier?.[i] !== undefined ? Math.min(t.hours, quarter(o.easier[i]!)) : stepUp(hours, pace, t.hours); path.push({ week: monday + 7 * i, hours }); if (hours >= t.hours) break }
  return { target: t.hours, pace, chosen: t.pace !== null, held, level, now: path[0]!.hours, path, reached: level >= 0.95 * t.hours }
}
/** The usual week with other hours. Each day grows or shrinks alike, and a usual hard day keeps enough time for a workout. The longest ride grows in
    small steps from the longest of the last 30 days. */
export function scaleWeek(S: UsualWeek, target: number, now: number, longestLately: number, pace: Pace): UsualWeek {
  const full = Math.max(1e-9, sum(S.hours)), days = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'] as const
  const at = (total: number) => S.hours.map((h, k) => { if (!h) return 0; const v = Math.max(0.5, quarter(h * total / full)); return S.hardDays.includes(days[k]!) && h >= 1 ? Math.max(1, v) : v })
  const most = Math.max(S.longest * Math.max(1, target / full), ...at(target)), step = longestLately > 0 ? Math.max(longestLately * (1 + PACES[pace]), longestLately + BUILD.least) : most * now / target
  return { ...S, hours: at(Math.max(now, 0.5)), total: now, longest: Math.max(1, Math.min(most, quarter(step))) }
}
