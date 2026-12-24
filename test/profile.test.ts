// The fitness profile against the R version, on made-up riders, and its guards against bad data.
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import { mondayOf, weekOf } from '../src/calc/answer.ts'
import { evaluate, summarize, type Result, type RideSummary } from '../src/calc/evaluate.ts'
import { factsOf, lateEffort, lateKj } from '../src/calc/facts.ts'
import { profileOf, type Key, type Mark } from '../src/calc/profile.ts'
import { demoRides, RIDERS, TODAY } from '../src/demo.ts'

const ref = JSON.parse(readFileSync(new URL('./fixtures/profile.json', import.meta.url), 'utf8'))
const near = (a: number, b: number, what: string) => assert.ok(Math.abs(a - b) < 1e-6, `${what}: ${a} and ${b}`)
let count = 0
const ride = (date: string, indoor: boolean, power: Record<number, number | null>, late: number | null = null): RideSummary => ({ id: `r${count++}`, date, indoor, week: weekOf(date), windows: [{}],
  facts: { efforts: Object.entries(power).flatMap(([secs, watts]) => watts === null ? [] : [{ secs: Number(secs), watts, start: 0 }]), late: late === null ? null : { watts: late, start: 0, kj: 0 } } }) as unknown as RideSummary
const weekly = (weeks: [number, number][]) => ({ weeks: weeks.map(([week, power]) => ({ week, power, status: 'ok' })) }) as unknown as Result

test(`${ref.riders.length} made-up riders get the same profile as in R`, () => {
  ref.riders.forEach((r: any, i: number) => {
    const rides = r.rides.map(([date, indoor, s5, s15, s60, s300, s1200, late]: any) => ride(date, indoor, { 5: s5, 15: s15, 60: s60, 300: s300, 1200: s1200 }, late)), got = profileOf([...rides].reverse(), weekly(r.weeks), ref.today)
    assert.deepEqual(got.map(d => d.key), Object.keys(r.want), `rider ${i}`)
    for (const d of got) {
      const want = r.want[d.key], what = `rider ${i}, ${r.kind}, ${d.key}`
      const same = (m: Mark | null, w: [number, string] | null, part: string) => {
        assert.equal(!!m, !!w, `${what}, ${part}`); if (!m || !w) return
        near(m.value, w[0], `${what}, ${part}`); assert.equal(m.date, w[1], `${what}, ${part}`); assert.equal(rides.find((v: RideSummary) => v.id === m.rideId).date, m.date)
      }
      same(d.now, want.now, 'now'); assert.equal(d.current, want.current, what)
      assert.deepEqual(d.history.map(h => h.end), r.ends, what); d.history.forEach((h, k) => { same(h.mark, want.history[k], `window ${h.end}`); assert.equal(h.tested, !!h.mark) })
      if (d.key === 'easy') {
        same(d.best, want.best, 'best')
        assert.equal(!!d.yearAgo, want.yearAgo !== null, what); if (d.yearAgo) near(d.yearAgo.value, want.yearAgo, what)
        assert.equal(d.other, null); continue
      }
      same(d.best, want.best, 'best'); same(d.yearAgo, want.yearAgo, 'a year ago'); assert.equal(d.now!.indoor, want.indoor, what); assert.equal(!!d.other, !!want.other, what)
      if (d.other) { same(d.other.now, want.other[0], 'other now'); near(d.other.best!.value, want.other[1], what); assert.equal(d.other.indoor, !want.indoor) }
    }
  })
})
test('the best 5 minutes after much work match R', () => {
  for (const x of ref.late) {
    const w = x.secs.flatMap((n: number, i: number) => new Array(n).fill(x.watts[i])), got = lateEffort(w, x.after)
    assert.equal(!!got, !!x.want); if (got) { near(got.watts, x.want[0], 'watts'); assert.equal(got.kj, x.want[1]) }
  }
})
test('the work before a late effort follows the threshold, and an unknown threshold gives none', () => {
  assert.equal(lateKj(355), 1400); assert.equal(lateKj(200), 800)
  const s = { watts: new Array(7200).fill(200), hr: new Array(7200).fill(130) }
  assert.equal(factsOf(s, NaN).late, null); assert.equal(factsOf(s, 400).late, null); assert.deepEqual(factsOf(s, 200).late, { watts: 200, start: 3999, kj: 800 })
})

