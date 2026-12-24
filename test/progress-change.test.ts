import assert from 'node:assert/strict'
import { test } from 'node:test'
import { directionGuide, progressChange } from '../src/ui/progress-change.ts'

test('the direction of better efficiency depends on which reading is held steady', () => {
  assert.equal(directionGuide.efficiency.arrow, '↑')
  assert.equal(directionGuide.pulse.arrow, '↓')
  assert.equal(directionGuide.time.arrow, '')
  assert.equal(directionGuide.continuous.arrow, '')
})

test('changes compare recent with earlier at the precision of the displayed readings', () => {
  assert.equal(progressChange('efficiency', 181.6, 178.3), '4 W higher')
  assert.equal(progressChange('efficiency', 177, 178), '1 W lower')
  assert.equal(progressChange('efficiency', 177.4, 176.7), 'No change')
  assert.equal(progressChange('pulse', 121.4, 122.6), '1.2 bpm lower')
  assert.equal(progressChange('pulse', 127.56, 127.44), '0.2 bpm higher')
  assert.equal(progressChange('pulse', 120.99, 121.02), 'No change')
})

test('time in range and continuous stretches describe volume and duration', () => {
  assert.equal(progressChange('time', 600, 300), '5 min more')
  assert.equal(progressChange('time', 0, 30), '30 s less')
  assert.equal(progressChange('continuous', 0, 0), 'No change')
  assert.equal(progressChange('continuous', 90, 180), '1 min shorter')
  assert.equal(progressChange('continuous', 4200, 60), '1 h 9 min longer')
})

test('a missing or invalid reading cannot produce a change', () => {
  assert.equal(progressChange('time', null, 0), null)
  assert.equal(progressChange('efficiency', 180, null), null)
  assert.equal(progressChange('pulse', NaN, 130), null)
  assert.equal(progressChange('continuous', 0, Infinity), null)
})
