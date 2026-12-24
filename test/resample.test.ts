import assert from 'node:assert/strict'
import { test } from 'node:test'
import { everySecond } from '../src/calc/resample.ts'

test('a ride saved every second is not touched, pauses included', () => {
  const s = { watts: [1, 2, 3, 4], hr: [1, 2, 3, 4] }; assert.deepEqual(everySecond(s, [5, 6, 7, 305]), { ...s, clock: [0, 1, 2, 300] }); assert.equal(everySecond(s, undefined), s)
})
test('a ride saved every few seconds gets its real length, with stops left out', () => {
  const r = everySecond({ watts: [], hr: [100, 104, 110, 110, 113], meters: [0, 40, 70, 70, 100] }, [0, 4, 7, 607, 610])
  assert.equal(r.hr.length, 4 + 3 + 1 + 3 + 1); assert.deepEqual(Array.from(r.meters!).slice(0, 8), [0, 10, 20, 30, 40, 50, 60, 70]); assert.equal(r.meters![r.meters!.length - 1], 100)
})
