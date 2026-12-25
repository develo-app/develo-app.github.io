import assert from 'node:assert/strict'
import { test } from 'node:test'
import { finished, goalHistory } from '../src/calc/adapt.ts'
import { summarize } from '../src/calc/evaluate.ts'
import { daysRidden } from '../src/calc/plan.ts'
import { buildSteps, isSweetSpot, LIBRARY, type Physiology, type WorkoutId } from '../src/calc/library.ts'
import { findWorkout, workoutId, workoutPower } from '../src/calc/workouts.ts'

const ftp = 230
const flat = (secs: number, watts: number) => Array<number>(secs).fill(watts)
function trace(id: WorkoutId, power: Physiology = {}) {
  const recipe = LIBRARY[id]
  return buildSteps(id, recipe.start * ftp, recipe.minimum / 3600, ftp, { power }).flatMap(s => flat(s.secs, s.watts))
}
function identify(watts: number[]) {
  const w = findWorkout(watts, [], ftp)
  return w && workoutId(w)
}
const repeats = (n: number, secs: number, gap: number, watts: number) => [
  ...flat(900, 120), ...Array.from({ length: n }, () => [...flat(secs, watts), ...flat(gap, 115)]).flat()
]

test('a clean recording of each full workout matches its own target history, with or without test data', () => {
  const power = { cp: 240, reserve: 18, map: 280, s6: 845, s10: 766, s20: 645, s30: 575 }
  // Sweet spot efforts look like steady riding, so they are found only when the plan asked for them (see returning.test.ts).
  for (const id of (Object.keys(LIBRARY) as WorkoutId[]).filter(id => !isSweetSpot(id))) for (const physiology of [{}, power]) {
    const watts = trace(id, physiology), w = findWorkout(watts, [], ftp)
    assert.ok(w, id)
    assert.equal(workoutId(w), id, id)
    assert.equal(w.blocks.length, LIBRARY[id].blocks, id)
    const date = '2026-12-01'
    const ride = summarize({ id, date, name: id, ftp, minutes: watts.length / 60, indoor: true, stream: { watts, hr: [] } })
    const result = goalHistory([ride], id, date)[0]!
    assert.ok(finished(result), id + ' counted ' + result.done + ' of ' + result.planned)
    assert.ok(w.blocks.every(b => b.start >= 0 && b.start + b.secs <= watts.length && Number.isNaN(b.hr)))
  }
})

test('small fluctuations in power preserve the format across riders', () => {
  for (const threshold of [135, 150, 225, 250, 275, 300, 350, 400]) {
    const tests = { map: threshold * 1.27, cp: threshold * 1.03, reserve: threshold * 0.06 }
    for (const [id, r] of Object.entries(LIBRARY)) for (const power of [{}, tests]) {
      if (isSweetSpot(id as WorkoutId)) continue
      const steps = buildSteps(id, Math.round(threshold * r.start), r.minimum / 3600, threshold, { power })
      const w = steps.flatMap(s => flat(s.secs, s.watts)).map((v, i) => Math.round(v * (1 + 0.025 * Math.sin(i * 0.4))))
      const found = findWorkout(w, [], threshold)
      assert.equal(found && workoutId(found), id, `${id} at ${threshold} W`)
    }
  }
})

test('shortened 8 and 15 minute workouts count two completed intervals and longer efforts stay separate', () => {
  for (const [id, secs, gap, power] of [['4 x 8', 480, 120, 238], ['3 x 15', 900, 240, 213]] as const) {
    const w = findWorkout(repeats(2, secs, gap, power), [], ftp)!
    assert.equal(workoutId(w), id)
    assert.equal(w.blocks.length, 2)
  }
  const sixteen = findWorkout(repeats(4, 960, 180, 210), [], ftp)!
  assert.equal(sixteen.kind, '16 min')
  assert.equal(workoutId(sixteen), null)
  assert.equal(workoutId({ ...sixteen, kind: '15 min' }), null)
  assert.equal(identify(repeats(3, 900, 420, 213)), null)
  assert.equal(identify(repeats(4, 480, 300, 236)), null)
})

