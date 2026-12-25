// Workouts that build up in steps. Threshold and sweet spot progressions add time at the same power, and the decreasing intervals add
// sets. The rider's own workouts decide the step. Going up after one good workout, at most one step in five days, and one step
// back after a workout that was too hard are common coaching practice. No trial has tested these steps.
import { GOAL, type Goal, type GoalSession } from './adapt.ts'
import { isDecreasing, LIBRARY } from './library.ts'
import { dayOf, type Interval } from './plan.ts'
import { heldAttempt } from './response.ts'
import { roundEven } from './stats.ts'

/** The threshold progression is what a rider gets without choosing: training has to grow for fitness to keep growing. */
export const STEADY = { threshold: 'Threshold progression', sweet: 'Sweet spot progression', same: 'Same workouts' }
export type Steady = keyof typeof STEADY
export const STEPS = {
  threshold: ['two', 'three', 'twelve', '3 x 15', 'long'], sweet: ['sweet15', 'sweet20', 'sweet25', 'sweet60'], sets: ['down', 'down2', 'down3']
} as const satisfies Record<string, readonly Interval[]>
export type Ladder = keyof typeof STEPS
/** Where a rider without a recent workout of the kind starts. */
export const STARTS: Record<Ladder, { regular: number; racer: number }> = { threshold: { regular: 1, racer: 2 }, sweet: { regular: 0, racer: 1 }, sets: { regular: 0, racer: 1 } }
export const CLIMB = { /** Days on a step before the next one. */ days: 5 }
const STEADY_IDS: readonly string[] = [...STEPS.threshold, ...STEPS.sweet]
export const isSteady = (id: string | null | undefined): boolean => !!id && STEADY_IDS.includes(id)
/** The weekly rules know one steady workout. Any other counts as that one, so that a week does not get two. */
export const asPlanned = (id: string | null) => isSteady(id) ? '3 x 15' : id

export interface Progress {
  ladder: Ladder; steps: Interval[]; /** The step for this day. */ at: number; /** The step the rider's workouts lead to, before the time available is considered. */ due: number
  code: 'start' | 'up' | 'repeat' | 'week' | 'back' | 'top' | 'chosen'
  /** The workout this follows from. */ last: GoalSession | null; lastStep: number
}
type Sessions = Record<Interval, readonly GoalSession[]>
const valid = (id: Interval, s: GoalSession) => !s.waits && s.why !== 'other' && s.planned === LIBRARY[id].blocks

/** The step due on `day`. `excluded` are days on which the rider was too tired. */
export function progressOn(ladder: Ladder, steps: readonly Interval[], history: Sessions, day: number, start: number, excluded: ReadonlySet<string> = new Set()): Progress | null {
  if (!steps.length) return null
  const top = steps.length - 1, made = (at: number, code: Progress['code'], last: GoalSession | null = null, lastStep = -1): Progress => ({ ladder, steps: [...steps], at, due: at, code, last, lastStep })
  const ridden = steps.flatMap((id, step) => history[id].filter(s => valid(id, s) && !excluded.has(s.date) && dayOf(s.date) < day && dayOf(s.date) > day - GOAL.gap).map(s => ({ s, step, id }))).sort((a, b) => a.s.date.localeCompare(b.s.date))
  const last = ridden.at(-1); if (!last) return made(Math.min(start, top), 'start')
  const { s, step, id } = last, whole = s.done >= s.planned
  // One set to exhaustion is meant to feel as hard as possible, so its rating says nothing against a second set.
  const held = id === 'down' ? whole && s.why !== 'tooHard' : heldAttempt(id, s)
  if (!held) return s.why === 'tooHard' || !whole || !s.feel && (s.effort ?? 0) >= GOAL.tooHard ? step ? made(step - 1, 'back', s, step) : made(0, 'repeat', s, step) : made(step, 'repeat', s, step)
  if (step === top) return made(top, 'top', s, step)
  let first = ridden.length - 1; while (first > 0 && ridden[first - 1]!.step === step) first--
  return day - dayOf(ridden[first]!.s.date) < CLIMB.days ? made(step, 'week', s, step) : made(step + 1, 'up', s, step)
}

/** The target of a threshold step the rider has not ridden lately: the power of the last step, so that only the time goes up. */
export function carriedGoal(id: Interval, goals: Record<Interval, Goal>, history: Sessions, today: number): Goal | null {
  if (!(STEPS.threshold as readonly Interval[]).includes(id)) return null
  const latest = (v: Interval) => history[v].filter(s => dayOf(s.date) <= today && dayOf(s.date) > today - GOAL.gap && valid(v, s)).at(-1)
  const other = STEPS.threshold.flatMap(v => { const s = latest(v); return s ? [{ v, s }] : [] }).sort((a, b) => a.s.date.localeCompare(b.s.date)).at(-1)
  if (!other || other.v === id) return null
  const from = goals[other.v], watts = roundEven(from.change === 'up' ? from.before : from.watts)
  return { watts, change: 'start', code: 'step', from: { ...other.s }, before: watts, lastRaise: null, step: other.v }
}
export const ladderOf = (id: Interval): Ladder | null => isDecreasing(id) ? 'sets' : (STEPS.sweet as readonly Interval[]).includes(id) ? 'sweet' : (STEPS.threshold as readonly Interval[]).includes(id) ? 'threshold' : null
