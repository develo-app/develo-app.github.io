// The weekly plan is the only source for both the day on Now and its export.
import type { RideSummary } from '../calc/evaluate.ts'
import { isoOf, type PlanDay } from '../calc/plan.ts'
import { sum } from '../calc/stats.ts'
import { comingWeek, readKept, workoutOn, type Coming, type Kept, type Workout } from './plan-choices.ts'
import { dayReason } from './plan-words.ts'

export interface Next extends Workout {
  explanation: string; date: string; most: number; before: { date: string; first: number } | null
}

export function scheduled(d: PlanDay, k: Kept, c: Coming): Next {
  const w = workoutOn(d, c), from = w.target?.from
  return { ...w, date: isoOf(d.date), explanation: dayReason(d, c, k) + '.',
    most: Math.max(c.ftp, ...w.steps.map(s => s.watts)),
    before: from ? { date: from.date, first: from.first } : null }
}

/** A recorded ride takes today's place on Now without claiming the rider finished a specific prescription. */
export function recorded(rides: RideSummary[], today: string) {
  const rows = rides.filter(r => r.date === today && !r.commute)
  if (!rows.length) return null
  const main = rows.find(r => r.race) ?? rows.find(r => r.facts?.workout) ?? rows.find(r => r.intervalTag) ?? rows[0]!
  return { main, rows, minutes: sum(rows.map(r => r.minutes)) }
}

/** Always start with today's date even when Plan has moved on to tomorrow. */
export function upcoming(k: Kept, c: Coming) {
  return c.plan.filter(d => d.date < c.today + 7).map(d => scheduled(d, k, c))
}

export function nextWorkout(todayFirst = false): Next | null {
  const k = readKept(), c = comingWeek(k), P = c.plan
  const d = todayFirst ? P[0] : P.find(v => v.kind === 'hard' || v.kind === 'race') ?? P.find(v => v.kind === 'easy')
  return d ? scheduled(d, k, c) : null
}
