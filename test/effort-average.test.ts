import assert from 'node:assert/strict'
import { test } from 'node:test'
import type { Climb } from '../src/calc/climbs.ts'
import { attemptAverages, binAverage, replayPower } from '../src/calc/effort-average.ts'
import { pack } from '../src/calc/lines.ts'
import { bestEfforts } from '../src/ui/climb-power.ts'
import { player } from '../src/ui/climb-play.ts'

function climb(secs: number[], watts: number[], hr: number[] = [], start = 0): Climb {
  const finish = secs.at(-1)! - secs[0]!
  return {
    start, end: start + finish, secs: finish, meters: 2200, gain: 120, watts: 240, hr: 150, shape: [.25, .5, .75],
    detail: { from: null, to: null, path: [], road: [], meters: [], secs, watts, hr },
  }
}
const reader = (c: Climb, fine?: string | null, virtual = false) => attemptAverages(c, replayPower({ climb: c, fine }), virtual)
const close = (v: number, expected: number) => assert.ok(Math.abs(v - expected) < 1e-7, `${v} should be ${expected}`)

test('a bin counts only for its overlap, including a partial final sample and coasting', () => {
  const read = binAverage([120, 0, 300], 5)
  assert.deepEqual(read(0, 10), { value: 60, seconds: 10 })
  const result = read(3, 12)!
  close(result.seconds, 9)
  close(result.value, (2 * 120 + 2 * 300) / 9)
  assert.deepEqual(read(5, 10), { value: 0, seconds: 5 })
  assert.deepEqual(read(-5, 50), { value: 140, seconds: 15 })
  assert.equal(read(5, 5), undefined)
  assert.equal(read(7, 4), undefined)
  assert.equal(read(15, 22), undefined)
  assert.equal(binAverage([], 5)(0, 15), undefined)
  assert.equal(binAverage([3], 0)(0, 10), undefined)
})

test('missing seconds carry no weight, negative power and nonpositive pulse are not readings', () => {
  const read = binAverage([NaN, 0, 210, -1, Infinity, 180], 1, 2)
  assert.equal(read(2, 3), undefined)
  assert.deepEqual(read(0, 8), { seconds: 3, value: 130 })
  assert.deepEqual(binAverage([0, NaN, 140, 150], 1, 0, 1)(0, 4), { seconds: 2, value: 145 })
})

test('prefix sums agree with an independent overlap calculation for hundreds of irregular selections', () => {
  const data = Array.from({ length: 159 }, (_, k) => k % 13 === 0 ? NaN : (k * 167) % 503)
  for (const step of [1, 5, 19]) {
    const read = binAverage(data, step, 2)
    for (let k = 0; k < 291; k++) {
      const a = k * step * .51, b = a + (k % 32 + 1) * .29
      let total = 0, seconds = 0
      data.forEach((v, i) => {
        if (!Number.isFinite(v)) return
        const t = 2 + i * step, weight = Math.max(0, Math.min(b, t + step) - Math.max(a, t))
        seconds += weight; total += weight * v
      })
      const actual = read(a, b)
      if (seconds <= 1e-10) assert.ok(!actual || actual.seconds < 1e-9)
      else { close(actual!.seconds, seconds); close(actual!.value, total / seconds) }
    }
  }
})

test('a timed climb integrates clipped segments, not a simple mean of evenly spaced road points', () => {
  const r = reader(climb([10, 12, 20], [100, 200, 200], [100, 110, 150]))
  assert.deepEqual(r.time(0, 10).power, { value: 190, seconds: 10 })
  assert.deepEqual(r.time(1, 6).power, { value: 195, seconds: 5 })
  assert.deepEqual(r.time(1, 6).pulse, { value: 117.5, seconds: 5 })
  assert.deepEqual(r.time(2, 8), r.road(.5, .875))
  assert.deepEqual(r.time(10, 12), { seconds: 0 })
})

