// Compare recorded attempts at one workout. The plan can offer less work when
// a pattern recurs. No pattern adds hard days, raises watts, or predicts fitness.
import { GOAL, type GoalSession } from './adapt.ts'
import { isDecreasing, LIBRARY } from './library.ts'
import { dayOf, type Done, type Interval } from './plan.ts'
import type { WorkoutRecords } from './training.ts'

interface Context { records: WorkoutRecords; done: readonly Done[] }
export interface Spacing { close: number; hard: number; wider: number; steady: number }
export interface WorkoutResponse {
  attempts: number; completed: number; steady: number; hard: number
  /** Mean watts on the earlier and later pairs of full sessions. */
  progression: { from: number; to: number; change: number } | null
  spacing: Spacing | null
}

/** A sprint has no fixed target or expected fade. Decreasing intervals have different lengths. */
export function heldAttempt(id: Interval, s: GoalSession) {
  if (s.done !== s.planned || s.why === 'tooHard') return false
  if (LIBRARY[id].sprint) return true
  if (!s.feel && s.effort !== undefined && s.effort > GOAL.effort) return false
  if (LIBRARY[id].increment && s.target && s.watts < s.target * (1 - GOAL.near)) return false
  return id === 'down' || Math.abs(s.fade) <= GOAL.fell
}

// A missing interval alone cannot tell us why a ride stopped.
function strained(id: Interval, s: GoalSession) {
  if (s.why === 'tooHard') return true
  if (LIBRARY[id].sprint) return false
  // By feel means as hard as possible, so a high effort is expected.
  return !s.feel && (s.effort ?? 0) >= GOAL.tooHard ||
    id !== 'down' && s.done === s.planned && s.fade > GOAL.fell
}

/** Only recorded hard days count. A planned workout is never an observation. */
export function daysSinceHard(done: readonly Done[], date: number) {
  let last = -Infinity
  for (const d of done) if (d.hard && d.date < date && d.date > last) last = d.date
  return date - last
}

export function workoutResponse(id: Interval, c: Context): WorkoutResponse {
  const record = c.records[id], rides = record.attempts
  const complete = rides.filter(s => s.done === s.planned)
  const result: WorkoutResponse = { attempts: rides.length, completed: complete.length,
    steady: rides.filter(s => heldAttempt(id, s)).length, hard: rides.filter(s => strained(id, s)).length,
    progression: null, spacing: null }
  const last = rides[0]
  if (!last || LIBRARY[id].sprint || isDecreasing(id)) return result

  // Indoor and outdoor rides can use different meters.
  // For power and spacing, compare the latest setting and pacing mode only.
  const same = rides.filter(s => s.indoor === last.indoor && !!s.feel === !!last.feel)
  const full = same.filter(s => s.done === s.planned)
  if (LIBRARY[id].increment && full.length >= 4) {
    const pair = (i: number) => Math.round((full[i]!.watts + full[i + 1]!.watts) / 2)
    const from = pair(2), to = pair(0)
    result.progression = { from, to, change: to - from }
  }
  if (same.length < 4) return result

  const pattern: Spacing = { close: 0, hard: 0, wider: 0, steady: 0 }
  for (const s of same) {
    const days = daysSinceHard(c.done, dayOf(s.date))
    if (days === 2) {
      pattern.close++
      if (strained(id, s)) pattern.hard++
    } else if (days >= 3 && days <= 7) {
      pattern.wider++
      if (heldAttempt(id, s)) pattern.steady++
    }
  }
  // Require repeated observations in both groups, with at least two thirds
  // pointing the same way. These thresholds are coaching choices.
  const { close, hard, wider, steady } = pattern
  if (hard >= 2 && steady >= 2 && hard * 3 >= close * 2 && steady * 3 >= wider * 2) result.spacing = pattern
  return result
}

export function spacingText(p: Spacing) {
  return `Two days after a hard ride, ${p.hard} of ${p.close} attempts felt very hard or ended with a power drop. After a gap of 3 to 7 days between hard rides, you finished and held your power in ${p.steady} of ${p.wider}.`
}

/** A short account of the rider's evidence, suitable for a ride or a plan. */
export function responseText(id: Interval, c: Context) {
  const { attempts, completed, progression, hard, spacing } = workoutResponse(id, c)
  if (attempts < 2) return ''
  if (spacing) return spacingText(spacing)
  const base = `You finished ${completed} of ${attempts} recorded attempts.`
  if (progression) return base + ` Your last two full workouts averaged ${progression.to} W during the efforts, compared with ${progression.from} W in the previous two.`
  if (hard >= 2) return base + ` On ${hard} attempts you reported a very hard effort or your power fell by more than ${GOAL.fell}%.`
  if (LIBRARY[id].sprint || id === 'down') return base
  const paced = c.records[id].attempts.filter(s => s.done === s.planned && Math.abs(s.fade) <= GOAL.fell)
  if (paced.length < 2) return base
  const unit = id === '30/15' ? 'sets' : 'intervals'
  return base + ` On ${paced.length} of those rides, power in the first and last ${unit} differed by at most ${GOAL.fell}%.`
}
