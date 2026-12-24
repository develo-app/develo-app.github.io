import assert from 'node:assert/strict'
import { test } from 'node:test'
import { climbSection } from '../src/calc/climb-section.ts'
import { climbSplits } from '../src/calc/climb-splits.ts'
import { sameRoad, type Climb, type Point } from '../src/calc/climbs.ts'
import { pack } from '../src/calc/lines.ts'
import { player } from '../src/ui/climb-play.ts'
import { replayPower, wattsAt } from '../src/ui/climb-power.ts'
import { buildRoad } from '../src/ui/climb3d-road.ts'
import { gradesOf } from '../src/ui/draw-climb.ts'

function climb(secs = [0, 60, 90, 180, 240]): Climb {
  const path: Point[] = [[45, 7], [45.005, 7], [45.005, 7.006], [45.0049, 7], [45.0099, 7]]
  return {
    start: 100, end: 340, secs: 241, gain: 120, meters: 2000, shape: [.25, .5, .75], watts: 185, hr: 132,
    detail: { secs, meters: [0, 30, 60, 90, 120], watts: [150, 0, 200, 400, 210], hr: [125, 110, 130, 150, 160],
      path, from: path[0]!, to: path.at(-1)!, road: path.map(([x, y], i) => [x, y, 30 * i]) },
  }
}
const close = (a: number, b: number) => assert.ok(Math.abs(a - b) < 1e-8, `${a} != ${b}`)

test('two riders begin together at a section gate and finish at the split times, including stops', () => {
  const a = climb(Array.from({ length: 61 }, (_, i) => i * 4.01))
  const b = climb(Array.from({ length: 61 }, (_, i) => 3 + i * 4.12 + (i >= 19 ? 30 : 0)))
  for (const { from, to, first, second } of climbSplits(a, b)) {
    const x = climbSection(a, from, to), y = climbSection(b, from, to)
    assert.equal(x.secs, first)
    assert.equal(y.secs, second)
    const p = player([x, y].map(climb => ({ name: 'Ride', css: 'gold', climb })), 0)
    assert.equal(p.time, 0)
    assert.equal(p.belongs(0), 0)
    assert.equal(p.belongs(1), 0)
    assert.equal(p.timeAt(0, 1), first)
    assert.equal(p.timeAt(1, 1), second)
  }
})

test('a hairpin stays in the map and 3-D route, and elevation, time and distance are local to the crop', () => {
  const c = climb(), copy = structuredClone(c), x = climbSection(c, .25, .75), d = x.detail!
  assert.deepEqual(c, copy)
  assert.equal(x.meters, 1000)
  assert.equal(x.gain, 60)
  assert.deepEqual(x.shape, [.25, .5, .75])
  assert.deepEqual(d.from, c.detail!.path[1])
  assert.deepEqual(d.to, c.detail!.path[3])
  assert.deepEqual(d.road[0], [45.005, 7, 0])
  assert.deepEqual(d.road[30], [45.005, 7.006, 30])
  assert.equal(d.meters[0], 0)
  assert.equal(d.secs[30], 30)
  for (const values of [d.path, d.meters, d.watts, d.hr, d.secs]) assert.equal(values.length, 61)
  for (const g of gradesOf(x)) close(g, 6)
  assert.ok(sameRoad(x, climbSection(climb(), .25, .75)))
  assert.ok(buildRoad(x)?.x.every(Number.isFinite))
})

test('averages weight the time spent on each slope, including zero power', () => {
  const c = climb(), x = climbSection(c, .25, .75)
  close(x.watts, (30 * 100 + 90 * 300) / 120)
  close(x.hr, (30 * 120 + 90 * 140) / 120)
  const partial = climbSection(c, .375, .625)
  close(partial.watts, (15 * 150 + 45 * 250) / 60)
  const d = c.detail!
  d.hr = [154, NaN, 0, NaN, 160]
  d.watts = []
  const missing = climbSection(c, .25, .75)
  assert.ok(Number.isNaN(missing.hr) && Number.isNaN(missing.watts))
  assert.ok(missing.detail!.hr.every(Number.isNaN))
  assert.ok(missing.detail!.watts.every(Number.isNaN))
})

test('a section uses only its five-second samples when the riding clock matches', () => {
  const fine = pack(Array.from({ length: 100 }, (_, i) => i))
  const line = (climb: Climb) => replayPower({ climb, name: 'Ride', css: 'gold', fine })
  const c = climb(), x = climbSection(c, .25, .75)
  assert.equal(x.start, 160)
  assert.equal(x.end, 280)
  assert.ok(line(x).fine)
  assert.equal(wattsAt(line(x), 0), 32)
  assert.equal(wattsAt(line(x), x.secs), 55)
  const last = climbSection(climb([0, 60, 90, 180, 240.6]), .75, 1)
  assert.equal(last.secs, 61)
  assert.equal(last.end, 340)
  assert.equal(line(last).fine, false)
  const virtual = { ...c, start: -1, end: -1, hr: NaN }
  assert.ok(climbSection(virtual, .25, .75).detail!.hr.every(Number.isNaN))
  for (const original of [{ ...c, end: 300 }, virtual, climb([5, 65, 95, 185, 245])]) {
    const section = climbSection(original, .25, .75)
    assert.equal(line(section).fine, false)
    assert.equal(wattsAt(line(section), 30), 200)
  }
})

test('a missing position stays missing and unusable selections leave the original climb intact', () => {
  const c = climb()
  for (const [from, to] of [[-1, 2], [.8, .2], [.1, .1], [NaN, .8], [0, Infinity]]) assert.equal(climbSection(c, from!, to!), c)
  const d = c.detail!
  d.road = []; d.path = []
  const x = climbSection(c, 0, .5)
  assert.deepEqual(x.detail!.path, [])
  assert.equal(x.detail!.from, null)
  assert.equal(buildRoad(x), null)
  assert.ok(sameRoad(x, climbSection(c, 0, .5)))
  const empty = { ...c, meters: 0 }
  assert.equal(climbSection(empty, 0, .5), empty)
  d.secs = [0, 40, 30]
  assert.equal(climbSection(c, 0, .5), c)
  delete c.detail
  assert.equal(climbSection(c, 0, .5), c)
})
