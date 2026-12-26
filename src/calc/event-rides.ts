// The longest ride of each week on the way to an event. It grows by the same steps as the weekly hours, starts from what was ridden in the
// last 30 days, comes to its longest ride in the last week it can, and stops before the taper. That a longer ride helps on a long day is common coaching practice. No trial has tested these numbers.
import { stepUp, type Pace } from './buildup.ts'
import { dowOf, mondayBefore, type Done, type UsualWeek } from './plan.ts'

export const LONG = {
  /** The longest ride to reach, as a share of the length of the event, and never more than this many hours. */ share: 0.8, most: 5,
  /** Events shorter than this need no long rides of their own. */ least: 1.5, /** Days looked back for the longest ride. */ days: 30,
  /** Days before the event without a growing long ride. */ before: { A: 14, B: 7, C: 7 }, /** Weeks drawn at most. */ ahead: 26
}
const quarter = (h: number) => Math.round(4 * h + 1e-6) / 4
export interface LongRides {
  /** Hours of the longest ride to reach. */ goal: number; /** Longest ride in the 30 days before this week. */ from: number
  /** By Monday, up to the last week before the easier days. `done` is set for this week once a ride was that long. */ path: { week: number; hours: number; done?: boolean }[]
  /** The longest ride at the end of the path. */ reached: number; enough: boolean
}
/** Null when nothing can be said: no rides lately, a short event, or no whole week left. */
export function longRides(days: readonly Done[], today: number, event: { date: number; hours: number; priority: 'A' | 'B' | 'C' }, pace: Pace = 'gentle'): LongRides | null {
  const monday = mondayBefore(today), top = (a: number, b: number) => days.reduce((m, d) => d.date >= a && d.date < b ? Math.max(m, d.hours) : m, 0), from = top(monday - LONG.days, monday), now = top(monday, today + 1)
  if (event.hours < LONG.least || !from && !now) return null
  const goal = Math.max(1, quarter(Math.min(LONG.most, LONG.share * event.hours))), path: LongRides['path'] = [], weeks = Math.min(LONG.ahead, Math.floor((event.date - LONG.before[event.priority] - 6 - monday) / 7) + 1), begin = from || now; let hours = begin
  for (let i = 0; i < weeks; i++) {
    const week = monday + 7 * i
    // With time to spare the steps are smaller, so that the longest ride comes last. A rider who already rides this far keeps doing so.
    hours = begin >= goal ? goal : Math.max(quarter(hours), Math.min(stepUp(hours, pace, goal), quarter(begin + (goal - begin) * (i + 1) / weeks)))
    if (week === monday && now >= hours) { path.push({ week, hours: quarter(now), done: true }); hours = now } else path.push({ week, hours })
  }
  if (!path.length) return null
  const reached = Math.max(from, ...path.map(p => p.hours)); return { goal, from, path, reached, enough: reached >= goal }
}

/** The usual week with the long ride of the path on its longest day. Days without riding time stay free, and the other days stay as they are. */
export function withLongRide(S: UsualWeek, start: number, path: LongRides['path']): UsualWeek {
  const most = Math.max(...S.hours); if (!(most > 0)) return S
  // Of two equally long days the later one in the week is taken, which is on the weekend for most riders.
  const dow = S.hours.lastIndexOf(most), date = start + (dow - dowOf(start) + 7) % 7, p = path.find(v => v.week === mondayBefore(date)); if (!p || p.done || p.hours <= Math.min(most, S.longest)) return S
  return { ...S, hours: S.hours.map((h, i) => i === dow ? p.hours : h), longest: Math.max(S.longest, p.hours), total: S.total + p.hours - Math.min(most, S.longest) }
}
