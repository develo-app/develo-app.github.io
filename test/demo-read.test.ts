// The made-up riders are read by several workers, and the welcome page has numbers made ahead of time. Both must give what the
// rides give.
import './fixed-date.ts'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import { mondayOf, weekOf } from '../src/calc/answer.ts'
import { summarize } from '../src/calc/evaluate.ts'
import { dayOf, isoOf } from '../src/calc/plan.ts'
import { demoRides, demoWeeks, ftpNow, RIDERS, TODAY } from '../src/demo.ts'
import { loaded, makeSource, sources } from '../src/ui/state.ts'
import { climbPicture, fitnessPicture, shippedFor, type Shipped } from '../src/ui/welcome-data.ts'

const sum = (x: ArrayLike<number>) => { let n = 0; for (let i = 0; i < x.length; i++) n += x[i]!; return n }
test('the weeks shared among workers hold the same rides, second by second', () => {
  for (const [p, today] of [[RIDERS[0]!, '2027-04-22'], [RIDERS[1]!, TODAY], [RIDERS[2]!, TODAY]] as const) {
    const say = (r: ReturnType<typeof demoRides>[number]) => [r.id, r.name, r.minutes, r.ftp, ...[r.stream!.watts, r.stream!.meters!, r.stream!.altitude!].map(sum)].map(v => Number.isNaN(v) ? 'none' : v).join()
    const shared = Array.from({ length: 5 }, (_, part) => [...demoWeeks(p, today, week => week % 5 === part)].flat()).flat().sort((a, b) => a.date.localeCompare(b.date))
    assert.deepEqual(shared.map(say), demoRides(p, today).map(say))
  }
})

test('rides that were worked out elsewhere are used in the order of their dates', () => {
  const s = sources.find(v => v.id === 'new')!, rides = demoRides(RIDERS[2]!).map(summarize)
  assert.equal(s.demo!.ready(), false); s.demo!.take([...rides].reverse()); assert.ok(s.demo!.ready()); assert.equal(s.demo!.more(), false)
  assert.deepEqual(s.load().rides.map(r => r.id), rides.map(r => r.id))
})

test('the FTP of a made-up rider is the one of their newest rides', () => {
  for (const p of RIDERS) { const last = demoRides(p).at(-1)!; assert.ok(Math.abs(ftpNow(p) - last.ftp!) < 1, p.id); assert.equal(sources.find(s => s.id === p.id)!.estimate, ftpNow(p)) }
})

const shipped: Shipped = JSON.parse(readFileSync(new URL('../src/ui/welcome.json', import.meta.url), 'utf8')), monday = dayOf(mondayOf(shipped.week)), p = RIDERS[0]!
// Mondays and later days, near the start and later. When this fails after a change to the calculations: npm run welcome
for (const after of [1, 2, 7 * 20 + 6]) test(`the numbers for the welcome page are those of the rides, ${after} days on`, () => {
  const today = isoOf(monday + after), rides = demoRides(p, today).map(summarize), data = loaded(makeSource({ id: `check ${after}`, label: '', about: '', estimate: ftpNow(p), today, own: false }, () => rides)), got = shippedFor(shipped, today)!
  assert.deepEqual(got.fitness, fitnessPicture(data.result!)); const { road, climb } = climbPicture(data)!
  assert.deepEqual(got.road, road); assert.deepEqual({ ...got.climb, road: 0 }, { ...climb, road: 0 })
})
test('a day that is not covered has no numbers, so the page reads the rides', () => {
  assert.equal(shippedFor(shipped, isoOf(monday - 1)), null); assert.equal(shippedFor(shipped, isoOf(monday + 7 * shipped.weeks.length)), null)
  assert.ok(shipped.weeks.length >= 52); assert.ok(weekOf(TODAY) <= shipped.week)
})
