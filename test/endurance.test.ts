import assert from 'node:assert/strict'
import { test } from 'node:test'
import { enduranceRange, enduranceReview, enduranceRide } from '../src/calc/endurance.ts'
import { aggregate, byWeek, enduranceRows, pulseByPower, spansMeter, suggestedBand } from '../src/calc/endurance-progress.ts'
import { summarize, type RideSummary } from '../src/calc/evaluate.ts'
import { dayOf, isoOf } from '../src/calc/plan.ts'
import { trainingBlocks } from '../src/calc/progress.ts'

const today = '2026-12-16'
const date = (n: number) => isoOf(dayOf(today) - n)
const stream = (power: (s: number) => number, pulse: (s: number) => number = () => 130, seconds = 2400) =>
  summarize({ id: today, date: today, name: 'Steady', indoor: false, minutes: seconds / 60, ftp: 240, stream: {
    watts: Array.from({ length: seconds }, (_, i) => power(i)), hr: Array.from({ length: seconds }, (_, i) => pulse(i)),
  } })

test('the endurance range respects both zone boundaries and historical thresholds', () => {
  assert.deepEqual(enduranceRange(240), { low: 132, high: 179 })
  assert.deepEqual(enduranceRange(252), { low: 139, high: 188 })
  assert.equal(enduranceRange(NaN), null)
  const r = stream(i => [131, 132, 179, 180][Math.floor(i / 600)]!)
  const report = enduranceReview(r)!
  assert.deepEqual([report.below, report.inside, report.above], [600, 1200, 600])
  assert.deepEqual([report.longest?.start, report.longest?.secs, report.high?.start], [600, 1200, 1800])
  assert.equal(enduranceReview(r, { low: 179, high: 180 })!.longest?.start, 1200)
  assert.equal(enduranceReview(r, { low: 179, high: 100 }), null)
  assert.equal(enduranceReview(r)!.longest!.start, 600)
})

test('missing power stops the run, zero watts count, and partial samples have no invented duration', () => {
  const r = stream(i => i === 901 ? NaN : i < 30 ? 0 : 150, () => NaN, 1810)
  const report = enduranceReview(r)!
  assert.equal(report.below, 30)
  assert.equal(report.inside, 1740)
  assert.equal(report.longest!.secs, 870)
  assert.equal(report.missing, 40)
  assert.equal(report.pulse, null)
  delete r.facts!.trace.endurance
  assert.equal(enduranceReview(r)!.paired, false)
  assert.equal(enduranceReview(r)!.pulse, null)
  delete r.facts!.trace.fine
  assert.equal(enduranceReview(r), null)
})

test('pulse pairs stay in range, skip warm-up, match power without reuse and retain rising heart rate', () => {
  const r = stream(i => i < 600 ? 110 : i < 1500 ? 150 : 155, i => i < 600 ? 100 : i < 1500 ? 130 : 138)
  const p = enduranceReview(r)!.pulse!
  assert.equal(p.pairs.length, 5)
  assert.deepEqual([p.first, p.last, p.difference], [{ watts: 150, hr: 130 }, { watts: 155, hr: 138 }, 8])
  assert.ok(p.pairs.every(v => v.early.start >= 600 && v.early.start < 1500 && v.late.start >= 1500))
  assert.equal(new Set(p.pairs.map(v => v.late.start)).size, p.pairs.length)
  assert.equal(enduranceReview(stream(i => i < 1500 ? 150 : 156))!.pulse, null)
  assert.equal(enduranceReview(stream(() => 150, i => i < 1700 ? 130 : NaN))!.pulse, null)
})

test('ride types and insufficient coverage do not contribute to endurance time', () => {
  const r = stream(() => 150), gaps = stream(i => i < 600 ? NaN : 150)
  const w = { ...r.facts!, workout: { kind: '8 min', label: 'Intervals', blocks: [] } }
  for (const v of [{ ...r, race: true }, { ...r, commute: true }, { ...r, facts: w }, { ...r, facts: null }, stream(() => 150, () => 130, 1799)]) {
    assert.equal(enduranceRide(v), false)
    assert.equal(enduranceReview(v), null)
  }
  const { recent } = trainingBlocks([gaps, r], today, 'six', null, 130)
  assert.deepEqual(enduranceRows(recent).time.map(x => x.value), [2400])
})

const base = stream(() => 150)
function reading(n: number, w: number, hr: number, indoor = false, temp = 20, count = 1): RideSummary {
  const id = date(n)
  return { ...base, date: id, id, indoor, windows: Array.from({ length: count }, () => ({
    w, hr, indoor, temp, ride: id, week: 0, kj: 300, seW: 0, seHr: 0,
  })) }
}
function profile(rides: RideSummary[], strict = false, meter?: string) {
  const { recent, prior } = trainingBlocks(rides, today, 'six', null, 130)
  return pulseByPower(recent, prior, 240, meter, strict)
}
const at = (rides: RideSummary[], strict = false, meter?: string) => profile(rides, strict, meter).find(b => b.w === 150)!

