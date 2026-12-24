// The calculations against the R version, on made-up rides. Limits: 0.1 W and 0.1 bpm in
// the design; far tighter here, since both do the same arithmetic.
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import { answerAt, RULE, RULE_LONG, type Scale } from '../src/calc/answer.ts'
import { findCorrections, readWeeks } from '../src/calc/weekly.ts'
import { findWindows, type RideWindow } from '../src/calc/windows.ts'
import { findClimbs, terrainOf } from '../src/calc/climbs.ts'
import { findWorkout } from '../src/calc/workouts.ts'

const ref = JSON.parse(readFileSync(new URL('./fixtures/reference.json', import.meta.url), 'utf8'))
const num = (x: (number | null)[]) => x.map(v => v ?? NaN)
const near = (a: number, b: number | null | undefined, what: string, tol = 1e-6) =>
  b == null ? assert.ok(Number.isNaN(a), `${what}: ${a} should be missing`) : assert.ok(Math.abs(a - b) <= tol, `${what}: ${a} is not ${b}`)

for (const [name, r] of Object.entries<any>(ref.rides)) test(`steady windows match R: ${name}`, () => {
  const s = r.stream, got = findWindows({ watts: num(s.watts), hr: num(s.hr), cadence: num(s.cadence), temp: num(s.temp) }).windows
  assert.equal(got.length, r.windows.length)
  got.forEach((g, i) => { for (const k of ['w', 'hr', 'kj', 'temp', 'seW', 'seHr'] as const) near(g[k], r.windows[i][k], `${name} ${i} ${k}`) })
})

const w = ref.windows, win: RideWindow[] = w.week.map((week: number, i: number) => ({ week, ride: w.ride[i], indoor: w.indoor[i], w: w.w[i], hr: w.hr[i], kj: w.kj[i], temp: w.temp_c[i] ?? NaN, seW: w.se_w[i], seHr: w.se_hr[i] }))

test('corrections and weekly power match R', () => {
  const c = findCorrections(win, ref.hrRef), R = ref.corrections
  near(c.slope, R.b_pool, 'slope'); near(c.temp, R.b_temp, 'temperature'); near(c.tempRef, R.temp_ref, 'reference temperature'); near(c.indoor, R.indoor_off, 'indoor')
  assert.equal(c.nTempWeeks, R.n_temp_weeks); assert.equal(c.nMixedWeeks, R.n_mixed_weeks)
  const weeks = readWeeks(win, ref.hrRef, c); assert.equal(weeks.length, ref.weeks.length)
  weeks.forEach((g, i) => { const r = ref.weeks[i]; assert.equal(g.status === 'ok', r.trusted, `week ${g.week}: ${g.status}`); assert.equal(g.nWindows, r.n_win); near(g.slope, r.slope, 'weekly slope'); near(g.power, r.power, `week ${g.week} power`) })
})

const scale: Scale = { sd: 7.3, same: 10.6, weight: 4 }
for (const [name, s] of Object.entries<any>(ref.series)) test(`answers match R: ${name}`, () => {
  const readings = s.week.map((week: number, i: number) => ({ week, power: s.power[i] ?? NaN }))
  for (const l of s.looks) { const a = answerAt(readings, l.now, scale, s.long ? RULE_LONG : RULE); assert.equal(a.verdict, l.answer, `look ${l.now}`); assert.equal(a.nRecent, l.n_recent); assert.equal(a.nBase, l.n_base); near(a.change, l.change, 'change'); near(a.half, l.half, 'margin') }
})

for (const [name, r] of Object.entries<any>(ref.workouts)) test(`workouts match R: ${name}`, () => {
  const got = findWorkout(num(r.watts), num(r.hr), 275)
  assert.equal(got?.label ?? null, r.label); assert.equal(got?.kind ?? null, r.kind); assert.equal(got?.blocks.length ?? 0, r.blocks.length)
  got?.blocks.forEach((b, i) => { const e = r.blocks[i]; assert.equal(b.start + 1, e.start); assert.equal(b.secs, e.secs); assert.equal(b.reps, e.reps); near(b.w, e.w, 'watts'); near(b.hr, e.hr, 'heart rate') })
})
for (const [name, r] of Object.entries<any>(ref.courses)) test(`climbs and terrain match R: ${name}`, () => {
  const route = { watts: num(r.watts), hr: num(r.hr), meters: num(r.meters), altitude: num(r.altitude) }, got = findClimbs(route)
  assert.equal(got.length, r.climbs.length)
  got.forEach((c, i) => { const e = r.climbs[i]; assert.equal(c.start + 1, e.start); assert.equal(c.end + 1, e.end); near(c.meters, e.dist_m, 'length'); near(c.gain, e.gain_m, 'gain'); near(c.watts, e.watts, 'watts'); near(c.hr, e.hr, 'hr'); near(c.shape[0], e.p25, 'p25'); near(c.shape[1], e.p50, 'p50'); near(c.shape[2], e.p75, 'p75') })
  const land = terrainOf(route, got); assert.deepEqual(land.map(t => [t.kind, t.secs]), r.terrain.map((t: any) => [t.terrain, t.secs])); land.forEach((t, i) => near(t.watts, r.terrain[i].watts, 'terrain watts'))
})
