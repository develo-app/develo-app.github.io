import assert from 'node:assert/strict'
import { test } from 'node:test'
import { pack } from '../src/calc/lines.ts'
import { player, type Attempt } from '../src/ui/climb-play.ts'
import { bestEfforts, replayPower, wattsAt } from '../src/ui/climb-power.ts'

function attempt(secs: number[], watts: number[], start = 0, end = secs.at(-1)!, fine?: string): Attempt {
  return { name: 'Ride', css: 'gold', fine, climb: {
    start, end, secs: secs.at(-1)!, meters: 1800, gain: 100, watts: 200, hr: 150, shape: [.25, .5, .75],
    detail: { from: null, to: null, path: [], meters: [], watts, hr: [], road: [], secs },
  } }
}

test('five-second power uses only full buckets on the climb, including after the start and finish were trimmed', () => {
  const line = replayPower(attempt([0, 10, 17.4], [1, 2, 3], 3, 20, pack([850, 180, 220, 210, 960])))
  assert.ok(line.fine)
  assert.deepEqual(line.samples.map(p => p.t), [0, 4, 9, 14, 17.4])
  assert.equal(wattsAt(line, 0), 180)
  assert.equal(wattsAt(line, 6.5), 200)
  assert.equal(wattsAt(line, 17.4), 210)
  assert.ok(Number.isNaN(wattsAt(line, 17.41)))
})

test('a stop, a different time origin, or a short ride trace uses the timed climb samples', () => {
  const fine = pack([900, 900, 900, 900])
  for (const run of [
    attempt([0, 7, 30], [100, 200, 120], 0, 19, fine),
    attempt([3, 10, 33], [100, 200, 120], 0, 30, fine),
    attempt([0, 7, 30], [100, 200, 120], 0, 30, fine),
  ]) {
    const line = replayPower(run)
    assert.equal(line.fine, false)
    assert.equal(wattsAt(line, 3.5), 150)
    assert.equal(wattsAt(line, 7), 200)
    assert.equal(wattsAt(line, 30), 120)
  }
})

test('repeated timestamps and a zero watt coast stay distinct from missing power', () => {
  const line = replayPower(attempt([0, 10, 10, 20, 30], [0, 100, 200, NaN, 120]))
  assert.equal(wattsAt(line, 0), 0)
  assert.equal(wattsAt(line, 10), 200)
  for (const t of [-1, 11, 20, 29, 31, NaN]) assert.ok(Number.isNaN(wattsAt(line, t)))
  assert.equal(wattsAt(line, 30), 120)
  const gap = replayPower(attempt([0, 15], [100, 100], 0, 15, pack([0, NaN, 150])))
  assert.equal(wattsAt(gap, 2), 0)
  assert.ok(Number.isNaN(wattsAt(gap, 7)))
  assert.equal(wattsAt(gap, 12), 150)
  assert.ok(Number.isNaN(wattsAt(replayPower(attempt([0, 30], [])), 0)))
  const absent = replayPower({ ...attempt([0, 30], [0, 0]), fine: null })
  assert.equal(absent.samples.length, 0)
  assert.equal(wattsAt(replayPower(attempt([0, 0], [0, 123])), 0), 123)
})

test('seeking by time pauses both markers and updates the common distance even after the first finish', () => {
  const rides = [attempt([0, 40, 100], [100, 200, 300]), attempt([0, 70, 120], [100, 240, 300])]
  const p = player(rides), [a, b] = rides.map(replayPower)
  let distance = -1
  p.tell = s => { distance = s }
  p.play()
  p.seekTime(40)
  assert.equal(p.playing, false)
  assert.equal(p.belongs(0), .5)
  assert.equal(p.belongs(1), 2 / 7)
  assert.equal(distance, p.belongs(1))
  assert.equal(wattsAt(a!, p.time), 200)
  assert.equal(wattsAt(b!, p.time), 180)
  p.play()
  assert.equal(p.time, 40)
  p.seekTime(110)
  assert.equal(p.belongs(0), 1)
  assert.equal(distance, .9)
  assert.ok(Number.isNaN(wattsAt(a!, p.time)))
  assert.equal(wattsAt(b!, p.time), 288)
  p.seekTime(NaN)
  assert.equal(p.time, 110)
  p.seekTime(125)
  assert.equal(p.time, p.finish)
  p.seekTime(-1)
  assert.equal(p.time, 0)
})

test('best power ranks complete five-second buckets inside the climb and keeps the first tie', () => {
  const values = [950, ...Array(12).fill(240), ...Array(12).fill(240), 999]
  const line = replayPower(attempt([0, 60, 125], [180, 230, 200], 3, 128, pack(values)))
  assert.deepEqual(bestEfforts(line, 1, [60, 120, 300]), [
    { rider: 1, start: 2, end: 62, watts: 240 }, { rider: 1, start: 2, end: 122, watts: 240 },
  ])
  // The final plotted bucket touches the finish but doesn't contain five elapsed seconds inside it.
  assert.deepEqual(bestEfforts(replayPower(attempt([0, 59], [120, 210], 0, 59, pack(Array(12).fill(180)))), 0, [60]), [])
})

test('coasting contributes zero, gaps split efforts, and stopped clocks cannot create power records', () => {
  const values = [650, 400, NaN, ...Array(11).fill(300), 0, NaN, ...Array(9).fill(330)]
  const data = pack(values)
  const peaks = bestEfforts(replayPower(attempt([0, 60, 125], [130, 120, 130], 0, 125, data)), 0, [60, 120])
  assert.deepEqual(peaks, [{ rider: 0, start: 15, end: 75, watts: 275 }])
  assert.deepEqual(bestEfforts(replayPower(attempt([0, 60, 175], [130, 120, 130], 0, 125, data)), 0, [60]), [])
})

test('long climbs keep each rider’s strongest 5 and 20 minutes on that rider’s clock', () => {
  const power = [...Array(60).fill(100), ...Array(180).fill(180), ...Array(60).fill(300)]
  const line = replayPower(attempt([0, 450, 1500], [150, 150, 150], 0, 1500, pack(power)))
  assert.deepEqual(bestEfforts(line, 0, [300, 1200]), [
    { rider: 0, start: 1200, end: 1500, watts: 300 }, { rider: 0, start: 300, end: 1500, watts: 210 },
  ])
})