const dim = (rides: RideSummary[], key: Key, result: Result | null = null) => profileOf(rides, result, '2026-12-16').find(d => d.key === key)
test('weeks of easy riding give no value, and the last real effort stays', () => {
  const d = dim([ride('2026-06-01', false, { 300: 320 }), ride('2026-12-10', false, { 300: 210 })], 'fiveMinutes')!
  assert.equal(d.now!.value, 320); assert.equal(d.now!.date, '2026-06-01'); assert.equal(d.current, false); assert.deepEqual([d.history.at(-1)!.mark, d.history.at(-1)!.tested], [null, false])
})
test('a power spike does not become a best, and a short kick stays', () => {
  const usual = [ride('2026-11-20', false, { 5: 800, 15: 700, 60: 450, 300: 300 }), ride('2026-11-25', false, { 5: 620, 15: 290, 60: 260, 300: 240 })], spike = ride('2026-12-01', false, { 5: 1500, 15: 600, 60: 470, 300: 310 })
  assert.equal(dim([...usual, spike], 'sprint')!.best!.value, 800); assert.equal(dim([...usual, spike], 'oneMinute')!.best!.value, 450); assert.equal(dim([...usual, spike], 'fiveMinutes')!.best!.value, 310)
  assert.equal(dim([usual[1]!, ride('2026-12-02', false, { 5: 600, 15: 500 })], 'sprint')!.best!.value, 600)
  assert.equal(dim([usual[0]!, ride('2026-12-02', false, { 5: 1100, 15: 900 })], 'sprint')!.best!.value, 1100, 'a first real sprint counts, however far above the others')
  assert.equal(dim([...usual, ride('2026-12-03', false, { 5: 2100, 15: 2100, 60: 2100, 300: 900 })], 'fiveMinutes')!.best!.value, 300, 'a stuck sensor')
})
test('rides after today, rides without power, and no rides at all are safe', () => {
  assert.deepEqual(profileOf([], null, '2026-12-16'), []); assert.deepEqual(profileOf([ride('2027-01-01', false, { 5: 500 })], null, '2026-12-16'), [])
  assert.deepEqual(profileOf([{ ...ride('2026-12-01', false, {}), facts: null }], null, '2026-12-16'), [])
})
test('the demo riders have a profile, with and without heart rate', () => {
  for (const p of RIDERS) {
    const rides = demoRides(p), read = rides.map(summarize), d = profileOf(read, evaluate(read, TODAY), TODAY), keys = d.map(v => v.key)
    for (const k of ['sprint', 'oneMinute', 'fiveMinutes', 'threshold', 'easy']) assert.ok(keys.includes(k as Key), `${p.id} ${k}`)
    assert.ok(d.every(v => v.now && Number.isFinite(v.now.value) && v.history.length === d[0]!.history.length && v.history.at(-1)!.end === TODAY))
    if (p.id !== 'new') continue
    assert.ok(d[0]!.history.length <= 2); assert.ok(d.every(v => v.yearAgo === null))
    const none = rides.map(r => summarize({ ...r, stream: { ...r.stream!, hr: Array.from(r.stream!.hr, () => NaN) } })), bare = profileOf(none, evaluate(none, TODAY), TODAY)
    assert.deepEqual(bare.map(v => v.key), keys.filter(k => k !== 'easy'))
  }
})
test('weeks run from Monday in the fixtures as well', () => { for (const r of ref.riders) for (const [w] of r.weeks) assert.ok(r.rides.some((v: any) => v[0] >= mondayOf(w) && weekOf(v[0]) === w)) })
