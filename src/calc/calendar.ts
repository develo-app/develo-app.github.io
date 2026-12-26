// Changes to dates in the rolling week. These are separate from recurring availability.
import { dayOf, dowOf, isInterval, isoOf, type Interval, type Mark, type UsualWeek } from './plan.ts'

export type Placements = Record<string, { session: Interval | 'Easy' | 'Rest'; hours: number }>
export type EventInfo = { name?: string; climb?: string; /** The plan's long ride grows toward this event. */ build?: boolean }

export function eventInfo(v: EventInfo): EventInfo {
  const name = typeof v.name === 'string' ? v.name.trim().slice(0, 100) : ''
  const climb = typeof v.climb === 'string' && v.climb.length <= 512 ? v.climb.trim() : ''
  return { ...(name && { name }), ...(climb && { climb }), ...(v.build === true && { build: true }) }
}

export function readPlacements(value: unknown) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return {}
  const moves: Placements = {}
  for (const [date, v] of Object.entries(value)) {
    if (!Number.isFinite(dayOf(date)) || isoOf(dayOf(date)) !== date || !v) continue
    const { session, hours } = v
    if (session === 'Rest' ? hours === 0 : (session === 'Easy' || isInterval(session)) && typeof hours === 'number' && hours > 0 && hours <= 24)
      moves[date] = { session, hours }
  }
  return Object.keys(moves).length ? { moves } : {}
}

/** Keep moves only where there is still room for them. The caller also checks the final week
 * against the original marks, including races just outside the visible week. */
export function placements(moves: Placements | undefined, start: number, week: UsualWeek, blocked: (date: number) => boolean) {
  const pins: Mark[] = [], picks: Record<string, Interval> = {}
  for (const [iso, { session, hours }] of Object.entries(moves ?? {})) {
    const date = dayOf(iso)
    if (date < start || date >= start + 7) continue
    if (blocked(date)) return null
    const here = Math.min(hours, week.hours[dowOf(date)]!, week.longest)
    if (isInterval(session)) {
      if (here < (week.minimumHard ?? 1)) return null
      pins.push({ date, what: 'hardHere', name: session, hours: here })
      picks[iso] = session
    } else if (session === 'Easy') {
      if (here < .5) return null
      pins.push({ date, what: 'easyHere', hours: here })
    } else pins.push({ date, what: 'dropped' })
  }
  return { pins, picks }
}
