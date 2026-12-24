// The made-up riders end near the visitor's own date, so their stories have to hold in any season and on any weekday.
import './fixed-date.ts'
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { evaluate, summarize } from '../src/calc/evaluate.ts'
import { dayOf, isoOf } from '../src/calc/plan.ts'
import { demoRides, localDate, RIDERS, TODAY } from '../src/demo.ts'

const kept = new Map<string, string>()
;(globalThis as any).localStorage = { getItem: (k: string) => kept.get(k) ?? null, setItem: (k: string, v: string) => { kept.set(k, v) } }
const { choose, loaded, pickedRider, pickRider, presentTime, sources } = await import('../src/ui/state.ts')

const expected = { improving: ['better', 'better'], steady: ['same'], new: ['unknown'] } as Record<string, string[]>
for (const today of ['2027-03-07', '2027-07-05', '2027-10-29']) test(`every demo rider keeps their story on ${today}`, () => {
  for (const p of RIDERS) assert.deepEqual(evaluate(demoRides(p, today).map(summarize), today)!.comparisons.map(c => c.answer.verdict), expected[p.id], p.id)
})

test('on every weekday the rides end shortly before today', () => {
  for (const p of RIDERS) for (let k = 0; k < 7; k++) {
    const today = isoOf(dayOf('2027-03-01') + k), rides = demoRides(p, today), last = rides.at(-1)!.date
    assert.ok(last < today && dayOf(today) - dayOf(last) <= 7, `${p.id} on ${today}: ${last}`); assert.equal(new Set(rides.map(r => r.id)).size, rides.length)
  }
})

test('a ride keeps its date, name, and length when the visitor comes back four weeks later', () => {
  const now = demoRides(RIDERS[2]!, TODAY), later = new Map(demoRides(RIDERS[2]!, isoOf(dayOf(TODAY) + 28)).map(r => [r.id, r])), still = now.filter(r => later.has(r.id))
  assert.ok(still.length > now.length / 2 && still.length < now.length)
  for (const r of still) { const v = later.get(r.id)!; assert.deepEqual([v.date, v.name, v.minutes, v.indoor, v.stream!.temp![0]], [r.date, r.name, r.minutes, r.indoor, r.stream!.temp![0]]) }
})

test('today is the date on this device, not the date in London', () => {
  assert.equal(localDate(new Date(2027, 0, 5, 0, 10)), '2027-01-05'); assert.equal(localDate(new Date(2027, 11, 31, 23, 50)), '2027-12-31')
  assert.ok(sources.every(s => s.today === TODAY), 'the clock in the tests')
})

test('a climb link still opens when the start of the climb has moved by some seconds', () => {
  choose(sources.find(s => s.id === 'new')!)
  const id = loaded().roads[0]!.times[0]!.id, cut = id.lastIndexOf('-') + 1, moved = id.slice(0, cut) + (Number(id.slice(cut)) + 20)
  assert.equal(presentTime(id), id); assert.equal(presentTime(moved), id)
  for (const gone of ['new-2020-01-01-900', 'new-', '', 'x']) assert.equal(presentTime(gone), gone)
})

test('the chosen rider is remembered, and a damaged entry counts as none', () => {
  assert.equal(pickedRider(), undefined)
  pickRider(sources.find(s => s.id === 'steady')!); assert.equal(pickedRider()!.id, 'steady'); assert.deepEqual([...kept.keys()], ['develo.demoRider'])
  kept.set('develo.demoRider', 'nobody'); assert.equal(pickedRider(), undefined)
})
