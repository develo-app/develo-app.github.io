import assert from 'node:assert/strict'
import { test } from 'node:test'
import { climbSections, climbSplits, sectionStats } from '../src/calc/climb-splits.ts'
import type { Climb } from '../src/calc/climbs.ts'

function climb(secs?: number[], meters = 4000): Climb {
  return { start: 0, end: 400, meters, gain: 300, shape: [.25, .5, .75], watts: NaN, hr: NaN, secs: secs?.at(-1) ?? 400,
    detail: secs && { from: null, to: null, path: [], road: [], meters: [], watts: [], hr: [], secs } }
}

test('a section measures changes to the lead, including a lost lead and a tied finish', () => {
  const a = climb([0, 45, 100, 150, 204, 250, 300, 350, 400])
  const b = climb([0, 50, 100, 150, 200, 250, 300, 350, 400])
  const x = climbSplits(a, b)
  assert.deepEqual(x.map(v => v.gained), [5, -5, 0, -4, 4, 0, 0, 0])
  assert.deepEqual(x[1], { from: 0.125, to: 0.25, first: 55, second: 50, gained: -5 })
  assert.deepEqual(climbSplits(b, a).map(v => v.gained), [-5, 5, 0, 4, -4, 0, 0, 0])
  assert.ok(climbSplits(a, a).every(v => v.gained === 0))
})

test('distance boundaries interpolate across samples, include stops and preserve elapsed totals', () => {
  const x = climb(Array.from({ length: 61 }, (_, i) => 1 + 10 * i + (i >= 19 ? 80 : 0)))
  const y = climb(Array.from({ length: 81 }, (_, i) => 7.5 * i), 4010)
  const rows = climbSplits(x, y)
  assert.deepEqual(rows.map(r => r.gained), [0, 0, -80, 0, 0, 0, 0, 0])
  assert.equal(rows.reduce((s, r) => s + r.first, 0), 680)
  assert.equal(rows.reduce((s, r) => s + r.second, 0), 600)
  const few = climbSplits(climb([0, 150.1, 302.5, 455.2, 605.8]), y)
  assert.equal(few.length, 4)
  assert.equal(few.reduce((s, r) => s + r.gained, 0), -6)
})

test('invalid or missing times leave the comparison unavailable', () => {
  const a = climb([0, 100, 200])
  for (const b of [climb(), climb([]), climb([0, 200]), climb([0, 0, 0]), climb([0, 60, 40]), climb([0, NaN, 50]), climb([0, 60, 100], 0)]) {
    assert.deepEqual(climbSplits(a, b), [])
    assert.deepEqual(climbSplits(b, a), [])
  }
})

test('a single ride keeps the same distance boundaries and elapsed times', () => {
  const a = climb(Array.from({ length: 61 }, (_, i) => i * 8))
  const sections = climbSections(a)
  assert.equal(sections.length, 8)
  assert.deepEqual(sections[5], { from: 5 / 8, to: 6 / 8, first: 60 })
  assert.deepEqual(climbSections(climb()), [])
})

test('split power and pulse weight each part by time and divide the distance in half', () => {
  const a = climb([0, 10, 40], 500)
  Object.assign(a.detail!, { watts: [0, 200, 300], hr: [120, 140, 160], meters: [0, 40, 25] })
  const v = sectionStats(a, { from: 0, to: 1 })
  assert.deepEqual(v, { grade: 5, watts: 212.5, hr: 145, firstHalf: 100, secondHalf: 250 })
  const inner = sectionStats(a, { from: 0.25, to: 0.75 })
  assert.deepEqual(inner, { grade: 5, watts: 206.25, hr: 142.5, firstHalf: 150, secondHalf: 225 })
  assert.equal(sectionStats(a, { from: 0.5, to: 1 }).grade, -6)
  assert.ok(Number.isNaN(sectionStats(a, { from: 0, to: 1 }, true).hr))
})

test('missing samples and zero elapsed time cannot create readings or wipe out coasting', () => {
  const a = climb([0, 0, 60, 80, 100])
  Object.assign(a.detail!, { watts: [300, 0, 0, NaN, 280], hr: [100, 0, NaN, 160, 180] })
  const v = sectionStats(a, { from: 0, to: 1 })
  assert.equal(v.watts, 0)
  assert.equal(v.hr, 170)
  assert.ok(Number.isNaN(v.secondHalf) && Number.isNaN(v.grade))
  assert.ok(Number.isNaN(sectionStats(a, { from: 0, to: 0.25 }).watts))
  assert.ok(Number.isNaN(sectionStats(climb(), { from: 0, to: 1 }).hr))
})
