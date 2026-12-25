// Summaries for Now. Compare only matching workouts and state which part of fitness changed.
import type { Comparison, Result, RideSummary } from '../calc/evaluate.ts'
import { workoutId } from '../calc/workouts.ts'
import { tooClose } from '../words.ts'
import { plural } from './shared.ts'

export const clearest = (r: Result): Comparison => r.comparisons.find(c => c.answer.verdict === 'better' || c.answer.verdict === 'slipping') ?? r.comparisons.find(c => c.answer.verdict === 'same') ?? r.comparisons[0]!

export const isNewRider = (r: Result) => r.comparisons.every(c => c.answer.verdict === 'unknown' && c.answer.nBase < c.rule.minBase)
const steadyWeeks = (r: Result) => r.weeks.filter(w => w.status === 'ok').length

/** Lead with what was measured, including the heart rate used for the comparison. */
export function headline(r: Result | null): string {
  if (!r) return 'Waiting for steady riding'
  const a = clearest(r).answer, amount = Math.round(Math.abs(a.change))
  if (a.verdict === 'better' || a.verdict === 'slipping') return `${amount} W ${a.change > 0 ? 'higher' : 'lower'} at ${r.hrRef} bpm`
  if (a.verdict === 'same') return `About the same at ${r.hrRef} bpm`
  if (isNewRider(r)) return `${plural(steadyWeeks(r), 'week')} of steady riding`
  return tooClose(a) ? 'Too close to call' : 'Too few recent weeks to compare'
}

/** Compare like efforts indoors or outdoors. An incomplete or ambiguous match still links to its ride. */
export function recentPair(rides: RideSummary[], today: string) {
  const eligible = rides.filter(r => r.date <= today && !r.race && !r.commute && r.facts?.workout)
  const latest = eligible[0]
  if (!latest) return null
  const w = latest.facts!.workout!, id = workoutId(w)
  const before = id && eligible.find(r => {
    const p = r.facts!.workout!
    return r.date < latest.date && r.indoor === latest.indoor && workoutId(p) === id &&
      w.blocks.length === p.blocks.length && w.blocks.every((b, i) => p.blocks[i]!.reps === b.reps)
  })
  return { latest, before }
}
