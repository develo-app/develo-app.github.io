// Summaries for Now. Compare only matching workouts and state which part of fitness changed.
import type { Comparison, Result, RideSummary } from '../calc/evaluate.ts'
import { workoutId } from '../calc/workouts.ts'
import { explain, firstAnswer, tooClose } from '../words.ts'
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

/** The answer as a heading of its own: how much, and compared with when. */
export function answerTitle(r: Result | null): string {
  if (!r) return headline(r)
  const { id, answer: a } = clearest(r), when = id === 'year' ? 'in the past year' : 'two years ago'
  if (a.verdict === 'better' || a.verdict === 'slipping') return `${Math.round(Math.abs(a.change))} W ${a.change > 0 ? 'higher' : 'lower'} than ${when}`
  return a.verdict === 'same' ? `About the same as ${when}` : headline(r)
}

/** Each comparison in a sentence. */
export const against = (all: Comparison[]) => all.map(({ answer: a, id, rule }) => {
  const earlier = id === 'year' ? `your earlier ${rule.base}-week average` : 'your average two years ago'
  if (a.verdict === 'unknown') return `${tooClose(a) ? 'Too close to call against' : 'Not enough rides yet to compare with'} ${earlier}.`
  if (a.verdict === 'same') return `About the same as ${earlier}.`
  return `${Math.round(Math.abs(a.change))} W ${a.verdict === 'better' ? 'above' : 'below'} ${earlier}.`
}).join(' ')

/** What was measured, and what the heading above it leaves out. */
export function answerText(r: Result | null, today: string): string {
  if (!r) return firstAnswer(today)
  const c = clearest(r), measured = `Power at ${r.hrRef} bpm on steady rides.`
  return `${measured} ${c.answer.verdict === 'unknown' ? explain(r, c).lead : against(r.comparisons.filter(v => v !== c))}`.trim()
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
