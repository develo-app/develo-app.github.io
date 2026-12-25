// What Now says after an easy ride, what the ride page says about the week, and what the progress page says to a new rider.
import './fixed-date.ts'
import assert from 'node:assert/strict'
import { test } from 'node:test'
import type { RideSummary } from '../src/calc/evaluate.ts'
import { summarize } from '../src/calc/evaluate.ts'
import { demoRides, RIDERS, TODAY } from '../src/demo.ts'

;(globalThis as any).localStorage = { getItem: () => null, setItem: () => {} }
const { rideFact } = await import('../src/ui/ride-fact.ts')
const { weekWithout } = await import('../src/ui/ride-week.ts')
const { whenCompared } = await import('../src/ui/progress-change.ts')
const { comingWeek, readKept } = await import('../src/ui/plan-choices.ts')
const { choose, loaded, sources } = await import('../src/ui/state.ts')

const all = demoRides(RIDERS[2]!).map(summarize).reverse(), easy = all.find(r => r.indoor && !r.facts?.workout && !r.race && r.minutes > 60)!
test('an easy ride is compared with similar rides', () => {
  // Steady parts at the same power, with a heart rate that is 4 bpm lower on the latest ride.
  const steady = (r: RideSummary, hr: number): RideSummary => ({ ...r, windows: Array.from({ length: 3 }, () => ({ w: 140, hr, kj: 0, temp: NaN, seW: 0, seHr: 0, ride: r.id, week: r.week, indoor: r.indoor })) })
  const rides = all.map(r => steady(r, r === easy ? 124 : 128)), n = rides.filter(r => r.indoor && r.facts && r.date < easy.date).length
  assert.equal(rideFact(rides.find(r => r.id === easy.id)!, rides), `Your heart rate was 124 bpm at about 140 W. That is 4 bpm lower than the middle value of ${n} rides from the 90 days before.`)
  // Without steady parts, the share of the ride in the endurance range is left.
  const quiet = all.map(r => ({ ...r, windows: [] })); assert.match(rideFact(quiet.find(r => r.id === easy.id)!, quiet), /^\d+% of this ride was in the endurance range\. The middle value of \d+ similar rides is \d+%\.$/)
  assert.equal(rideFact(easy, [easy]), 'There are too few similar rides to compare it with yet.')
})
test('a ride without power is compared by heart rate', () => {
  const bare = (i: number, hr: number): RideSummary => ({ ...easy, id: `b${i}`, date: `2026-12-0${i}`, facts: null, basics: { hr } as RideSummary['basics'], windows: [] })
  const rides = [bare(5, 128), bare(4, 131), bare(3, 130), bare(2, 135)]
  assert.equal(rideFact(rides[0]!, rides), 'Your heart rate averaged 128 bpm. That is 3 bpm lower than the middle value of 3 similar rides.')
  assert.equal(rideFact(rides[0]!, rides.slice(0, 2)), 'This ride has no recorded power.')
})

test('leaving out one ride does not change the usual week behind the plan', () => {
  choose(sources.find(s => s.id === 'new')!)
  const { rides } = loaded(), k = readKept(), c = comingWeek(k)
  for (const r of rides.slice(0, 8)) { const without = weekWithout(k, c, r, rides); assert.deepEqual(without.week, c.week); assert.equal(without.days.length, c.days.length - (rides.filter(v => v.date === r.date).length === 1 && !r.commute ? 1 : 0)) }
})

test('a rider without an earlier period hears when the comparisons start', () => {
  assert.equal(whenCompared(['2026-12-01', '2026-11-20'], 'six', TODAY, null), 'The comparisons start on Jan 1, 2027, when the earlier period has its first ride.')
  assert.equal(whenCompared(['2026-11-20'], 'twelve', TODAY, true), 'The comparisons start on Feb 12, 2027, when the earlier period has its first indoor ride.')
  assert.match(whenCompared(['2025-01-10', '2026-12-01'], 'six', TODAY, null), /^There are no rides from .* to compare with/)
})
