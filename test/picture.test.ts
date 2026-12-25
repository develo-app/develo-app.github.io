import assert from 'node:assert/strict'
import { test } from 'node:test'
import type { Result } from '../src/calc/evaluate.ts'
import { rankText } from '../src/ui/climb-picture.ts'
import { gainText } from '../src/ui/fitness-picture.ts'
import { lines, type Pen } from '../src/ui/picture.ts'
import type { Road } from '../src/ui/state.ts'

type Time = Road['times'][number]
const time = (secs: number, date: string) => ({ climb: { secs }, ride: { date } }) as unknown as Time
test('the words next to the time are true for the ride that was chosen', () => {
  const fast = time(3000, '2026-12-20'), slow = time(3065, '2026-10-01'), old = time(3100, '2026-08-01'), r = { times: [fast, slow, old] }
  assert.equal(rankText(r, fast, fast, '2026-12-25'), 'New best, ride 3 up this climb'); assert.equal(rankText(r, fast, fast, '2027-03-01'), 'Best of 3')
  assert.equal(rankText(r, slow, fast, '2026-12-25'), '1:05 off the best of 3'); assert.equal(rankText({ times: [fast] }, fast, fast, '2026-12-25'), '')
  assert.equal(rankText({ times: [slow, fast] }, fast, fast, '2026-12-25'), 'Best of 2')
})
const result = (verdict: string, change: number) => ({ hrRef: 135, weeks: [100, 101, 102].map(week => ({ week, status: 'ok', power: 150 })), comparisons: [{ id: 'year', rule: { recent: 8, gap: 0, base: 40, minBase: 1 }, answer: { now: 112, nRecent: 8, nBase: 3, change, verdict } }] }) as unknown as Result
test('a gain, a loss and no change read as they are, and percent hides the watts', () => {
  assert.equal(gainText(result('better', 15), true)!.big, '+15 W'); assert.equal(gainText(result('better', 15), false)!.big, '+10%')
  assert.match(gainText(result('slipping', -15), true)!.under, /^Lower than/); assert.equal(gainText(result('same', 2), true)!.big, 'Steady'); assert.equal(gainText(result('unknown', NaN), true), null)
  for (const watts of [true, false]) for (const t of Object.values(gainText(result('better', 15), watts)!)) assert.doesNotMatch(t, /bpm|135/)
})
test('a long title stays inside the picture', () => {
  const g = { measureText: (t: string) => ({ width: t.length * 10 }) } as unknown as Pen
  assert.deepEqual(lines(g, 'Short', 100, 2), ['Short']); assert.deepEqual(lines(g, 'one two three', 80, 2), ['one two', 'three'])
  for (const t of ['a b c d e f g h i j k l m n o p q', 'Donaudampfschifffahrtsgesellschaft', 'x']) { const l = lines(g, t, 60, 2); assert.ok(l.length <= 2 && l.every(v => v.length <= 6), l.join('|')) }
})
