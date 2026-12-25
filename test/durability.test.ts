import assert from 'node:assert/strict'
import { test } from 'node:test'
import { afterWork, durabilityLevels, isWork, lateShare, suggestedFor, suggestedWork } from '../src/calc/durability.ts'
import { summarize } from '../src/calc/evaluate.ts'
import { cleanSettings } from '../src/ui/settings.ts'

const flat = (secs: number, w: number) => Array<number>(secs).fill(w)
const ride = (date: string, watts: number[], ftp = 250) => summarize({ id: date, date, name: date, indoor: true, minutes: watts.length / 60, ftp, stream: { watts, hr: flat(watts.length, 130) } })
// 5 hard minutes first, then two hours at 150 W (1,080 kJ), then 5 minutes a little lower.
const long = ride('2026-12-01', [...flat(600, 100), ...flat(300, 300), ...flat(7200, 150), ...flat(300, 270), ...flat(300, 100)])

test('an effort is late when it starts after the chosen work, for 1, 5 and 20 minutes', () => {
  assert.equal(afterWork(long)[0]!.watts, 300); assert.equal(afterWork(long)[4]!.watts, 270); assert.equal(afterWork(long, 60)[4]!.watts, 270); assert.equal(Math.round(lateShare(long, 1000)), 90)
  assert.ok(afterWork(long, 1200)[2]!.watts > 170); assert.equal(afterWork(long)[10], undefined); assert.ok(Number.isNaN(lateShare(long, 2500)))
  // The minutes above FTP before it: the first hard effort.
  assert.equal(afterWork(long)[4]!.hard, 300); assert.equal(afterWork(long)[0]!.hard, 0)
})
test('the table compares with the best of all rides and counts the rides that got that far', () => {
  const short = ride('2026-12-05', [...flat(600, 100), ...flat(300, 330), ...flat(900, 120)]), x = durabilityLevels([long, short])
  assert.equal(x[0]!.best[300]!.watts, 330); assert.equal(x[0]!.rides, 2); const four = x.find(l => l.kj === 1000)!; assert.equal(four.rides, 1); assert.equal(four.best[300]!.watts, 270); assert.equal(Math.round(four.best[300]!.share), 82)
  for (const secs of [60, 300, 1200] as const) x.reduce((a, l) => { const w = l.best[secs]?.watts ?? 0; assert.ok(w <= a); return w }, Infinity)
  assert.deepEqual(durabilityLevels([]), []); assert.equal(durabilityLevels([ride('2026-12-06', [...flat(3000, 100), NaN, ...flat(3000, 100)])]).length > 0, true)
})
test('the suggested amount is one the rider reaches, and only sensible amounts are kept', () => {
  assert.deepEqual([suggestedWork(250), suggestedWork(320), suggestedWork(NaN), suggestedWork(90)], [1000, 1250, 1000, 500])
  const some = ['01', '02', '03'].map(d => ride(`2026-12-${d}`, flat(5400, 140))); assert.equal(suggestedFor(some, '2026-01-01', 250), 500); assert.equal(suggestedFor([], '2026-01-01', 250), 1000)
  assert.deepEqual([isWork(2000), isWork(2100), isWork(0), isWork('2000')], [true, false, false, false])
  assert.equal(cleanSettings({ riders: { own: { late: 3000 } } }).riders.own!.late, 3000); assert.equal(cleanSettings({ riders: { own: { late: 7 } } }).riders.own, undefined)
})
