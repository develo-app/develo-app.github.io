import './fixed-date.ts'
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { bestStretch, buildUp, levelOf, restedSince, scaleWeek } from '../src/calc/buildup.ts'
import { drift, DRIFT } from '../src/calc/drift.ts'
import type { RideSummary } from '../src/calc/evaluate.ts'
import { dayOf, isoOf, mondayBefore, planFaults, STARTER, type Done } from '../src/calc/plan.ts'
import { returning } from '../src/calc/returning.ts'
import { cleanPlan, comingWeek, defaultPlan, workoutOn, type Kept } from '../src/ui/plan-choices.ts'

const today = '2026-12-28', day = dayOf(today), rep = (h: number, n: number) => Array<number>(n).fill(h)
/** Weekly hours, newest week first, in three rides. */
const rode = (weeks: number[]): Done[] => weeks.flatMap((h, i) => h ? [1, 3, 5].map(k => ({ date: mondayBefore(day) - 7 * (i + 1) + k, hours: h / 3, hard: false, type: null })) : []).sort((a, b) => a.date - b.date)

test('two riders with the same hours now get steps that fit what they rode before', () => {
  const fresh = buildUp(rode(rep(4, 16)), day, { hours: 8, pace: null }), back = buildUp(rode([...rep(4, 8), ...rep(9, 40)]), day, { hours: 8, pace: null })
  assert.deepEqual([fresh.pace, back.pace, fresh.level, back.level], ['gentle', 'quick', 4, 4]); assert.equal(fresh.held, null); assert.ok(back.held!.hours > 8.9)
  assert.ok(back.path.length < fresh.path.length); assert.equal(back.path.at(-1)!.hours, 8); assert.ok(fresh.path.every((p, i) => !i || p.hours > fresh.path[i - 1]!.hours))
  assert.equal(buildUp(rode([...rep(4, 8), ...rep(9, 40)]), day, { hours: 8, pace: 'gentle' }).pace, 'gentle'); assert.equal(buildUp(rode(rep(8, 10)), day, { hours: 8, pace: null }).reached, true)
})
test('the next week starts from the hours that were ridden', () => {
  assert.equal(levelOf(rode([6, 5, 5]), day), 6); assert.equal(levelOf(rode([2, 6, 5]), day), 4, 'a low week leads down'); assert.equal(levelOf(rode([12, 5, 5]), day), 6.5, 'one huge week does not set the level')
  assert.equal(levelOf(rode([3, 6, 5]), day, new Set([mondayBefore(day) - 7])), 6, 'an easier week on purpose is passed over'); assert.equal(levelOf([], day), 0); assert.equal(buildUp([], day, { hours: 5, pace: null }).now, 0.5)
})
test('days and the longest ride grow with the week, and a hard day keeps time for a workout', () => {
  const S = { ...STARTER, hours: [0, 1.5, 0, 1.5, 0, 3, 0], total: 6, longest: 3, hardDays: ['Tue', 'Sat'] as typeof STARTER.hardDays }, W = scaleWeek(S, 9, 4, 1.5, 'gentle')
  assert.deepEqual([W.total, W.hours[1], W.hours[3], W.hours[5], W.longest], [4, 1, 1, 2, 2]); const top = scaleWeek(S, 9, 9, 4.5, 'quick'); assert.deepEqual(top.hours, [0, 2.25, 0, 2.25, 0, 4.5, 0]); assert.equal(top.longest, 4.5)
})
test('time off lowers the targets until a hard day follows, and riding less does not', () => {
  const off = (n: number) => restedSince(rode(rep(6, 20)).filter(d => d.date < day - n), day)
  assert.deepEqual([off(1), off(20)?.share, off(35)?.share, off(70)?.share], [null, 0.96, 0.92, 0.9]); assert.equal(restedSince(rode([1, 1, 1, 8]), day), null)
  const after = [...rode(rep(6, 20)).filter(d => d.date < day - 30), { date: day - 3, hours: 1, hard: false, type: null }]; assert.ok(restedSince(after, day)); assert.equal(restedSince([...after, { date: day - 1, hours: 1, hard: true, type: null }], day), null)
  assert.equal(bestStretch(rode(rep(6, 3)), day), null)
})
test('a longer break or a worse sickness has a slower return', () => {
  const ride = rode(rep(6, 30)), length = (n: number) => { const r = returning(ride.filter(d => d.date < day - n), day, {}, 60); return r ? r.days.length : 0 }
  assert.deepEqual([length(5), length(14), length(30), length(70)], [0, 7, 14, 28])
  const sick = (days: number, how: 'mild' | 'strong' | null) => { const r = returning(ride.filter(d => d.date < day - days), day, { sick: { from: day - days, well: day, how } }, 60); return r ? [r.days.length, r.days.filter(d => d.noHard).length, r.days[0]!.share] : null }
  assert.equal(sick(2, 'mild'), null); assert.deepEqual(sick(2, 'strong'), [14, 7, 0.5]); assert.deepEqual(sick(6, 'mild'), [4, 2, 0.75]); assert.deepEqual(sick(6, null), [7, 4, 0.75])
})
test('easier days while tired run until the heart rate is normal, and never past two weeks', () => {
  const ride = rode(rep(6, 30)), at = (ago: number, high: boolean | null, over: number | null = null) => returning(ride, day, { strain: { on: day - ago, high, over } }, 30)
  assert.ok(at(0, true)!.days[0]!.noHard); assert.ok(at(9, true)!.days[0]!.noHard); assert.equal(at(14, true), null)
  const better = at(5, false, day - 1)!; assert.equal(better.days[0]!.noHard, false); assert.equal(better.days.length, 2); assert.equal(at(9, false, day - 4), null); assert.equal(at(8, null), null, 'without new rides it ends by itself')
})

