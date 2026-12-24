import './fixed-date.ts'
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { climbSection } from '../src/calc/climb-section.ts'
import { climbSplits } from '../src/calc/climb-splits.ts'
import { readTarget } from '../src/ui/climb-pacing.ts'
import { paceClimb, pacingBounds, type PacingOptions } from '../src/calc/climb-pacing.ts'
import type { Climb } from '../src/calc/climbs.ts'

function ascent(seconds = 600, watts = 200): Climb {
  const meters = [0, 6, 12, 21, 30, 48, 66, 90, 114]
  const secs = meters.map((_, i) => 2 + seconds * i / 8)
  return { start: 20, end: 20 + seconds, secs: Math.round(seconds), meters: 2400, gain: 114, watts, hr: 152, shape: [.1, .26, .58],
    detail: { from: [44, 10], to: [44.01, 10.02], path: [[44, 10], [44.01, 10.02]], road: [[44, 10, 0], [44.01, 10.02, 114]],
      meters, secs, watts: meters.map(() => watts), hr: meters.map(() => 152) } }
}

const close = (a: number, b: number) => assert.ok(Math.abs(a - b) < 1e-7, `${a} differs from ${b}`)
function result(base: Climb, options?: PacingOptions) {
  const r = paceClimb(base, options)
  if (!r.ok) assert.fail(r.reason)
  return r
}

// Integrate the virtual rider's actual profile independently of the model's summary.
function workKJ(c: Climb) {
  const { secs, watts } = c.detail!
  let sum = 0
  for (let i = 1; i < secs.length; i++) sum += (secs[i]! - secs[i - 1]!) * (watts[i]! + watts[i - 1]!) / 2
  return sum / 1000
}

test('zero change recovers the source replay clock and work without mutating the recording or copying heart rate', () => {
  const c = ascent(), d = c.detail!
  d.watts[0] = 178; d.watts[3] = 245
  d.secs[1] = 61; d.secs[4] = 330
  const before = structuredClone(c)
  const { reference, climb, baseKJ, workKJ: total } = result(c, { watts: 0 }), replay = climb.detail!
  assert.deepEqual(c, before)
  assert.deepEqual(reference.detail!.secs, replay.secs)
  assert.deepEqual(reference.detail!.watts, replay.watts)
  assert.deepEqual(reference.detail!.hr, d.hr)
  close(climb.watts, c.watts); close(baseKJ, 120); close(total, workKJ(climb)); close(total, baseKJ)
  assert.deepEqual(replay.secs, d.secs.map(t => t - 2))
  assert.equal(climb.start, -1); assert.equal(climb.end, -1)
  assert.ok(Number.isNaN(climb.hr)); assert.ok(replay.hr.every(Number.isNaN))
  for (const k of ['from', 'to', 'road', 'path', 'meters'] as const) assert.deepEqual(replay[k], d[k])
  assert.equal(climb.meters, c.meters); assert.equal(climb.gain, c.gain)
})

test('adding power saves time, with a larger effect on the steeper stretch at the same recorded speed', () => {
  const c = ascent(), normal = result(c)
  assert.equal(normal.wattsAdded, 10); close(normal.climb.watts, 210)
  assert.ok(normal.secondsSaved > 0 && normal.secondsSaved < 600 * 10 / 210)
  const t = normal.climb.detail!.secs
  assert.ok(t[8]! - t[7]! < t[1]!)
  let previous = Infinity
  for (const watts of [-50, -20, 0, 10, 25, 50]) {
    const r = result(c, { watts })
    assert.ok(r.climb.secs < previous); previous = r.climb.secs
    close(r.secondsSaved, 600 - r.climb.secs); close(workKJ(r.climb), r.workKJ)
    assert.ok(r.climb.detail!.secs.every((s, i, a) => i === 0 || s > a[i - 1]!))
  }
})

test('an easier first quarter and harder steep pitches both preserve mechanical work as section times change', () => {
  const c = ascent(), d = c.detail!
  d.watts = [235, 220, 215, 200, 180, 175, 190, 185, 180]
  d.secs = [2, 57, 118, 182, 250, 330, 416, 508, 602]
  const baseline = result(c, { watts: 0 }).climb.detail!.watts
  for (const mode of ['start', 'steep'] as const) {
    const r = result(c, { mode, watts: 15 }), w = r.climb.detail!.watts
    close(workKJ(r.climb), r.baseKJ); close(r.workKJ, r.baseKJ)
    close(r.climb.secs * r.climb.watts / 1000, r.baseKJ)
    assert.ok(w[0]! < baseline[0]! && w[8]! > baseline[8]!)
    if (mode === 'start') close(w[0]!, baseline[0]! - 15)
    else close(w[8]!, baseline[8]! + 15)
    assert.notEqual(r.climb.secs, c.secs)
  }
})

test('the best-time solver reproduces a one-second win, including half-second finish times', () => {
  const base = ascent(), best = ascent(555.5, 220)
  const r = result(base, { mode: 'best', best })
  assert.equal(r.climb.secs, 555)
  assert.equal(Math.round(r.climb.detail!.secs.at(-1)!), Math.round(best.secs) - 1)
  assert.ok(r.wattsAdded > 0 && r.wattsAdded < 50)
  close(result(base, { watts: r.wattsAdded }).climb.secs, r.climb.secs)
  best.secs = 555
  assert.equal(result(base, { mode: 'best', best }).climb.secs, 554)
  best.secs = 557
  assert.equal(result(base, { mode: 'best', best }).climb.secs, 555)
  assert.equal(result(base, { mode: 'best', best: base }).climb.secs, 599)
  assert.equal(paceClimb(base, { mode: 'best', best: ascent(250) }).ok, false)
  assert.equal(paceClimb(base, { mode: 'best' }).ok, false)
})

