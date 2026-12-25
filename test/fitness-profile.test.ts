import assert from 'node:assert/strict'
import { test } from 'node:test'
import { summarize, type RideSummary } from '../src/calc/evaluate.ts'
import { defaultSetting, effortsAfterWork, fitnessProfile, WORK_STEP, type Equipment } from '../src/calc/fitness-profile.ts'
import { pack } from '../src/calc/lines.ts'
import { dayOf, isoOf } from '../src/calc/plan.ts'

const today = '2026-12-17', date = (ago: number) => isoOf(dayOf(today) - ago)
const meter: Equipment = { scope: 'indoor', date: date(120) }
const flat = (seconds: number, w: number) => new Array<number>(seconds).fill(w)
function ride(ago: number, watts: number | number[], indoor = true, hr = 135): RideSummary {
  const w = typeof watts === 'number' ? flat(2100, watts) : watts
  return summarize({ name: 'Ride', id: `${ago}-${w[0]}-${indoor}`, indoor, date: date(ago), ftp: 250,
    minutes: w.length / 60, stream: { watts: w, hr: flat(w.length, hr) } })
}
const profile = (rides: RideSummary[], indoor = true, setup = meter) =>
  fitnessProfile(rides, today, 'six', indoor, setup, 135, 250)

test('profile isolates the meter era and setting, includes boundary days and ignores future rides and commutes', () => {
  const before = ride(121, 410), first = ride(120, 315), now = ride(41, 290), earlier = ride(42, 300)
  const data = [before, first, now, earlier, ride(-1, 499), { ...ride(0, 451), commute: true }, ride(1, 391, false)]
  const p = profile(data)
  assert.equal(p.from, date(120))
  assert.equal(p.count, 1)
  assert.equal(p.curve[0]!.best?.ride, first)
  assert.equal(p.curve[0]!.recent[0]!.ride, now)
  assert.equal(p.gap?.lastNear?.ride, earlier)
  assert.equal(profile(data, true, { scope: 'outdoor', date: date(120) }).curve[0]!.best?.ride, before)
  assert.equal(profile([ride(365, 520, false), ride(364, 404, false)], false).curve[0]!.best?.watts, 404)
  assert.equal(profile(data, false, { scope: 'all', date: today }).count, 0)
  assert.equal(fitnessProfile(data, today, 'twelve', true, meter, 135, 250).count, 2)
})

test('one day counts once per duration, including the 95% boundary. A limited history cannot identify strengths', () => {
  const a = ride(0, 190), b = ride(0, 189), c = ride(42, 200)
  const one = profile([a, b, c])
  assert.equal(one.curve[0]!.near, 1)
  assert.equal(one.curve[0]!.recent[0]!.ride, a)
  assert.equal(one.strength, undefined)
  assert.equal(profile([a, b, ride(3, 199), ride(5, 196)]).strength, undefined)
  const p = profile([a, b, c, ride(20, 200), ride(30, 189)])
  assert.equal(p.curve[0]!.near, 2)
  assert.equal(p.strength?.seconds, 1200)
  assert.equal(p.gap, undefined)
  assert.equal(p.curve.at(-1)!.best, undefined)
  assert.equal(profile([]).count, 0)
  assert.equal(profile([a]).gap, undefined)
})

test('default setting favors distinct recent power days with a fallback to eligible history', () => {
  const rows = [ride(1, 220), ride(1, 210), ride(1, 240), ride(2, 225, false), ride(3, 210, false)]
  assert.equal(defaultSetting(rows, today, 'six', meter), false)
  assert.equal(defaultSetting([ride(80, 220), ride(150, 240)], today, 'six', meter), true)
})

test('endurance needs three dates and stays independent of power records and tagged workouts', () => {
  const tagged = { ...ride(0, 218), intervalTag: 'Threshold' }
  const rows = [tagged, ride(1, 150), ride(1, 162), ride(2, 161), ride(4, 216, true, 145), { ...ride(8, 315), race: true }]
  assert.equal(profile(rows).endurance.power, null)
  const p = profile([...rows, ride(3, 164), ride(42, 151), ride(44, 152), ride(50, 159)])
  assert.equal(p.endurance.days, 3)
  assert.equal(p.endurance.power, 161.5)
  assert.equal(p.previous.power, 152)
  assert.equal(p.endurance.seconds, 4 * 2100)
  assert.equal(p.curve[0]!.best?.watts, 315)
  assert.equal(fitnessProfile(rows, today, 'six', true, meter, NaN, 250).endurance.days, 0)
})

test('work excludes the effort itself and requires all five minutes after the threshold', () => {
  const w = [...flat(1000, 250), ...flat(300, 410)]
  const full = effortsAfterWork(ride(0, w))
  assert.equal(full[1]!.start, 1000)
  assert.equal(full[1]!.watts, 410)
  assert.deepEqual(full[0], full[1])
  assert.equal(effortsAfterWork(ride(0, w.slice(0, -1))).length, 1)
  const bad = ride(1, w)
  bad.facts!.trace.fine = pack([NaN, ...flat(259, 200)])
  assert.deepEqual(effortsAfterWork(bad), [])
  const short = ride(2, w)
  short.facts!.trace.fine = pack(flat(198, 200))
  assert.deepEqual(effortsAfterWork(short), [])
})

test('durability uses the whole-ride best from the same recording and prefers support on three dates', () => {
  const a = ride(0, [...flat(300, 420), ...flat(1900, 200), ...flat(300, 320)])
  const other = ride(1, [...flat(300, 527), ...flat(2300, 190)])
  const longest = ride(2, flat(6300, 210))
  const p = profile([a, other, longest])
  const level = p.durability.suggested!
  assert.equal(level.kj, 500)
  assert.equal(level.days, 3)
  assert.equal(level.best.ride, a)
  assert.equal(level.best.full, 420)
  assert.equal(level.best.watts, 320)
  assert.equal(p.durability.levels.at(-1)!.days, 1)
  assert.equal(profile([a, other]).durability.suggested!.days, 2)
})

test('all workload levels agree with an independent scan over full five-second intervals, including coasting', () => {
  const values = Array.from({ length: 1832 }, (_, i) => i % 11 ? 150 + i * 53 % 180 : 0)
  const r = ride(1, [...values.flatMap(v => flat(5, v)), 500, 500])
  const curve = effortsAfterWork(r)
  const sums = [0]
  for (const v of values) sums.push(sums.at(-1)! + v)
  for (let i = 0; i <= curve.length; i++) {
    const candidates = sums.slice(0, -60).flatMap((v, j) => v * 5 < i * WORK_STEP * 1000 ? [] :
      [{ start: j * 5, secs: 300, watts: (sums[j + 60]! - v) / 60 }])
    const best = candidates.sort((a, b) => b.watts - a.watts)[0]; assert.deepEqual(curve[i] && { start: curve[i]!.start, secs: curve[i]!.secs, watts: curve[i]!.watts }, best)
  }
})
