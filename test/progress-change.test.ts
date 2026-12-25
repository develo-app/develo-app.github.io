import assert from 'node:assert/strict'
import { test } from 'node:test'
import { cellChange, cellValue, directionGuide, dotPlace, progressChange } from '../src/ui/progress-change.ts'

test('the direction of better efficiency is a sentence, never an arrow that reads as a result', () => {
  assert.match(directionGuide.efficiency, /^Higher power/)
  assert.match(directionGuide.pulse, /^Lower heart rate/)
  for (const text of Object.values(directionGuide)) assert.doesNotMatch(text, /[↑↓]/)
})

test('dots keep the order of the values and stay inside the row', () => {
  assert.equal(dotPlace(100, 100, 300), 4)
  assert.equal(dotPlace(200, 100, 300), 50)
  assert.equal(dotPlace(300, 100, 300), 96)
  assert.equal(dotPlace(100, 100, 100), 50)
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

test('the change in a table row is the difference between the two values shown', () => {
  assert.deepEqual([cellValue('efficiency', 248.6), cellValue('efficiency', 241.7), cellChange('efficiency', 248.6, 241.7)], ['249 W', '242 W', '+7 W'])
  assert.deepEqual([cellValue('pulse', 129.24), cellValue('pulse', 131.36), cellChange('pulse', 129.24, 131.36)], ['129.2', '131.4', '−2.2'])
  assert.deepEqual([cellValue('time', 97560), cellValue('time', 76320), cellChange('time', 97560, 76320)], ['27.1 h', '21.2 h', '+5.9 h'])
  assert.deepEqual([cellValue('continuous', 420), cellValue('continuous', 660), cellChange('continuous', 420, 660)], ['7 min', '11 min', '−4 min'])
  assert.equal(cellChange('continuous', 5400, 1800), '+60 min'); assert.equal(cellChange('time', 0, 30), '−30 s'); assert.equal(cellChange('efficiency', 200.2, 199.8), '0 W')
  assert.deepEqual([cellValue('time', null), cellChange('time', null, 60), cellChange('pulse', 120, NaN)], ['no data', '', ''])
})

test('a missing or invalid reading cannot produce a change', () => {
  assert.equal(progressChange('time', null, 0), null)
  assert.equal(progressChange('efficiency', 180, null), null)
  assert.equal(progressChange('pulse', NaN, 130), null)
  assert.equal(progressChange('continuous', 0, Infinity), null)
})
