import assert from 'node:assert/strict'
import { test } from 'node:test'
import { lastLook, mondayOf, scaleFor, weekOf } from '../src/calc/answer.ts'
import { evaluate, summarize, type Ride } from '../src/calc/evaluate.ts'
import { demoRides, RIDERS, TODAY } from '../src/demo.ts'

const expected = { improving: 'better', steady: 'same', new: 'unknown' } as Record<string, string>
for (const p of RIDERS) test(`demo rider "${p.label}" gets the answer their riding earns`, () => {
  const rides = demoRides(p).map(summarize), r = evaluate(rides, TODAY)!
  assert.equal(r.comparisons[0]!.answer.verdict, expected[p.id])
  // Only the rider with over two years of rides has a second answer.
  assert.deepEqual(r.comparisons.slice(1).map(c => c.answer.verdict), p.weeks > 120 ? ['better'] : [])
})

const ride = (o: Partial<Ride>): Ride => ({ id: 'a', date: '2026-12-01', name: 'x', indoor: true, minutes: 40, stream: null, ...o })
const flat = (v: number, n = 2400) => new Array(n).fill(v)
test('every ride left out has a reason', () => {
  assert.equal(summarize(ride({})).reason, 'noPower')
  assert.equal(summarize(ride({ stream: { watts: flat(150), hr: flat(NaN) } })).reason, 'noHr')
  assert.equal(summarize(ride({ stream: { watts: flat(150, 700), hr: flat(130, 700) } })).reason, 'short')
  assert.equal(summarize(ride({ stream: { watts: flat(150).map((_, i) => i % 60 < 30 ? 300 : 40), hr: flat(130) } })).reason, 'uneven')
  assert.equal(summarize(ride({ stream: { watts: flat(40), hr: flat(130) } })).reason, 'easy')
  assert.equal(summarize(ride({ stream: { watts: flat(150), hr: flat(130).map((_, i) => 110 + i / 60) } })).reason, 'drifting')
  assert.equal(summarize(ride({ stream: { watts: flat(150), hr: flat(130) } })).reason, null)
})

test('no rides, or none with steady riding, gives no answer instead of an error', () => {
  assert.equal(evaluate([], TODAY), null)
  assert.equal(evaluate([summarize(ride({}))], TODAY), null)
  const one = evaluate([summarize(ride({ stream: { watts: flat(150), hr: flat(130) } }))], TODAY)!
  assert.equal(one.comparisons[0]!.answer.verdict, 'unknown')
})

test('rides from the unfinished week do not change the answer', () => {
  const rides = demoRides(RIDERS[0]!).map(summarize), extra = summarize(ride({ id: 'now', date: TODAY, stream: { watts: flat(150), hr: flat(160) } }))
  assert.deepEqual(evaluate([...rides, extra], TODAY)!.comparisons.map(c => c.answer), evaluate(rides, TODAY)!.comparisons.map(c => c.answer))
})

test('weeks start on Monday and looks come every four weeks', () => {
  assert.equal(mondayOf(weekOf('2026-12-16')), '2026-12-14'); assert.equal(mondayOf(weekOf('2026-12-13')), '2026-12-07'); assert.equal(mondayOf(weekOf('2026-12-14')), '2026-12-14')
  const w = weekOf(TODAY); assert.equal(lastLook(lastLook(w)), lastLook(w)); assert.ok(w - lastLook(w) < 4)
  assert.ok(Math.abs(scaleFor(2).same - 5.985) < 1e-9)
})
