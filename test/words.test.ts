import assert from 'node:assert/strict'
import { test } from 'node:test'
import { RULE, weekOf } from '../src/calc/answer.ts'
import type { Comparison, Result } from '../src/calc/evaluate.ts'
import { explain, firstPossibleLook, lookDate, noLongAnswer, suggest, summary } from '../src/words.ts'

const result = (a: Partial<Comparison['answer']>, weeks: Partial<Result['weeks'][0]>[] = []): Result => ({ hrRef: 130, corrections: { slope: 3, temp: 0, tempRef: 15, indoor: 0, nTempWeeks: 0, nMixedWeeks: 0 }, weeks: weeks as Result['weeks'], nextLook: 2972,
  comparisons: [{ id: 'year', rule: RULE, rides: [], answer: { now: 2968, nRecent: 8, nBase: 20, change: 0, half: 9, likely: 5, verdict: 'unknown', ...a } }] })

test('each answer says which way and how much', () => {
  assert.match(explain(result({ change: 12, verdict: 'better' })).lead, /12 W more at 130 bpm/)
  assert.match(explain(result({ change: 12, verdict: 'better' })).detail, /4 bpm lower.*\+7 and \+17 W/)
  assert.match(explain(result({ change: -12, verdict: 'slipping' })).lead, /12 W less/)
  assert.match(explain(result({ change: -12, verdict: 'slipping' })).detail, /4 bpm higher.*−17 and −7 W/)
  assert.match(explain(result({ change: 7 })).lead, /7 W higher .* rule out chance/)
  assert.match(explain(result({ change: -7 })).lead, /7 W lower/)
})
test('an unclear change is not given a range that leaves out zero', () => {
  assert.doesNotMatch(explain(result({ change: 7, likely: 5 })).detail, /between/)
})
test('a tired-looking drop in heart rate is never presented as proof', () => {
  for (const v of ['better', 'slipping'] as const) assert.match(explain(result({ change: 12, verdict: v })).detail, /tired or sick/)
})
test('a new rider hears when the first answer could come', () => {
  const r = result({ nBase: 0 }, [2960, 2961, 2962, 2963, 2964, 2965].map(week => ({ week, status: 'ok' })))
  assert.equal(firstPossibleLook(r), 2980); assert.equal(weekOf(lookDate(2980)), 2981); assert.match(explain(r).detail, /6 weeks with enough steady riding/)
})
test('the suggestion fits the reason', () => {
  assert.match(suggest(result({ nRecent: 1 }, [{ week: 2965, status: 'narrow' }, { week: 2966, status: 'narrow' }]), 200).title, /harder 10 minutes/)
  assert.match(suggest(result({ nRecent: 1 }, [{ week: 2965, status: 'few' }]), 200).title, /Two steady rides/)
  assert.match(suggest(result({}), 230).text, /115 W .* 140 W/)
})
test('the summary puts the clear answer first and claims nothing for an unclear one', () => {
  const r = result({ change: 7 }); r.comparisons.push({ ...r.comparisons[0]!, id: 'twoYears', answer: { ...r.comparisons[0]!.answer, change: 20, verdict: 'better' } })
  assert.equal(summary(r), 'Better than two years ago. Too early to tell against the past year.')
})
test('a rider without rides from two years ago is told what is missing, with no date far ahead', () => {
  const t = noLongAnswer(result({}, [2930, 2931].map(week => ({ week, status: 'ok' as const }))))
  assert.match(t.detail, /At least 5 weeks .* you have none\.$/); assert.doesNotMatch(t.detail, /could come/)
})