test('an ambiguous pattern never gets a new target from the duration alone', () => {
  const mixed = trace('fast')
  mixed.fill(258, 900, 1080)
  assert.equal(identify(mixed), null)
  const differentRest = Array.from({ length: 3 }, () => repeats(13, 30, 20, 260)).flat()
  assert.equal(identify(differentRest), null)
  assert.equal(identify(repeats(5, 300, 90, 250)), null)
  assert.equal(identify(repeats(4, 10, 180, 700)), null)
  assert.equal(identify(repeats(1, 10, 120, 700)), null)
  assert.equal(identify(repeats(4, 10, 240, 260)), null)
  assert.equal(workoutId({ kind: '5 min', label: '5 x 5 min', blocks: [] }), null)
  assert.equal(workoutId({ kind: '8 min', label: '4 x 8 min', blocks: [] }), '4 x 8')
})

test('sprint sets average only sprint power and keep peak heart rate per set', () => {
  const w = trace('sprint', { s6: 730 }), hr = flat(w.length, 130)
  hr[900] = 144
  const found = findWorkout(w, hr, ftp)!
  assert.deepEqual(found.blocks.map(b => b.reps), [4, 4, 4])
  assert.deepEqual(found.blocks.map(b => b.hr), [144, 130, 130])
  assert.equal(workoutPower(found), 730)
})

test('recognize repeat patterns independently of tags and keep them out of prescribed targets', () => {
  for (const [n, seconds, rest, power, kind] of [
    [3, 1200, 300, 207, '20 min'], [7, 60, 60, 266, '1 min repeats'], [6, 15, 220, 490, '15 s repeats'],
    [9, 40, 20, 280, '40/20 repeats'], [10, 20, 40, 305, '20/40 repeats']
  ] as const) {
    const w = findWorkout(repeats(n, seconds, rest, power), [], ftp)
    assert.equal(w?.kind, kind)
    assert.equal(w!.blocks.length, n)
    assert.equal(workoutId(w!), null)
  }
  for (const seconds of [20, 30, 40]) {
    const series = repeats(6, seconds, 60 - seconds, 290)
    const w = findWorkout([...series, ...series], [], ftp)
    assert.equal(w?.kind, `${seconds}/${60 - seconds}`)
    assert.deepEqual(w!.blocks.map(b => b.reps), [6, 6])
    assert.equal(workoutId(w!), null)
  }
})

test('few efforts, steady riding and dissimilar recovery times do not establish a workout', () => {
  for (const values of [repeats(4, 15, 200, 550), repeats(4, 60, 60, 260), repeats(5, 40, 20, 285),
    repeats(2, 1200, 180, 211), repeats(3, 1200, 180, 190), repeats(8, 30, 30, 240),
    [60, 260, 42, 240, 81, 182].flatMap(rest => [...flat(15, 470), ...flat(rest, 115)])]) {
    assert.equal(findWorkout(values, [], ftp), null)
  }
})

test('decreasing intervals may stop early and still count as a hard day, an attempt and a workout done as intended', () => {
  const date = '2026-12-01', steps = buildSteps('down', LIBRARY.down.start * ftp, LIBRARY.down.minimum / 3600, ftp)
  const stopped = (efforts: number, cut = 0) => {
    const at = steps.map((s, i) => s.hard ? i : -1).filter(i => i >= 0)[efforts - 1]!
    return [...steps.slice(0, at + 1).flatMap((s, i) => flat(s.secs - (i === at ? cut : 0), s.watts)), ...flat(600, 120)]
  }
  for (const [efforts, cut, blocks] of [[4, 0, 4], [5, 0, 5], [6, 0, 6], [7, 0, 7], [8, 4, 8], [6, 8, 6], [6, 18, 5], [4, 15, 4]] as const) {
    const watts = stopped(efforts, cut), name = `${efforts} efforts, the last ${cut} s short`
    const ride = summarize({ id: name, date, name, ftp, minutes: watts.length / 60, indoor: true, stream: { watts, hr: [] } })
    const w = ride.facts!.workout!
    assert.ok(w, name)
    assert.equal(workoutId(w), 'down', name)
    assert.equal(w.blocks.length, blocks, name)
    assert.equal(w.label, blocks < 8 ? `Decreasing intervals, ${blocks} efforts` : 'Decreasing intervals', name)
    assert.ok(daysRidden([ride])[0]!.hard, name)
    const s = goalHistory([ride], 'down', date)[0]!
    assert.ok(finished(s), name)
    if (blocks < 8) assert.ok(s.done < s.planned, name)
  }
  assert.equal(identify(stopped(3)), null)
  // Another workout that stops early is still unfinished.
  assert.equal(finished({ date, planned: 4, done: 3, watts: 250, fade: 0 }), false)
})
