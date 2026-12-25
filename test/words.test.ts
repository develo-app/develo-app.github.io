import assert from 'node:assert/strict'
import { test } from 'node:test'
import { mondayOf, RULE, weekOf } from '../src/calc/answer.ts'
import type { Comparison, Result, RideRow } from '../src/calc/evaluate.ts'
import { answerText, answerTitle, headline } from '../src/ui/now-summary.ts'
import { canCount, day, explain, firstAnswer, firstPossibleLook, likelyRange, lookDate, noLongAnswer, suggest, summary, titleOf, whyNot } from '../src/words.ts'

const result = (a: Partial<Comparison['answer']>, weeks: Partial<Result['weeks'][0]>[] = []): Result => ({ hrRef: 130, corrections: { slope: 3, temp: 0, tempRef: 15, indoor: 0, nTempWeeks: 0, nMixedWeeks: 0 }, weeks: weeks as Result['weeks'], nextLook: 2972,
  comparisons: [{ id: 'year', rule: RULE, rides: [], answer: { now: 2968, nRecent: 8, nBase: 20, change: 0, half: 9, likely: 5, verdict: 'unknown', ...a } }] })

test('each answer says which way and how much', () => {
  assert.match(explain(result({ change: 12, verdict: 'better' })).lead, /12 W more at 130 bpm/)
  assert.match(explain(result({ change: 12, verdict: 'better' })).detail, /4 bpm lower.*between 7 W and 17 W higher/)
  assert.match(explain(result({ change: -12, verdict: 'slipping' })).lead, /12 W less/)
  assert.match(explain(result({ change: -12, verdict: 'slipping' })).detail, /4 bpm higher.*between 7 W and 17 W lower/)
})
test('without an answer the rider hears whether rides are missing or the change is too close to call', () => {
  const few = result({ nBase: 0, change: NaN, half: NaN, likely: NaN }), close = result({ change: 5, likely: 7, half: 12.5 })
  assert.equal(titleOf(few.comparisons[0]!.answer), 'Not enough rides yet'); assert.equal(titleOf(close.comparisons[0]!.answer), 'Too close to call')
  assert.match(explain(close).lead, /too close to call/); assert.match(explain(close).detail, /^Your steady power is likely between 2 W lower and 12 W higher\. This range has a confidence level of 95%\. .*about 13 W/)
  assert.equal(likelyRange(result({ change: 4, likely: 4.2 }).comparisons[0]!.answer), 'between no change and 8 W higher')
  assert.equal(headline(few), '0 weeks of steady riding'); assert.equal(headline(close), 'Too close to call')
})
test('the heading of Fitness progress says how much and compared with when, and the text adds the rest', () => {
  assert.equal(answerTitle(result({ change: 12.4, verdict: 'better' })), '12 W higher than in the past year'); assert.equal(answerTitle(result({ change: -12, verdict: 'slipping' })), '12 W lower than in the past year')
  assert.equal(answerTitle(result({ change: 1, verdict: 'same' })), 'About the same as in the past year'); assert.equal(answerTitle(result({ change: 5, likely: 7 })), 'Too close to call')
  assert.equal(answerTitle(null), 'Waiting for steady riding'); assert.ok(answerText(null, '2026-12-01').length > 20)
  // The clear answer is against two years ago, so the text has to mention the unclear one.
  const both = result({ change: 5, likely: 7 }); both.comparisons.push({ ...both.comparisons[0]!, id: 'twoYears', answer: { ...both.comparisons[0]!.answer, change: 28, verdict: 'better' } })
  assert.equal(answerTitle(both), '28 W higher than two years ago'); assert.equal(answerText(both, '2026-12-01'), `Power at 130 bpm on steady rides. Too close to call against your earlier ${RULE.base}-week average.`)
  assert.match(answerText(result({ change: 5, likely: 7 }), '2026-12-01'), /^Power at 130 bpm on steady rides\. .*too close to call/)
})
test('a range that leaves out zero without reaching the size for an answer is never shown as an answer', () => {
  for (const [change, way] of [[7, 'higher'], [-7, 'lower']] as const) {
    const r = result({ change, likely: 5 }), t = explain(r); assert.match(t.lead, /too close to call/); assert.ok(t.detail.startsWith(`Your steady power was about 7 W ${way}. An answer of`))
    for (const text of [t.lead, t.detail, titleOf(r.comparisons[0]!.answer), headline(r), summary(r)]) assert.doesNotMatch(text, /probably|between|certain|confidence/i)
    assert.equal(titleOf(r.comparisons[0]!.answer), 'Too close to call'); assert.equal(headline(r), 'Too close to call')
  }
})
test('a tired-looking drop in heart rate is never presented as proof', () => {
  for (const v of ['better', 'slipping'] as const) assert.match(explain(result({ change: 12, verdict: v })).detail, /tired or sick/)
})
test('a new rider hears when the first answer could come', () => {
  const r = result({ nBase: 0 }, [2960, 2961, 2962, 2963, 2964, 2965].map(week => ({ week, status: 'ok' })))
  assert.equal(firstPossibleLook(r), 2980); assert.equal(weekOf(lookDate(2980)), 2981); assert.match(explain(r).detail, /6 weeks with enough steady riding.*earliest date/)
})
test('with fewer good weeks than needed there is still an earliest date', () => {
  // Weeks 2969 to 2971 are open, so the fifth good week can be 2972 at the earliest, and 16 more are needed after it.
  const r = { ...result({ nBase: 0, change: NaN }, [{ week: 2967, status: 'ok' }]), done: 2968 }
  assert.equal(firstPossibleLook(r), 2988); assert.match(explain(r).detail, new RegExp(`1 week with .*at least 5, and 16 more weeks.* ${day(lookDate(2988), true)} is the earliest`))
  assert.match(firstAnswer(mondayOf(2969)), new RegExp(`5 weeks .* ${day(lookDate(2992), true)}`))
  assert.match(explain({ ...result({ nRecent: 1, change: NaN }, Array.from({ length: 30 }, (_, i) => ({ week: 2925 + i, status: 'ok' as const }))), done: 2968 }).detail, /1 of the latest 8 weeks.* is the earliest date for an answer/)
})
test('a ride outside the comparison says from when it can count, or why it is too old', () => {
  const c = result({}).comparisons[0]!, row = (week: number, more = {}) => ({ week, period: 'other', counted: false, reason: null, weekStatus: null, ...more }) as unknown as RideRow
  for (const week of [2969, 2972]) assert.equal(whyNot(row(week), c), `Can count from the update on ${day(lookDate(2972))}`)
  assert.equal(whyNot(row(2955), c), 'From the weeks between the two periods'); assert.equal(whyNot(row(2900), c), 'From before the earlier period')
  assert.equal(canCount(row(2970, { reason: 'uneven' }), c), null); assert.equal(whyNot(row(2970, { reason: 'uneven' }), c), 'Power was not steady')
})
test('the suggestion fits the reason', () => {
  assert.match(suggest(result({ nRecent: 1 }, [{ week: 2965, status: 'narrow' }, { week: 2966, status: 'narrow' }]), 200).title, /harder 10 minutes/)
  assert.match(suggest(result({ nRecent: 1 }, [{ week: 2965, status: 'few' }]), 200).title, /Two steady rides/)
  assert.match(suggest(result({}), 230).text, /115 W .* 140 W/)
})
test('the summary puts the clear answer first and claims nothing for an unclear one', () => {
  const r = result({ change: 7 }); r.comparisons.push({ ...r.comparisons[0]!, id: 'twoYears', answer: { ...r.comparisons[0]!.answer, change: 20, verdict: 'better' } })
  assert.equal(summary(r), 'Better than two years ago. Too close to call against the past year.')
})
test('a rider without rides from two years ago is told what is missing, with no date far ahead', () => {
  const t = noLongAnswer(result({}, [2930, 2931].map(week => ({ week, status: 'ok' as const }))))
  assert.match(t.detail, /At least 5 weeks .* you have none\.$/); assert.doesNotMatch(t.detail, /could come/)
})
