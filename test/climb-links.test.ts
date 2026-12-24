import './fixed-date.ts'
import assert from 'node:assert/strict'
import { test } from 'node:test'
import type { Climb } from '../src/calc/climbs.ts'
import { summarize, type RideSummary } from '../src/calc/evaluate.ts'
import { climbLink, key, resolvePair, resolveRoad } from '../src/ui/climb-links.ts'
import { loaded, sources } from '../src/ui/state.ts'

// Each pass follows the same straight road. Some recordings begin a little farther uphill.
function climb(start: number, secs: number, skip = 0): Climb {
  const meters = 3000 - skip, steps = Array.from({ length: 11 }, (_, i) => i / 10)
  const road = steps.map(f => [45 + (skip + f * meters) / 111195, 7, 150 * f] as [number, number, number])
  const path = road.map(([x, y]) => [x, y] as [number, number])
  return { start, end: start + secs, secs, meters, gain: 150, watts: 210, hr: 140, shape: [0.25, 0.5, 0.75],
    detail: { road, path, from: path[0]!, to: path.at(-1)!, meters: steps.map(f => f * 150), secs: steps.map(f => f * secs), watts: steps.map(() => 210), hr: steps.map(() => 140) } }
}
const ride = (id: string, date: string, ...climbs: Climb[]) => ({ ...summarize({ id, date, name: 'A private road', minutes: 60, indoor: false, stream: null }), climbs })
function road(...rides: RideSummary[]) {
  const { roads } = loaded({ ...sources[0]!, id: rides.map(r => r.id).join(':'), load: () => ({ rides, result: null }) })
  assert.equal(roads.length, 1)
  return roads[0]!
}

test('the oldest pass anchors the road while all original starts still open it after alignment', () => {
  const laps = ride('early', '2026-03-01', climb(40, 670), climb(880, 630))
  const middle = ride('middle', '2026-03-07', climb(80, 600, 40))
  const later = ride('later', '2026-03-10', climb(90, 620, 110))
  const before = road(laps, middle), after = road(later, laps, middle)
  for (const t of after.times) assert.equal(resolveRoad([after], `${t.ride.id}-${t.climb.start}`), after)
  assert.equal(before.id, 'early-40')
  assert.equal(climbLink(before), climbLink(after))
  assert.deepEqual(after.times.map(key), ['later-90', 'middle-80', 'early-880', 'early-40'])
  assert.ok(after.times[1]!.climb.start > 80)
  assert.ok(after.times.at(-1)!.climb.start > before.times.at(-1)!.climb.start)
  for (const t of after.times) assert.equal(resolveRoad([after], key(t)), after)
  assert.equal(resolveRoad([after], 'unknown'), undefined)
  const [id, a, b] = climbLink(before, before.times[2], before.times[1]).split('/').slice(2)
  assert.equal(resolveRoad([after], id!), after)
  assert.deepEqual(resolvePair(after, a, b), { a: after.times[3], b: after.times[2] })
})

test('a comparison preserves both attempts in order and encodes each segment once', () => {
  const r = road(ride('a/b%3F', '2026-03-01', climb(12, 650)), ride('c #?', '2026-03-02', climb(32, 640)))
  const [a, b] = r.times, link = climbLink(r, a, b)
  assert.equal(link, '#/climb/a%2Fb%253F-12/c%20%23%3F-32/a%2Fb%253F-12')
  const [id, first, second] = link.split('/').slice(2).map(decodeURIComponent)
  assert.equal(resolveRoad([r], id!), r)
  assert.deepEqual(resolvePair(r, first, second), { a, b })
})

test('plain, duplicate and stale links select distinct attempts and retain valid choices', () => {
  const r = road(ride('repeats', '2026-04-01', climb(15, 650), climb(800, 600), climb(1600, 690)))
  const [latest, best, first] = r.times
  assert.deepEqual(resolvePair(r), { a: best, b: latest })
  assert.deepEqual(resolvePair(r, 'unknown', 'removed'), { a: best, b: latest })
  assert.deepEqual(resolvePair(r, 'repeats-15', 'removed'), { a: first, b: best })
  assert.deepEqual(resolvePair(r, 'unknown', 'repeats-15'), { a: best, b: first })
  assert.deepEqual(resolvePair(r, 'repeats-800', 'repeats-800'), { a: best, b: first })
  assert.equal(climbLink(r, first), '#/climb/repeats-15/repeats-15/repeats-800')
})

test('the latest wins a tie, and a single pass needs no second attempt', () => {
  const tie = road(ride('tie', '2026-04-02', climb(60, 600), climb(760, 650), climb(1500, 600)))
  assert.deepEqual(resolvePair(tie), { a: tie.times[0], b: tie.times[2] })
  const one = road(ride('only', '2026-04-03', climb(60, 600)))
  assert.deepEqual(resolvePair(one, 'gone', 'only-60'), { a: one.times[0], b: undefined })
  assert.equal(climbLink(one, one.times[0]), '#/climb/only-60')
})
