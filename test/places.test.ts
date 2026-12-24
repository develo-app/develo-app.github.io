import assert from 'node:assert/strict'
import { test } from 'node:test'
import { addDetail, findClimbs, firstPartOf, type Route } from '../src/calc/climbs.ts'
import { joinTimed, timedClimb, worldOf } from '../src/calc/places.ts'

// A made-up road heading south from `start`: each part is a length and a rise in meters.
function road(parts: [meters: number, rise: number][], start: [number, number]): Route {
  const meters: number[] = [], altitude: number[] = []; let d = 0, a = 5
  for (const [length, rise] of parts) for (let i = 0; i < length / 5; i++) { d += 5; a += rise / (length / 5); meters.push(d); altitude.push(a) }
  return { meters, altitude, watts: meters.map(() => 250), hr: meters.map(() => 150), lat: meters.map(v => start[0] - v / 111195), lng: meters.map(() => start[1]) }
}
const rolling: [number, number][] = [[1000, 0], [6500, 310], [900, -30], [500, 40], [700, -20], [900, 62], [1000, 0]], WATOPIA: [number, number] = [-11.655, 166.968], ELSEWHERE: [number, number] = [45, -93]

test('a timed climb split by dips is put back together and named', () => {
  const r = road(rolling, WATOPIA), parts = findClimbs(r), joined = joinTimed(r, parts)
  assert.ok(parts.length > 1); assert.equal(joined.length, 1); assert.equal(timedClimb(addDetail(r, joined[0]!)), 'Epic KOM')
  assert.equal(joined[0]!.start, parts[0]!.start); assert.equal(joined[0]!.end, parts.at(-1)!.end)
})
test('the same road outside Zwift stays as separate climbs without a name', () => {
  const r = road(rolling, ELSEWHERE), parts = findClimbs(r); assert.equal(worldOf(ELSEWHERE), null); assert.deepEqual(joinTimed(r, parts), parts); assert.equal(timedClimb(addDetail(r, parts[0]!)), null)
})
test('climbs that do not add up to a timed climb are left alone', () => {
  const r = road([[1000, 0], [1500, 60], [900, -30], [1200, 70], [1000, 0]], WATOPIA), parts = findClimbs(r); assert.equal(parts.length, 2); assert.deepEqual(joinTimed(r, parts), parts)
})
test('a climb that stops partway is the first part of the longer one', () => {
  const whole = road(rolling, WATOPIA), long = addDetail(whole, joinTimed(whole, findClimbs(whole))[0]!), half = road([[1000, 0], [2000, 95], [1500, -40]], WATOPIA), short = addDetail(half, findClimbs(half)[0]!)
  assert.ok(firstPartOf(short, long)); assert.ok(!firstPartOf(long, short))
})
