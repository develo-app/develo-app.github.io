import assert from 'node:assert/strict'
import { test } from 'node:test'
import { summarize } from '../src/calc/evaluate.ts'
import { dayOf, isoOf } from '../src/calc/plan.ts'
import { agreement } from '../src/calc/power-estimates.ts'
import { powerHistory } from '../src/calc/power-history.ts'

const today = '2026-12-16', T = dayOf(today), flat = (secs: number, w: number) => Array<number>(secs).fill(w)
/** One all-out effort in an easy ride, at the power a rider with this CP and W′ can hold. */
const effort = (ago: number, secs: number, cp: number, kj: number, o: { extra?: number; kg?: number } = {}) => ({ ...summarize({ id: `${ago}-${secs}`, date: isoOf(T - ago), name: 'x', indoor: true, minutes: 60, ftp: cp, stream: { watts: [...flat(900, 100), ...flat(secs, Math.round(cp + 1000 * kj / secs + (o.extra ?? 0))), ...flat(900, 100)], hr: flat(1800 + secs, 130) } }), weightKg: o.kg })
const three = (ago: number, cp: number, kj: number, o = {}) => [effort(ago, 180, cp, kj, o), effort(ago + 3, 420, cp, kj, o), effort(ago + 6, 720, cp, kj, o)], meter = { scope: 'all' as const }

test('only six weeks with three qualifying efforts get critical power and W′', () => {
  const x = powerHistory([...three(2, 260, 20), ...three(130, 240, 18), effort(60, 720, 200, 5)], today, true, meter, 70), known = x.filter(p => p.model)
  assert.equal(known.length, 2); assert.ok(Math.abs(known[1]!.model!.cp! - 260) < 2 && Math.abs(known[1]!.model!.reserve! - 20) < 1); assert.ok(Math.abs(known[0]!.model!.cp! - 240) < 2)
  assert.ok(x.at(-1)!.to === today && x.every(p => dayOf(p.to) - dayOf(p.from) === 41)); assert.deepEqual(powerHistory([], today, true, meter), []); assert.deepEqual(powerHistory(three(2, 260, 20), today, false, meter), [])
})
test('an estimate that rests on one ride is not shown', () => {
  const firm = { reason: null, cp: 250, reserve: 20, efforts: [], pairs: [{ cp: 248, reserve: 21 }, { cp: 252, reserve: 19 }] }
  assert.deepEqual(agreement(firm), { cp: true, reserve: true }); assert.deepEqual(agreement({ ...firm, pairs: [{ cp: 240, reserve: 30 }, { cp: 262, reserve: 12 }] }), { cp: true, reserve: false }); assert.deepEqual(agreement({ ...firm, pairs: [{ cp: 230, reserve: 21 }, { cp: 260, reserve: 19 }] }), { cp: false, reserve: true }); assert.deepEqual(agreement({ reason: 'dates', missing: [] }), { cp: false, reserve: false })
})
test('the compound score needs a real test of 5 minutes and a weight, and the ride\'s own weight comes first', () => {
  const at = (rides: ReturnType<typeof effort>[], kg?: number) => powerHistory(rides, today, true, meter, kg).at(-1)!.score
  assert.equal(at([effort(2, 300, 250, 15)]), null); const s = at([effort(2, 300, 250, 15)], 75)!; assert.equal(Math.round(s.value), Math.round(300 * 300 / 75)); assert.equal(s.own, false)
  assert.equal(at([effort(2, 300, 250, 15, { kg: 60 })], 75)!.kg, 60); assert.equal(at([effort(2, 300, 200, 15), effort(100, 300, 250, 15)], 75), null, 'an easy 5 minutes is not a test')
})
