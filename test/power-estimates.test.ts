import assert from 'node:assert/strict'
import { test } from 'node:test'
import { summarize, type RideSummary } from '../src/calc/evaluate.ts'
import { pack } from '../src/calc/lines.ts'
import { dayOf, isoOf } from '../src/calc/plan.ts'
import { compoundScore, modelEfforts, powerEstimates } from '../src/calc/power-estimates.ts'

const today = '2026-12-17', date = (ago: number) => isoOf(dayOf(today) - ago)
const meter = { scope: 'indoor' as const, date: date(90) }
const flat = (n: number, v: number) => Array<number>(n).fill(v)
function ride(ago: number, seconds: number, watts: number): RideSummary {
  return summarize({ id: `${ago}-${seconds}-${watts}`, indoor: true, date: date(ago), name: 'Example',
    minutes: seconds / 60, stream: { watts: flat(seconds, watts), hr: flat(seconds, 148) } })
}
// CP = 240 W and W′ = 25.2 kJ. The three durations divide the reserve exactly.
const triple = () => [ride(0, 180, 380), ride(15, 420, 300), ride(41, 720, 275)]
const fit = (rs: RideSummary[]) => powerEstimates(rs, today, true, meter).critical

test('CP and W′ recover a known curve in watts and kJ, including day 42', () => {
  const rows = triple()
  const result = fit([...rows, ride(-1, 720, 500), ride(91, 720, 450), { ...ride(2, 720, 400), commute: true },
    { ...ride(4, 720, 400), indoor: false }])
  assert.equal(result.reason, null)
  assert.ok(Math.abs(result.cp - 240) < 1e-8)
  assert.ok(Math.abs(result.reserve - 25.2) < 1e-8)
  assert.deepEqual(result.efforts.map(e => e.ride.id), rows.map(r => r.id))
  assert.ok(result.pairs.every(v => Math.abs(v.reserve - 25.2) < 1e-8 && Math.abs(v.cp - 240) < 1e-8))
  assert.equal(fit([rows[0]!, rows[1]!, ride(42, 720, 275)]).reason, 'missing')
})

test('nested or duplicate efforts count once per date. The fit chooses the strongest independent combination', () => {
  const rows = triple(), both = ride(0, 420, 303)
  assert.equal(fit([rows[0]!, both, rows[2]!]).reason, 'dates')
  const result = fit([...rows, both, ride(9, 180, 365)])
  assert.equal(result.reason, null)
  assert.deepEqual(result.efforts.map(e => e.ride.date), rows.map(r => r.date))
  assert.equal(fit([both]).reason, 'missing')
  assert.equal(fit([ride(3, 720, 300)]).reason, 'dates')
})

test('old bests can flag insufficient recent evidence but never become current inputs', () => {
  const rows = triple()
  assert.deepEqual(fit([...rows, ride(90, 180, 401)]), { reason: 'below', missing: [180] })
  assert.equal(fit([...rows, ride(90, 180, 400)]).reason, null)
  assert.equal(fit([ride(0, 720, 250), ride(1, 720, 250), ride(2, 720, 250)]).reason, 'shape')
  assert.equal(fit([ride(0, 180, 430), ride(1, 420, 410), ride(2, 720, 240)]).reason, 'shape')
})

test('the profile and ride review can reproduce the same effort from complete bins', () => {
  const r = ride(0, 426, 300)
  r.facts!.trace.fine = pack([0, ...flat(84, 300), 450])
  const seven = modelEfforts(r).find(e => e.secs === 420)
  assert.deepEqual(seven, { secs: 420, watts: 300, start: 5 })
  const missing = ride(0, 425, 300)
  missing.facts!.trace.fine = pack([NaN, ...flat(84, 300)])
  assert.deepEqual(modelEfforts(missing), [])
  const short = ride(0, 425, 300)
  short.facts!.trace.fine = pack(flat(84, 300))
  assert.deepEqual(modelEfforts(short), [])
})

test('a current rolling FTP takes precedence over a separate FTP20 proxy and leaves the rider settings alone', () => {
  const r = ride(1, 1200, 340), r2 = ride(4, 2400, 330)
  const run = (ago: number, watts = 336) => powerEstimates([r, r2], today, true, meter, { date: date(ago), watts })
  assert.equal(run(1).ftp, 336)
  assert.equal(run(41).ftp, 336)
  assert.equal(run(1).ftp20, 323)
  assert.equal(run(1).longer?.ride, r2)
  assert.equal(run(42).ftp, 323)
  assert.equal(run(-1).ftp, 323)
  assert.equal(run(1, Infinity).ftp, 323)
  assert.equal(powerEstimates([r, ride(70, 1200, 365)], today, true, meter).ftp, null)
  assert.equal(powerEstimates([ride(42, 1200, 360)], today, true, meter).ftp, null)
  assert.equal(powerEstimates([], today, false, meter, { date: today, watts: 310 }).ftp, 310)
})

test('compound score uses the unrounded five-minute effort and weight from that ride', () => {
  const effort = { ...ride(4, 300, 400.25), weightKg: 75 }
  const rows = [{ ...ride(1, 300, 398), weightKg: 73 }, effort, ride(-1, 300, 485), ride(42, 300, 425)]
  const five = powerEstimates(rows, today, true, meter).five!
  const value = compoundScore(five.watts, five.ride.weightKg)!
  assert.equal(five.ride, effort)
  assert.equal(value.relative, 400.25 / 75)
  assert.ok(Math.abs(value.score - 400.25 ** 2 / 75) < 1e-9)
  for (const missing of [0, -1, NaN, Infinity, undefined]) assert.equal(compoundScore(300, missing), null)
  assert.equal(compoundScore(0, 80), null)
  assert.equal(powerEstimates([ride(0, 299, 350)], today, true, meter).five, undefined)
})
