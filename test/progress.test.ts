import assert from 'node:assert/strict'
import { test } from 'node:test'
import { summarize, type RideSummary } from '../src/calc/evaluate.ts'
import { pack } from '../src/calc/lines.ts'
import { dayOf } from '../src/calc/plan.ts'
import { lateShare } from '../src/calc/durability.ts'
import { periods, trainingBlocks } from '../src/calc/progress.ts'

const today = '2026-12-16'
function ride(date: string, watts = 200, indoor = true): RideSummary {
  return summarize({ id: date, date, indoor, name: 'Ride', minutes: 10, stream: {
    watts: new Array(600).fill(watts), hr: new Array(600).fill(135),
  } })
}

test('training blocks include both boundaries, keep weekdays aligned and exclude future rides', () => {
  for (const period of ['six', 'twelve', 'year'] as const) {
    const [a, b] = periods(today, period), days = period === 'twelve' ? 84 : 42
    assert.equal(dayOf(a.to) - dayOf(a.from) + 1, days)
    assert.equal(dayOf(b.to) - dayOf(b.from) + 1, days)
    assert.equal(dayOf(a.to) - dayOf(b.to), period === 'year' ? 364 : days)
    const rides = [a.to, a.from, b.to, b.from].map(d => ride(d))
    const { recent, prior } = trainingBlocks([...rides, ride('2026-12-17', 450), ride(a.to, 500, false)], today, period, true, 135)
    assert.deepEqual(recent.rides, rides.slice(0, 2))
    assert.deepEqual(prior.rides, rides.slice(2))
    assert.equal(recent.power.find(p => p.seconds === 300)!.best!.ride, rides[0])
    assert.equal(recent.minutes, 20)
  }
})

test('each power test uses the year ending in its own block and the same riding setting', () => {
  const { recent, prior } = trainingBlocks([ride('2026-10-20'), ride('2026-12-10', 180), ride('2026-12-08', 400, false)], today, 'six', true, 135)
  assert.equal(prior.power[0]!.tested, true)
  assert.equal(recent.power[0]!.best!.value, 180)
  assert.equal(recent.power[0]!.tested, false)
  assert.equal(recent.power.at(-1)!.best, undefined)
  assert.equal(recent.power.at(-1)!.tested, false)
})

test('steady power uses one median per ride near a shared heart rate', () => {
  const a = ride(today), b = ride('2026-12-15')
  const window = (hr: number, w: number) => ({ hr, w, ride: a.id, indoor: true, week: a.week, kj: 200, temp: 20, seW: 0, seHr: 0 })
  a.windows = [window(132, 120), window(135, 180), window(138, 210), window(139, 400)]
  b.windows = [window(135, 150)]
  const { recent } = trainingBlocks([a, b], today, 'six', true, 135)
  assert.deepEqual(recent.steady.map(r => r.value), [180, 150])
  assert.equal(trainingBlocks([a, b], today, 'six', true, NaN).recent.steady.length, 0)
})

test('repeatability matches the workout and repeat counts, excluding races and zero-power sets', () => {
  function session(date: string, reps: number, watts = 190) {
    const r = ride(date)
    r.facts!.workout = { kind: '30/15', label: '30/15', blocks: [200, watts].map((w, i) => ({ start: 800 * i, secs: 600, reps, w, hr: 150 })) }
    return r
  }
  const a = session(today, 13), b = session('2026-10-24', 13), other = session('2026-10-25', 10)
  const { formats } = trainingBlocks([a, b, other, { ...a, race: true }, session('2026-12-07', 13, 0)], today, 'six', true, 135)
  assert.deepEqual(formats.map(f => f.pairs), [1, 0])
  assert.equal(formats[0]!.first[0]!.value, 95)
  assert.equal(formats[0]!.second[0]!.ride, b)
  assert.equal(formats[0]!.first.length, 1)
})

test('late starts after the chosen work, counts coasting and requires complete data', () => {
  const r = ride(today), f = r.facts!, values = new Array(720).fill(100), read = (kj = 250, secs = 3600) => { const v = { ...r, facts: { ...f, secs, trace: { ...f.trace, fine: pack(values) } } }; return lateShare(v, kj) }
  values.fill(300, 480, 540); values.fill(210, 540, 600)
  // The hard 5 minutes start after 240 kJ, so they are late for 0 kJ only, and what follows counts after 250 kJ.
  assert.ok(read() > 70 && read() < 100); assert.equal(Math.round(read(500)), NaN)
  values.fill(100); values.fill(300, 0, 60); values.fill(210, 540, 600); assert.equal(read(), 70); values.fill(0, 400); assert.ok(read() < 70)
  assert.ok(Number.isNaN(read(250, 3610))); values[350] = NaN; assert.ok(Number.isNaN(read()))
})
