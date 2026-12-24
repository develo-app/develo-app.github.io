import assert from 'node:assert/strict'
import { test } from 'node:test'
import { sameClimb } from '../src/calc/climbs.ts'
import { summarize } from '../src/calc/evaluate.ts'
import { bestEfforts, factsOf, normalizedPower } from '../src/calc/facts.ts'
import { findWorkout } from '../src/calc/workouts.ts'
import { demoRides, RIDERS } from '../src/demo.ts'

test('best power finds the hardest stretch and skips lengths longer than the ride', () => {
  const w = [...new Array(100).fill(100), ...new Array(60).fill(400), ...new Array(100).fill(100)]
  assert.deepEqual(bestEfforts(w, [60, 600]), [{ secs: 60, watts: 400, start: 100 }])
})
test('normalized power equals average power when power never changes', () => assert.ok(Math.abs(normalizedPower(new Array(600).fill(200)) - 200) < 1e-9))
test('a ride without distance or elevation still has its other facts', () => {
  const f = factsOf({ watts: new Array(1200).fill(150), hr: new Array(1200).fill(120) }, 250)
  assert.equal(f.climbs.length, 0); assert.equal(f.terrain.length, 0); assert.ok(Number.isNaN(f.miles)); assert.equal(f.workout, null)
})
test('the made-up riders repeat workouts, and the indoor climb is matched every time', () => {
  const rides = demoRides(RIDERS[0]!).map(summarize), kinds = new Set(rides.flatMap(r => r.facts?.workout && !r.race ? [r.facts.workout.kind] : []))
  for (const k of ['30/15', '8 min', '15 min']) assert.ok(kinds.has(k), k)
  const climbs = rides.filter(r => r.name === 'Long climb indoors').map(r => r.facts!.climbs.reduce((a, c) => c.secs > a.secs ? c : a))
  assert.ok(climbs.length > 3); for (const c of climbs) assert.ok(sameClimb(c, climbs[0]!))
})
test('a climb keeps its time at each step and its road in fine steps', () => {
  const r = demoRides(RIDERS[0]!).filter(v => v.name === 'Long climb indoors').map(summarize)[0]!, c = r.facts!.climbs.reduce((a, v) => v.secs > a.secs ? v : a), d = c.detail!
  assert.equal(d.secs.length, d.meters.length); assert.equal(d.secs[0], 0); assert.ok(Math.abs(d.secs.at(-1)! - (c.secs - 1)) <= 1); assert.ok(d.secs.every((v, i) => i === 0 || v >= d.secs[i - 1]!))
  assert.ok(d.road.length > 300 && d.road.length <= 501); assert.equal(d.road[0]![2], 0); assert.ok(Math.abs(d.road.at(-1)![2] - d.meters.at(-1)!) < 1)
})
test('a mountain that starts with a bump is found, and so is one ridden without power', () => {
  const meters = Array.from({ length: 6000 }, (_, i) => i * 4), altitude = meters.map(d => d < 1000 ? d * 0.025 : d < 21000 ? 25 + (d - 1000) * 0.075 : 1525), hr = meters.map(() => 150)
  for (const watts of [meters.map(() => 250), []]) {
    const r = summarize({ id: 'm', date: '2026-01-01', name: 'm', indoor: false, minutes: 100, stream: { watts, hr, meters, altitude } })
    assert.ok(r.climbs.length === 1 && r.climbs[0]!.gain > 1450, `${r.climbs.map(c => c.gain)}`); assert.equal(Number.isFinite(r.climbs[0]!.watts), watts.length > 0)
  }
})

test('one weak or late repeat does not end a set of 30/15s, and other workouts are not taken for 30/15s', () => {
  const set = (reps: number, o: { weak?: number; power?: number; late?: number; rest?: number } = {}) => Array.from({ length: reps }, (_, i) => [...new Array(i === o.late ? (o.rest ?? 15) + 15 : o.rest ?? 15).fill(150), ...new Array(30).fill(i === o.weak ? o.power ?? 264 : 310)]).flat(), easy = new Array(200).fill(130)
  const reps = (w: number[]) => findWorkout(w, w.map(() => 150), 260)?.blocks.map(b => b.reps)
  assert.deepEqual(reps([...easy, ...set(13), ...easy, ...set(13, { weak: 8 }), ...easy, ...set(13, { late: 8 }), ...easy]), [13, 13, 13])
  assert.deepEqual(reps([...easy, ...set(13), ...easy, ...set(13, { weak: 8, power: 215 }), ...easy]), [13, 8])   // more than 25 percent weaker ends the set
  const w = findWorkout([...easy, ...set(13), ...easy, ...set(13, { weak: 8 }), ...easy], new Array(2000).fill(150), 260)!; assert.ok(w.blocks[1]!.w < w.blocks[0]!.w)
  assert.notEqual(findWorkout([...easy, ...set(13, { rest: 30 }), ...easy, ...set(13, { rest: 30 }), ...easy], new Array(3000).fill(150), 260)?.kind, '30/15')
  // A tired set: the last four repeats fall 15 percent. They count, at their own power. An easy ride home does not.
  const tired = [...easy, ...set(13), ...easy, ...set(9), ...Array.from({ length: 4 }, () => [...new Array(15).fill(150), ...new Array(30).fill(258)]).flat(), ...new Array(900).fill(180)], t = findWorkout(tired, tired.map(() => 150), 260)!
  assert.deepEqual(t.blocks.map(b => b.reps), [13, 13]); assert.ok(Math.abs(t.blocks[1]!.w - (9 * 310 + 4 * 258) / 13) < 3)
})
