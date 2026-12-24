import assert from 'node:assert/strict'
import { test } from 'node:test'
import { blockSeconds, buildSteps, LIBRARY, minSeconds, powerBasis, startingPower, workoutTitle, type Physiology, type Step, type WorkoutId } from '../src/calc/library.ts'
import { workoutFile, zwoXml } from '../src/calc/zwo.ts'

const ids = Object.keys(LIBRARY) as WorkoutId[]
const seconds = (steps: Step[]) => steps.reduce((n, s) => n + s.secs, 0)
const durations = (xml: string) => [...xml.matchAll(/Duration="(\d+)"/g)].reduce((n, m) => n + Number(m[1]), 0)
const powers = { cp: 240, reserve: 18, map: 320, s6: 845, s10: 766, s20: 645, s30: 575 }
const stepsFor = (id: WorkoutId, power: Physiology = {}) => buildSteps(id, startingPower(id, 230, power), minSeconds(id) / 3600, 230, { power })
const work = (steps: Step[]) => steps.filter(s => s.hard)

test('every format and shorter block count fits exactly, including the warm-up and Zwift file', () => {
  assert.equal(ids.length, 20)
  assert.equal(new Set(ids.map(id => LIBRARY[id].kind)).size, ids.length)
  for (const id of ids) {
    const recipe = LIBRARY[id]
    assert.ok(recipe.source.startsWith('https://') && recipe.study && recipe.description)
    assert.equal(minSeconds(id), recipe.minimum)
    assert.equal(minSeconds(id, recipe.blocks + 1), Infinity)
    for (let blocks = 1; blocks <= recipe.blocks; blocks++) {
      const min = minSeconds(id, blocks)
      assert.throws(() => buildSteps(id, 250, (min - 1) / 3600, 230, { blocks }), RangeError)
      for (const feel of [false, true]) for (const extra of [0, 31, 900]) {
        const total = min + extra, w = startingPower(id, 230, powers)
        const steps = buildSteps(id, w, total / 3600, 230, { blocks, feel, power: powers })
        assert.ok(steps.every(s => s.secs > 0 && Number.isInteger(s.secs) && Number.isFinite(s.watts) && s.watts > 0 && s.label), id)
        assert.equal(seconds(steps.slice(0, 4)), 900)
        assert.equal(steps.at(-1)!.secs, 300 + extra)
        assert.equal(seconds(steps), total, id)
        const file = workoutFile('2026-12-17', id, w, steps, 230, workoutTitle(id, blocks))
        assert.equal(durations(file.xml), total, file.name)
        assert.doesNotMatch(file.xml, /NaN|Infinity|undefined/)
        assert.equal(file.xml.includes('<FreeRide '), feel || recipe.sprint)
      }
    }
  }
})

test('work and rest durations distinguish similar sessions and taper versions', () => {
  assert.deepEqual([minSeconds('3 x 15'), minSeconds('twelve'), minSeconds('two')], [4380, 3600, 2580])
  assert.deepEqual([minSeconds('3 x 15', 2), minSeconds('4 x 8', 2), minSeconds('30/15', 2)], [3240, 2280, 2550])
  assert.deepEqual([minSeconds('sprint'), minSeconds('ten'), minSeconds('dense'), minSeconds('twenty'), minSeconds('thirty'), minSeconds('embedded')], [2952, 1960, 1600, 1500, 2040, 5400])
  assert.equal(workoutTitle('sprint', 2), '2 sets of 4 sprints')
  assert.equal(workoutTitle('fast', 2), '2 x 3 min with hard starts')
  assert.equal(workoutTitle('30/15', 2), '30/15s, 2 sets')
  assert.deepEqual(['30/15','sprint','embedded'].map(id => blockSeconds(id as WorkoutId, 0)), [570, 384, 570])
  assert.deepEqual(work(stepsFor('down')).map((s, i) => [s.secs, blockSeconds('down', i)]), [180, 120, 60, 45, 30, 30, 30, 30].map(s => [s, s]))
  assert.equal(work(stepsFor('30/15')).length, 39)
  assert.equal(work(stepsFor('vary')).length, 36)
})

test('hard starts and even pacing prescribe the same work above critical power', () => {
  assert.deepEqual(work(stepsFor('fast', powers)).slice(0, 2).map(s => [s.secs, s.watts]), [[60, 330], [120, 285]])
  assert.equal(startingPower('even', 230, powers), 300)
  for (const p of [powers, { cp: 235, reserve: 15 }, {}, { cp: 240 }]) {
    const joules = (id: WorkoutId) => work(stepsFor(id, p)).reduce((j, s) => j + s.secs * s.watts, 0)
    assert.equal(joules('fast'), joules('even'))
  }
  assert.equal(powerBasis('even', { cp: 240 }), 'ftp')
  assert.equal(powerBasis('down', { cp: 100, reserve: 40 }), 'ftp')
  assert.equal(powerBasis('fast', powers), 'cp')
  assert.equal(powerBasis('vary', powers), 'map')
  assert.deepEqual(work(stepsFor('vary', powers)).slice(0, 6).map(s => [s.secs, s.watts]), [[30,320],[60,246],[30,320],[60,246],[30,320],[90,246]])
  assert.equal(startingPower('fixed', 230, powers), 269)
  assert.equal(stepsFor('down', powers).find(s => s.label === 'Between efforts')!.watts, 180)
})

test('sprints are always free riding, regardless of the record used for the chart', () => {
  for (const id of ids.filter(id => LIBRARY[id].sprint)) {
    const sprint = work(stepsFor(id, powers)), unknown = work(stepsFor(id))
    assert.ok(unknown.every(s => s.free && s.reference === false))
    assert.ok(sprint.every(s => s.free && s.reference && s.watts === powers[`s${s.secs}` as keyof typeof powers]))
    const file = workoutFile('2026-12-17', id, sprint[0]!.watts, stepsFor(id, powers), 230)
    assert.doesNotMatch(file.name, / at \d+ W/)
    assert.equal(file.xml, workoutFile('2026-12-17', id, NaN, stepsFor(id), 230).xml)
    assert.equal(file.xml.match(/<FreeRide /g)?.length, sprint.length)
    assert.equal(file.xml.match(/in 10 seconds/g)?.length, sprint.length)
    assert.equal(file.xml.match(/<textevent timeoffset="0" message="[^"]*all out/g)?.length, sprint.length)
  }
})

test('a malformed target cannot produce a Zwift file with infinite power or partial seconds', () => {
  const step = { secs: 30, hard: true, watts: 250, text: 'Ride' }
  for (const value of [{ watts: Infinity }, { secs: 0.5 }, { secs: NaN }]) {
    assert.throws(() => zwoXml('Example', '', [{ ...step, ...value }], 230))
  }
})