test('only comparable attempts influence estimated drag and they never move the baseline clock', () => {
  const c = ascent(), other = ascent(590), unrelated = ascent()
  unrelated.detail!.from = [36, 12]
  const speedSpike = ascent(), missingPower = ascent()
  speedSpike.detail!.secs[1] = 3
  missingPower.detail!.watts[2] = NaN
  const history = [c, other, other, unrelated, ascent(605, 260), ascent(800), speedSpike, missingPower]
  const r = result(c, { history })
  assert.equal(r.comparisons, 1)
  assert.ok(Math.abs(r.climb.secs - result(c).climb.secs) < .5)
  assert.notEqual(r.climb.secs, result(c).climb.secs)
  close(result(c, { history, watts: 0 }).climb.secs, 600)
  assert.equal(paceClimb(c, { mode: 'best', best: unrelated }).ok, false)
})

test('declines missing or impossible measurements, large shifts and a constant grade for steep-pitch pacing', () => {
  for (const edit of [
    (c: Climb) => { delete c.detail },
    (c: Climb) => { c.meters = NaN },
    (c: Climb) => { c.detail!.meters[3] = NaN },
    (c: Climb) => { c.detail!.secs[1] = 2 },
    (c: Climb) => { c.detail!.secs[3] = 96 },
    (c: Climb) => { c.detail!.secs[8] = 1250 },
    (c: Climb) => { c.detail!.watts[4] = NaN },
    (c: Climb) => { c.detail!.watts.pop() },
    (c: Climb) => { c.watts = 500 },
  ]) {
    const c = ascent(); edit(c)
    const r = paceClimb(c)
    assert.ok(!r.ok && r.reason.length > 0)
  }
  const c = ascent()
  for (const watts of [NaN, -51, 55, Infinity]) assert.equal(paceClimb(c, { watts }).ok, false)
  assert.equal(paceClimb(c, { mode: 'start', watts: -10 }).ok, false)
  c.detail!.meters = c.detail!.meters.map((_, i) => i * 15)
  assert.equal(paceClimb(c, { mode: 'steep' }).ok, false)
  assert.equal(result(c, { mode: 'steep', watts: 0 }).secondsSaved, 0)
})

test('stopped riding time is not counted as resistance even at a plausible average speed', () => {
  const c = ascent()
  c.end -= 30
  const r = paceClimb(c)
  assert.equal(r.ok, false)
  if (!r.ok) assert.match(r.reason, /stop/)
})

test('each virtual section starts alongside the recorded ride and the eight gaps add up to the displayed change', () => {
  const base = ascent()
  for (const mode of ['watts', 'start', 'steep', 'best'] as const) {
    const { reference, climb } = result(base, { mode, best: ascent(580) })
    const parts = climbSplits(reference, climb)
    assert.equal(parts.length, 8)
    let gap = 0
    for (const part of parts) {
      const a = climbSection(reference, part.from, part.to), b = climbSection(climb, part.from, part.to)
      assert.equal(a.detail!.secs[0], 0)
      assert.equal(b.detail!.secs[0], 0)
      assert.equal(b.secs - a.secs, part.gained)
      assert.ok(b.detail!.hr.every(Number.isNaN))
      gap += b.secs - a.secs
    }
    assert.equal(gap, Math.round(climb.secs) - Math.round(reference.secs))
  }
})

test('a target finish solves for either direction and reproduces that time at the estimated watts', () => {
  const c = ascent()
  const range = pacingBounds(c, 'target')
  assert.ok(range.ok)
  for (const t of [range.min, 580, 600, 625, range.max]) {
    const r = result(c, { mode: 'target', targetSeconds: t })
    close(r.climb.secs, t)
    close(result(c, { watts: r.wattsAdded }).climb.secs, t)
    close(workKJ(r.climb), r.workKJ)
    assert.equal(Math.sign(r.wattsAdded), Math.sign(600 - t))
    assert.ok(r.climb.detail!.hr.every(Number.isNaN))
  }
  for (const t of [0, NaN, 540.2, range.min - 1, range.max + 1]) assert.equal(paceClimb(c, { mode: 'target', targetSeconds: t }).ok, false)
  assert.equal(paceClimb(c, { mode: 'target' }).ok, false)
})

test('limits account for low power and constrain the work-matched shifts', () => {
  const c = ascent()
  c.detail!.watts[2] = 42
  for (const mode of ['watts', 'start', 'steep'] as const) {
    const range = pacingBounds(c, mode)
    assert.ok(range.ok)
    assert.ok(range.max < 50)
    for (const watts of [range.min, range.max]) assert.ok(paceClimb(c, { mode, watts }).ok)
    assert.equal(paceClimb(c, { mode, watts: range.max + 1 }).ok, false)
  }
})

test('target times accept minutes and seconds and longer finishes with hours', () => {
  assert.equal(readTarget('46:22'), 2782)
  assert.equal(readTarget(' 1:05:30 '), 3930)
  assert.equal(readTarget('65:30'), 3930)
  for (const bad of ['25', '12:1', '46:60', '1:60:01', '-1:10', '0:01:14:50', '', 'NaN:15']) assert.ok(Number.isNaN(readTarget(bad)))
})
