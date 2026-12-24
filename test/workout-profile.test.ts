import assert from 'node:assert/strict'
import { test } from 'node:test'
import { buildSteps, LIBRARY } from '../src/calc/library.ts'
import { zwoXml } from '../src/calc/zwo.ts'
import { partAt, profileSteps } from '../src/ui/draw-plan.ts'

test('the profile keeps both phases of a hard start and shows elapsed time and percent of threshold', () => {
  const steps = profileSteps([
    { secs: 900, watts: 115, hard: false, text: 'Warm-up' },
    { secs: 60, watts: 330, hard: true, text: 'Start hard', label: 'Interval 1, hard start' },
    { secs: 120, watts: 285, hard: true, text: 'Settle in' },
    { secs: 75, watts: 115, hard: false, text: '' },
  ], 230)
  assert.equal(steps[1]!.label, 'Interval 1, hard start')
  assert.deepEqual(steps.map(v => [v.when, v.duration, v.power, v.basis]), [
    ['0:00 to 15:00', '15 min', '115 W', '50% FTP'],
    ['15:00 to 16:00', '1 min', '330 W', '143% FTP'],
    ['16:00 to 18:00', '2 min', '285 W', '124% FTP'],
    ['18:00 to 19:15', '1 min 15 s', '115 W', '50% FTP'],
  ])
  assert.deepEqual([0, 899, 900, 959, 960, 1080, 1155].map(t => partAt(steps, t)), [0, 0, 1, 1, 2, 3, 3])
})

test('the sprint readout distinguishes a previous best from a guide and hides drawing-only watts', () => {
  const step = { secs: 6, watts: 860, hard: true, free: true, text: 'Sprint' }
  const steps = profileSteps([{ ...step, reference: true }, { ...step, reference: false }, { ...step, text: 'Ride by feel', watts: 250 }], 230)
  assert.deepEqual(steps.map(v => [v.power, v.basis]), [['860 W', 'Best 6 s'], ['By feel', ''], ['250 W', 'Guide · 109% FTP']])
})

test('touching near narrow sprints can select the nearest one while the exact recovery is still available', () => {
  const sprint = { secs: 6, watts: 845, hard: true, text: 'Sprint', free: true, reference: true }
  const easy = { secs: 120, watts: 115, hard: false, text: 'Easy' }
  const steps = profileSteps([easy, sprint, easy, sprint, easy], 230)
  assert.equal(partAt(steps, 119), 0)
  assert.equal(partAt(steps, 119, 20), 1)
  assert.equal(partAt(steps, 126), 2)
  assert.equal(partAt(steps, 126, 20), 1)
  assert.equal(partAt(steps, 190, 20), 2)
  assert.equal(partAt(steps, 190, 65), 3)
  assert.equal(partAt(steps, 248, 65), 3)
})

test('every profile ends with the last Zwift second, including when steps by feel share a FreeRide', () => {
  for (const [id, workout] of Object.entries(LIBRARY)) for (const feel of [true, false]) {
    const steps = buildSteps(id, 240, workout.minimum / 3600, 230, { feel })
    const parts = profileSteps(steps, 230)
    const file = zwoXml(id, '', steps, 230)
    const duration = [...file.matchAll(/Duration="(\d+)"/g)].reduce((a, m) => a + Number(m[1]), 0)
    assert.equal(parts.at(-1)!.end, duration, id)
    assert.equal(duration, workout.minimum, id)
    for (const [i, v] of parts.entries()) {
      assert.equal(partAt(parts, v.start), i)
      assert.equal(partAt(parts, v.end - 0.01), i)
      if (workout.sprint && v.hard) assert.equal(v.power, 'By feel')
    }
  }
})