const ride = (ago: number, hr: number, o: { watts?: number; indoor?: boolean; temp?: number } = {}) => ({ id: `r${ago}`, date: isoOf(day - ago), name: '', indoor: o.indoor ?? true, minutes: 60, race: false, commute: false, ftp: 250, facts: null, basics: null, climbs: [], windows: Array.from({ length: 6 }, () => ({ w: o.watts ?? 160, hr, kj: 100, temp: o.temp ?? NaN })) }) as unknown as RideSummary
const usual = [16, 18, 21, 24, 27, 30, 33].map((a, i) => ride(a, 130 + (i % 3) - 1))
test('a higher heart rate has to show on several rides in a row', () => {
  const state = (x: RideSummary[]) => drift([...usual, ...x], today)?.state ?? null
  assert.equal(state([ride(1, 138), ride(3, 137), ride(6, 136)]), 'high'); assert.equal(state([ride(1, 142), ride(3, 141)]), null, 'two rides are too few')
  assert.notEqual(state([ride(1, 129), ride(3, 142), ride(6, 141)]), 'high', 'the last ride was normal'); assert.equal(state([ride(1, 130), ride(3, 131), ride(6, 130)]), 'normal'); assert.equal(state([ride(1, 118), ride(3, 119), ride(6, 118)]), 'normal', 'a lower heart rate is never a question')
  assert.equal(state([ride(1, 138, { watts: 183 }), ride(3, 138, { watts: 183 }), ride(6, 138, { watts: 183 })]), 'normal', 'more power explains it'); assert.equal(state([ride(1, 140, { indoor: false }), ride(3, 140, { indoor: false }), ride(6, 140, { indoor: false })]), null, 'indoor and outdoor rides are not mixed')
  assert.equal(drift(usual.slice(0, DRIFT.earlier - 1).concat([ride(1, 140), ride(3, 140), ride(6, 140)]), today), null)
})
test('hot rides outdoors do not count, and the change after an answer is read from later rides', () => {
  const out = usual.map((_, i) => ride(16 + 3 * i, 130, { indoor: false, temp: 15 })), hot = [1, 3, 6].map(a => ride(a, 140, { indoor: false, temp: 30 })); assert.equal(drift([...out, ...hot], today), null)
  const later = drift([...usual, ride(8, 139), ride(6, 138), ride(3, 131), ride(1, 130)], today, { since: day - 5 }); assert.equal(later?.state, 'normal')
})
test('the new choices are kept, and nonsense is dropped', () => {
  const v = cleanPlan({ target: { hours: 8, pace: 'quick' }, illness: 'strong', strain: { on: today, why: 'tired' } }) as Record<string, unknown>; assert.deepEqual([v.target, v.illness, v.strain], [{ hours: 8, pace: 'quick' }, 'strong', { on: today, why: 'tired' }])
  const bad = cleanPlan({ target: { hours: 900 }, illness: 'x', strain: { on: 'soon', why: 'tired' } }) as Record<string, unknown>; assert.deepEqual([bad.target, bad.illness, bad.strain], [undefined, undefined, undefined]); assert.equal(defaultPlan().target, null)
})

test('no mix of the new choices breaks a rule of the plan', () => {
  let a = 20261225; const u = () => { a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296 }, of = <T>(x: readonly T[]) => x[Math.floor(u() * x.length)]!
  for (let i = 0; i < 1000; i++) {
    const off = of([0, 0, 0, 5, 16, 30, 70]), n = 3 + Math.floor(40 * u()), rides = Array.from({ length: n * 7 }, (_, d) => d).filter(d => d >= off && u() < .5).map(d => ({ ...ride(d, 128 + 8 * u(), { indoor: u() < .5 }), minutes: Math.round(40 + 120 * u()) })), k: Kept = structuredClone(defaultPlan())
    k.knows = true; k.target = u() < .6 ? { hours: 3 + 12 * u(), pace: of(['gentle', 'quick', null] as const) } : null; k.training.steady = of(['same', 'threshold', 'sweet'] as const); k.training.sets = of([1, 2, 3, null] as const); k.training.focus = of(['usual', 'sustain', 'aerobic', 'surge'] as const); k.training.experience = of(['regular', 'racer'] as const); k.most = of([null, 1, 2, 3])
    if (u() < .5) k.marks[isoOf(day + Math.floor(16 * u()))] = { what: 'race', hours: of([null, 1, 4]), priority: of(['A', 'B', 'C'] as const) }
    if (u() < .3) { k.marks[isoOf(day - 1 - Math.floor(10 * u()))] = { what: 'ill', hours: null }; if (u() < .8) { k.well = isoOf(day - Math.floor(2 * u())); k.illness = of(['mild', 'strong', null] as const) } }
    if (u() < .3) k.strain = { on: isoOf(day - Math.floor(16 * u())), why: of(['tired', 'other'] as const) }
    const c = comingWeek(k, rides, { today, ftp: 250, own: false }), faults = planFaults(c.plan, c.start, c.used, c.marks, c.done)
    assert.deepEqual(faults, [], `case ${i}`)
    for (const d of c.plan) { const w = workoutOn(d, c); assert.ok(Number.isFinite(w.hours) && w.steps.every(x => x.watts > 0 && x.secs > 0), `case ${i}`) }
    if (c.build) assert.ok(c.build.path.length > 0 && c.build.path.every(p => p.hours > 0 && p.hours <= k.target!.hours + 1e-9), `case ${i}`)
  }
})
