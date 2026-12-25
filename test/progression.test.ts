import './fixed-date.ts'
import assert from 'node:assert/strict'
import { test } from 'node:test'
import type { Goal, GoalSession } from '../src/calc/adapt.ts'
import { LIBRARY, startingPower } from '../src/calc/library.ts'
import { dayOf, INTERVALS, isoOf, perWorkout, type Interval } from '../src/calc/plan.ts'
import { asPlanned, carriedGoal, progressOn, STEPS } from '../src/calc/progression.ts'
import { readTraining, stepOn, trainingDefaults } from '../src/calc/training.ts'
import { nextStepText, progressText } from '../src/ui/progression.ts'

const day = dayOf('2026-12-16')
const did = (ago: number, o: Partial<GoalSession> & { id?: Interval } = {}): GoalSession => { const { id = 'twelve', ...rest } = o, n = LIBRARY[id].blocks; return { date: isoOf(day - ago), planned: n, done: n, watts: 216, fade: 0.5, ...rest } }
const rides = (x: Partial<Record<Interval, GoalSession[]>>) => perWorkout(id => x[id] ?? [])
const step = (x: Partial<Record<Interval, GoalSession[]>>, ladder: keyof typeof STEPS = 'threshold') => { const p = progressOn(ladder, STEPS[ladder], rides(x), day, 1)!; return [p.steps[p.at], p.code] }

test('steps go up after a workout that was held, back after one that was too hard, and repeat otherwise', () => {
  assert.deepEqual(step({}), ['three', 'start'])
  assert.deepEqual(step({ twelve: [did(7)] }), ['3 x 15', 'up'])
  assert.deepEqual(step({ twelve: [did(4)] }), ['twelve', 'week']); assert.deepEqual(step({ twelve: [did(7), did(2)] }), ['3 x 15', 'up'])
  assert.deepEqual(step({ twelve: [did(7, { effort: 8 })] }), ['twelve', 'repeat']); assert.deepEqual(step({ twelve: [did(7, { fade: 6 })] }), ['twelve', 'repeat'])
  assert.deepEqual(step({ twelve: [did(7, { done: 2 })] }), ['three', 'back']); assert.deepEqual(step({ twelve: [did(7, { effort: 9 })] }), ['three', 'back'])
  assert.deepEqual(step({ two: [did(7, { id: 'two', done: 1 })] }), ['two', 'repeat']); assert.deepEqual(step({ long: [did(7, { id: 'long' })] }), ['long', 'top'])
  // A ride cut short for another reason, a shortened workout before a race, and one from two months ago say nothing.
  assert.deepEqual(step({ twelve: [did(7, { done: 1, why: 'other' })] }), ['three', 'start']); assert.deepEqual(step({ twelve: [did(7, { planned: 2, done: 2 })] }), ['three', 'start']); assert.deepEqual(step({ twelve: [did(60)] }), ['three', 'start'])
  assert.deepEqual(step({ sweet15: [did(7, { id: 'sweet15', target: 207, watts: 207 })] }, 'sweet'), ['sweet20', 'up'])
})
test('decreasing intervals gain a set only after all efforts of one set, and the number the rider chose stands', () => {
  assert.deepEqual(step({ down: [did(7, { id: 'down', effort: 10 })] }, 'sets'), ['down2', 'up']); assert.deepEqual(step({ down: [did(7, { id: 'down', done: 6 })] }, 'sets'), ['down', 'repeat'])
  assert.deepEqual(step({ down2: [did(7, { id: 'down2', done: 1 })] }, 'sets'), ['down', 'back'])
  const t = trainingDefaults(), at = (o: object) => { const p = stepOn('sets', { ...t, ...o }, rides({}), day)!; return [p.steps[p.at], p.code] }
  assert.deepEqual(at({}), ['down', 'start']); assert.deepEqual(at({ experience: 'racer' }), ['down2', 'start']); assert.deepEqual(at({ sets: 3 }), ['down3', 'chosen']); assert.deepEqual(at({ sets: 3, avoid: ['down3'] }), ['down', 'start'])
})
test('more sets use less power, with and without test results', () => {
  for (const p of [{}, { cp: 240, reserve: 18 }]) { const [a, b, c] = (['down', 'down2', 'down3'] as const).map(id => startingPower(id, 230, p)); assert.ok(a! > b! && b! > c! && c! > 240 * 1.03, `${a} ${b} ${c}`) }
})
test('the power carries over from step to step, without a raise', () => {
  const goals = perWorkout((id): Goal => ({ watts: id === 'twelve' ? 222 : 216, before: id === 'twelve' ? 220 : 216, change: id === 'twelve' ? 'up' : 'start', code: id === 'twelve' ? 'held' : 'first', from: null, lastRaise: null })), history = rides({ twelve: [did(7)] })
  const next = carriedGoal('3 x 15', goals, history, day)!; assert.equal(next.watts, 220); assert.equal(next.step, 'twelve')
  assert.equal(carriedGoal('twelve', goals, history, day), null); assert.equal(carriedGoal('4 x 8', goals, history, day), null)
})
test('any steady workout counts as the one of its week, and settings keep only choices that exist', () => {
  assert.deepEqual(['two', 'sweet60', '4 x 8', 'race', null].map(asPlanned), ['3 x 15', '3 x 15', '4 x 8', 'race', null])
  assert.deepEqual([readTraining({ steady: 'sweet', sets: 2 }).steady, readTraining({ steady: 'sweet', sets: 2 }).sets], ['sweet', 2]); assert.deepEqual([readTraining({ steady: 'fast' as 'same' }).steady, readTraining({ sets: 4 as 3 }).sets], ['threshold', null])
  assert.ok(INTERVALS.length === 27)
})
test('every situation has a full sentence', () => {
  const x: [Partial<Record<Interval, GoalSession[]>>, keyof typeof STEPS][] = [[{}, 'threshold'], [{}, 'sets'], [{ twelve: [did(7)] }, 'threshold'], [{ twelve: [did(4)] }, 'threshold'], [{ twelve: [did(7, { done: 2 })] }, 'threshold'], [{ twelve: [did(7, { effort: 9 })] }, 'threshold'], [{ twelve: [did(7, { effort: 8 })] }, 'threshold'], [{ long: [did(7, { id: 'long' })] }, 'threshold'], [{ sweet60: [did(7, { id: 'sweet60' })] }, 'sweet'], [{ down: [did(7, { id: 'down' })] }, 'sets'], [{ down: [did(7, { id: 'down', done: 5 })] }, 'sets'], [{ down3: [did(7, { id: 'down3' })] }, 'sets']]
  for (const [r, ladder] of x) { const p = progressOn(ladder, STEPS[ladder], rides(r), day, 1)!, text = `${progressText(p)} ${nextStepText(p)}`.trim(); if (process.env.SHOW) console.log(text); assert.match(text, /^[A-Z0-9].*\.$/); assert.doesNotMatch(text, /undefined|NaN|null|[\u2013\u2014]/) }
  const late = progressOn('sweet', STEPS.sweet, rides({ sweet25: [did(7, { id: 'sweet25' })] }), day, 0)!; assert.match(progressText({ ...late, at: 2 }), /needs 1 h 30 min/)
})