test('the same road uses each attempt clock, and comparisons end at the earlier finish for that rider', () => {
  const fast = reader(climb([0, 4, 10], [100, 300, 250]))
  const slow = reader(climb([0, 10, 25], [200, 300, 280]))
  assert.deepEqual(fast.road(0, .5).power, { seconds: 4, value: 200 })
  assert.deepEqual(slow.road(0, .5).power, { seconds: 10, value: 250 })
  assert.deepEqual(slow.time(0, 4).power, { seconds: 4, value: 220 })
  assert.equal(fast.time(5, 20).seconds, 5)
  assert.equal(slow.time(5, 20).seconds, 15)
  assert.equal(fast.time(11, 20).power, undefined)
  assert.equal(slow.road(.25, .25).power, undefined)
})

test('profiles do not bridge holes or negative data and never substitute a pulse for a virtual ride', () => {
  const c = climb([0, 1, 4, 7, 9], [0, 100, NaN, -1, 220], [120, 0, NaN, 144, 150])
  const r = reader(c)
  assert.deepEqual(r.time(0, 9).power, { value: 50, seconds: 1 })
  assert.deepEqual(r.time(0, 9).pulse, { value: 147, seconds: 2 })
  assert.equal(r.time(1, 7).pulse, undefined)
  assert.equal(reader(c, undefined, true).road(0, 1).pulse, undefined)
  const heartOnly = reader(c, null)
  assert.equal(heartOnly.time(0, 1).power, undefined)
  assert.equal(heartOnly.time(7, 9).pulse!.value, 147)
})

test('repeated timestamps use the same last reading as replay and a zero-duration road section is empty', () => {
  const r = reader(climb([0, 3, 3, 9], [100, 900, 200, 300], [110, 130, 150, 170]))
  assert.deepEqual(r.time(0, 3).power, { seconds: 3, value: 150 })
  assert.deepEqual(r.time(0, 3).pulse, { seconds: 3, value: 130 })
  assert.deepEqual(r.road(1 / 3, 2 / 3), { seconds: 0 })
})

test('fine climb power uses original bins without either drawn padding sample, and weights partial bins', () => {
  const r = reader(climb([0, 10, 18], [900, 900, 900], [], 3), pack([830, 120, 0, 210, 820]))
  assert.equal(r.time(0, 2).power, undefined)
  assert.equal(r.time(17, 18).power, undefined)
  assert.deepEqual(r.time(0, 18).power, { value: 110, seconds: 15 })
  assert.deepEqual(r.time(7, 12).power, { value: 0, seconds: 5 })
  close(r.time(5, 14).power!.value, (120 * 2 + 210 * 2) / 9)
  assert.equal(r.road(0, .5).power!.seconds, 8)
})

test('stops or an offset clock use the timed profile instead of unrelated ride seconds', () => {
  const c = climb([0, 10, 30], [150, 180, 210])
  c.end = 20
  const data = pack([700, 700, 700, 700, 700, 700])
  assert.equal(reader(c, data).time(10, 30).power!.value, 195)
  assert.equal(reader(climb([20, 35, 50], [80, 120, 160]), data).time(0, 30).power!.value, 120)
})

test('selecting a key moment agrees with the best effort even when it crosses a coasting bin', () => {
  const c = climb([0, 15, 60], [50, 90, 80])
  const line = replayPower({ climb: c, fine: pack([NaN, 0, 0, 190, 220, 280, 0, 240, 170, 0, NaN, 10]) })
  const best = bestEfforts(line, 0, [30])[0]!
  assert.deepEqual(attemptAverages(c, line).time(best.start, best.end).power, { seconds: 30, value: best.watts })
})

test('a hover or playback state change does not count as a manual marker drag', () => {
  const p = player([{ climb: climb([0, 30, 60], [100, 200, 200]), name: 'Latest', css: 'easy' }])
  p.seek(.2); p.play(); p.pause()
  assert.equal(p.scrubs, 0)
  p.hand(.5); p.drag(0, .3); p.seekTime(60)
  assert.equal(p.scrubs, 3)
})
