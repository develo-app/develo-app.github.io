import { eventInfo, type EventInfo } from '../calc/calendar.ts'
import { dayOf, dowOf, isInterval, isoOf, type Interval } from '../calc/plan.ts'
import { FORMATS } from '../calc/training.ts'
import { comingWeek, LIMITS, type Coming, type Kept, type Priority } from './plan-choices.ts'

export type CalendarChange = { ok: false; reason: string } | { ok: true; kept: Kept; after: Coming }
const no = (reason: string): CalendarChange => ({ ok: false, reason })
const preview = (k: Kept): CalendarChange => ({ ok: true, kept: k, after: comingWeek(k) })
export const capacity = (c: Coming, d: number) => Math.floor(Math.min(c.week.hours[dowOf(d)]!, c.week.longest) * 60)

export function resetMoves(k: Kept) {
  const draft = structuredClone(k)
  delete draft.moves
  return preview(draft)
}

/** Replan with this week's dates only. The usual week, time limits and marks stay on their own dates. */
export function moveRide(k: Kept, c: Coming, from: number, to: number, edit: { minutes?: number; session?: Interval } = {}): CalendarChange {
  const a = c.plan.find(d => d.date === from), b = c.plan.find(d => d.date === to)
  if (!a || !b || a === b) return no('Choose two different days in the coming week.')
  if (a.kind !== 'hard' && a.kind !== 'easy') return no('Choose a ride to move.')
  for (const d of [a, b]) {
    if (d.kind === 'race') return no('Edit the event to change its date.')
    if (d.why === 'back' || c.sickFrom !== null && d.date >= c.sickFrom || k.tired.some(t => dayOf(t.date) === d.date) ||
      c.swaps.some(s => s.to === d.date) || k.extra?.date === isoOf(d.date)) return no('This day already has a recovery or training change. Choose another day.')
    if (k.marks[isoOf(d.date)]) return no('This day has a time or availability restriction. Choose another day.')
    if (!capacity(c, d.date)) return no('There is no riding time on that day. You can change your usual week below.')
  }
  const draft = structuredClone(k), origin = isoOf(from), target = isoOf(to)
  const moves = draft.moves ??= {}
  for (const date of Object.keys(moves)) if (!c.moved.includes(dayOf(date))) delete moves[date]
  if (edit.minutes !== undefined) {
    if (!Number.isInteger(edit.minutes) || edit.minutes < 25 || edit.minutes > capacity(c, to))
      return no(`Choose between 25 and ${capacity(c, to)} minutes.`)
    draft.minutes[target] = edit.minutes
  }
  // A chosen format and its target travel together. Daily availability stays put.
  draft.set = draft.set.filter(v => v !== origin && v !== target)
  for (const [ride, date] of [[a, target], [b, origin]] as const) {
    delete draft.picks[date]
    const type = ride.kind === 'hard' && isInterval(ride.session) ? ride.session : ride.kind === 'easy' ? 'Easy' : 'Rest'
    const session = ride === a && isInterval(type) ? edit.session ?? type : type
    const hours = ride === a && edit.minutes !== undefined ? edit.minutes / 60 : ride.usualHours
    moves[date] = { session, hours }
    if (isInterval(session) && session === type && k.set.includes(isoOf(ride.date))) draft.set.push(date)
  }
  const after = comingWeek(draft)
  if (![from, to].every(date => after.moved.includes(date))) {
    const hard = a.kind === 'hard' ? to : b.kind === 'hard' ? from : null
    if (hard !== null) {
      if (c.done.some(d => d.hard && d.date === hard - 1) || c.marks.some(m => m.what === 'race' && Math.abs(m.date - hard) === 1))
        return no('Leave at least one day between a hard workout and another hard ride or race.')
      if (Math.min(draft.minutes[isoOf(hard)] ?? Infinity, capacity(c, hard)) < 60 * (c.used.minimumHard ?? 1))
        return no('There is too little time for a complete interval workout on that day.')
    }
    return no('That move leaves too little time or recovery in your week. Choose a different day.')
  }
  if (after.plan.filter(d => d.kind === 'hard').length > c.plan.filter(d => d.kind === 'hard').length)
    return no('That move would add a hard workout. Choose a different day.')
  if (after.plan.every((d, i) => d.session === c.plan[i]!.session && d.hours === c.plan[i]!.hours && d.blocks === c.plan[i]!.blocks))
    return no('Both days already have the same ride. Choose a different day or change the time.')
  if (edit.session && after.plan[to - c.start]!.session !== edit.session) return no('That workout no longer fits on this day.')
  return { ok: true, kept: draft, after }
}

export interface PlannedEvent extends EventInfo { date: string; priority: Priority; hours: number | null; focus?: 'aerobic' | 'sustain' }

/** All events count as hard days, including a timed attempt on a climb. */
export function changeEvent(k: Kept, c: Coming, event: PlannedEvent | null, previous?: string): CalendarChange {
  const draft = structuredClone(k), build = event?.build ?? (previous ? draft.marks[previous]?.build : undefined)
  if (previous && draft.marks[previous]?.what === 'race') delete draft.marks[previous]
  if (!event) return preview(draft)
  const { date, hours, priority, focus } = event, d = dayOf(date)
  if (!Number.isFinite(d) || isoOf(d) !== date || d < c.start || d > c.start + 365)
    return no('Choose a date in the next year, starting with the first day of this plan.')
  if (draft.marks[date] || k.tired.some(v => v.date === date)) return no('This date already has an event or a restriction. Choose a different date.')
  if (hours !== null && (!Number.isFinite(hours) || hours < LIMITS.race[0] || hours > LIMITS.race[1]))
    return no('Enter an event length between 15 minutes and 24 hours.')
  draft.marks[date] = { what: 'race', hours, priority, ...eventInfo({ ...event, build }) }
  if (focus && event.climb) {
    draft.training.focus = focus
    draft.training.favorite = null
    for (const [date, id] of Object.entries(draft.picks)) if (!FORMATS[focus].includes(id)) delete draft.picks[date]
  }
  return preview(draft)
}
