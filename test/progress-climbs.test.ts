import assert from 'node:assert/strict'
import { test } from 'node:test'
import type { Climb } from '../src/calc/climbs.ts'
import { summarize } from '../src/calc/evaluate.ts'
import { dayOf } from '../src/calc/plan.ts'
import { climbDates, climbPeriod, passValue, timedPass } from '../src/calc/progress-climbs.ts'

function attempt(date: string, seconds: number, power = true) {
  const ride = summarize({ id: date, date, indoor: false, name: 'Hill', minutes: 10, stream: {
    watts: power ? new Array(600).fill(200) : [], hr: new Array(600).fill(135),
  } })
  const climb: Climb = { meters: 1600, secs: seconds, start: 0, end: seconds, gain: 100, watts: 205, hr: 130, shape: [.25, .5, .75],
    detail: { from: null, to: null, path: [], road: [], meters: [0, 25, 50, 75, 100],
      secs: [0, 60, 180, 240, seconds], hr: [], watts: [100, 200, 300, 300, 200] } }
  return { climb, ride }
}

test('older roads use two complete date ranges ending with the last actual ride', () => {
  const [recent, prior] = climbDates('2022-01-01', '2022-01-05', 0)
  assert.deepEqual(recent, { from: '2022-01-03', to: '2022-01-05' })
  assert.deepEqual(prior, { from: '2021-12-31', to: '2022-01-02' })
  for (const n of [42, 90, 365]) {
    const [a, b] = climbDates('2022-01-01', '2022-01-05', n)
    assert.equal(dayOf(a.to) - dayOf(b.to), n)
    assert.equal(dayOf(a.from) - dayOf(b.to), 1)
  }
})

test('each range retains its fastest actual attempt and its median including ties', () => {
  const attempts = [attempt('2022-01-05', 310), attempt('2022-01-04', 310), attempt('2022-01-03', 400), attempt('2022-01-01', 300)]
  const [a, b] = climbDates('2022-01-01', '2022-01-05', 0)
  const latest = climbPeriod(attempts, a, 'time')
  assert.equal(latest.typical, 310)
  assert.equal(latest.fastest, attempts[0])
  assert.equal(climbPeriod(attempts, b, 'time').fastest, attempts[3])
  assert.ok(Number.isNaN(climbPeriod([], a, 'time').typical))
})

test('pacing weights time in each half and keeps missing power out of averages', () => {
  const a = attempt('2022-01-01', 300), b = attempt('2022-01-02', 350, false)
  assert.equal(passValue(a, 'power'), 205)
  assert.equal(passValue(a, 'pacing'), 275 - (150 + 2 * 250) / 3)
  assert.ok(Number.isNaN(passValue(b, 'pacing')))
  assert.ok(Number.isNaN(passValue(b, 'power')))
  assert.equal(timedPass(b), true)
  b.ride.minutes = 45
  assert.equal(timedPass(b), false)
})