test('all rides is a time comparison, settings are optional filters, weeks include real zeros and preserve gaps', () => {
  const out = reading(0, 150, 130), indoor = reading(7, 160, 131, true)
  const { recent } = trainingBlocks([out, indoor, reading(42, 155, 130)], today, 'six', null, 130)
  assert.equal(recent.rides.length, 2)
  assert.equal(trainingBlocks([out, indoor], today, 'six', false, 130).recent.rides.length, 1)
  const rows = enduranceRows(recent)
  assert.equal(aggregate(rows.efficiency, 'efficiency'), 155)
  assert.equal(aggregate(rows.time, 'time'), 4800)
  assert.equal(aggregate(rows.continuous, 'continuous'), 2400)
  const weeks = byWeek([{ ride: out, value: 0 }, { ride: indoor, value: 2400 }], recent.dates, 'time')
  assert.deepEqual(weeks.map(w => w.value), [null, null, null, null, 2400, 0])
})

test('a sliding comparison needs three distinct matched days and ignores duplicated windows and dates', () => {
  const rides = [reading(1, 150, 120, false, 20, 50), reading(2, 151, 130), reading(3, 150, 140),
    reading(43, 150, 135), reading(44, 151, 135), reading(45, 150, 135)]
  const b = at(rides)
  assert.equal(b.pairs.length, 3)
  assert.equal(b.recent!.hr, 130)
  assert.equal(b.prior!.hr, 135)
  assert.equal(at([...rides.slice(0, 5), reading(44, 150, 140)]).recent, null)
  assert.equal(at([...rides.slice(0, 5), reading(45, 150, 130, true)]).prior, null)
  assert.equal(at(rides, false, date(21)).pairs.length, 0)
  assert.equal(at(rides, false, date(60)).pairs.length, 3)
  assert.equal(at([reading(4, 145, 120), reading(46, 149, 140)]).pairs.length, 0)
  assert.equal(at([reading(4, 145, 120), reading(46, 148, 140)]).pairs.length, 1)
  assert.equal(at([reading(4, 155, 120), reading(46, 155, 140)]).pairs.length, 0)
})

test('temperature matching requires two measured temperatures and a gap of at most five degrees', () => {
  const a = reading(0, 150, 135)
  for (const [temp, expected] of [[15, 1], [25.1, 0], [NaN, 0]] as const) {
    const b = reading(50, 151, 130, false, temp)
    const matched = at([a, b], true)
    assert.equal(matched.pairs.length, expected)
    assert.equal(matched.temperatureLoss, 1 - expected)
    assert.equal(matched.meterLoss, 0)
    assert.equal(at([a, b]).pairs.length, 1)
  }
})

test('matching reassigns partners when needed and suggestions depend on support, never the HR difference', () => {
  const rides = [reading(1, 150, 121), reading(2, 153, 125), reading(3, 151, 123, true),
    reading(43, 151, 125), reading(44, 148, 126), reading(45, 150, 130, true)]
  assert.equal(at(rides).pairs.length, 3)
  const a = profile(rides)
  assert.ok(a.every((b, i) => b.w === 137 + i && b.w + 4 <= 179))
  const auto = suggestedBand(a)
  assert.equal(a[auto]!.pairs.length, 3)
  assert.equal(a[auto]!.w, 153)
  const flipped = rides.map(v => ({ ...v, windows: v.windows.map(w => ({ ...w, hr: 300 - w.hr })) }))
  assert.equal(suggestedBand(profile(flipped)), auto)
  assert.equal(a[suggestedBand(profile([]))]!.w, 156)
})

test('a change on one bike keeps the other setting comparable and counts distinct lost pairs', () => {
  const rides = [1, 2, 3, 4, 5].flatMap(n =>
    [reading(n, 150, 128, n > 2), reading(n + 42, 150, 130, n > 2)])
  const { recent, prior } = trainingBlocks(rides, today, 'six', null, 130)
  const rows = [...recent.steady, ...prior.steady]
  const meter = date(5)
  const band = (scope?: 'indoor' | 'outdoor' | 'all') =>
    pulseByPower(recent, prior, 240, meter, false, scope).find(b => b.w === 150)!
  assert.equal(band().meterLoss, 5)
  assert.equal(band().pairs.length, 0)
  const indoor = band('indoor')
  assert.deepEqual(indoor.days, [5, 5])
  assert.equal(indoor.meterLoss, 3)
  assert.equal(indoor.pairs.length, 2)
  assert.ok(indoor.pairs.every(p => !p.recent.ride.indoor && !p.prior.ride.indoor))
  assert.equal(indoor.recent, null)
  const outdoor = band('outdoor')
  assert.equal(outdoor.meterLoss, 2)
  assert.equal(outdoor.pairs.length, 3)
  assert.equal(outdoor.recent?.hr, 128)
  assert.equal(outdoor.prior?.hr, 130)
  assert.ok(spansMeter(rows, meter, 'indoor'))
  assert.equal(spansMeter(rows.filter(v => !v.ride.indoor), meter, 'indoor'), false)
  assert.equal(spansMeter(rows, date(60), 'all'), false)
  assert.equal(spansMeter(rows, undefined, 'all'), false)
})

test('meter and temperature diagnostics keep the other matching rules in force', () => {
  const rides = [reading(1, 150, 125, true, 10), reading(2, 150, 130, false, 20),
    reading(44, 150, 130, true, 25), reading(45, 150, 130, false, 20)]
  const { recent, prior } = trainingBlocks(rides, today, 'six', null, 130)
  const at150 = (temp: boolean) => pulseByPower(recent, prior, 240, date(21), temp, 'indoor').find(b => b.w === 150)!
  assert.equal(at150(true).pairs.length, 1)
  assert.equal(at150(true).meterLoss, 0)
  assert.equal(at150(true).temperatureLoss, 0)
  assert.equal(at150(false).meterLoss, 1)
})
