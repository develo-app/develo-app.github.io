// Rides that intervals.icu linked to a planned workout, with its name and tags. All made up.
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { summarize, type RideSummary } from '../src/calc/evaluate.ts'
import { asRidden, namedIn } from '../src/calc/planned.ts'
import { daysRidden } from '../src/calc/plan.ts'
import { edited, FIELDS, readList } from '../src/connect/activity.ts'

const steady = (secs: number, w: number) => Array<number>(secs).fill(w)
const easy = [...steady(1800, 160), ...steady(300, 285), ...steady(3000, 165)]
const eights = [...steady(900, 150), ...Array.from({ length: 4 }, () => [...steady(480, 268), ...steady(120, 110)]).flat(), ...steady(600, 140)]
const ride = (watts: number[], more: Partial<RideSummary>): RideSummary => ({ ...summarize({ id: 'x', date: '2026-03-05', start: '2026-03-05T09:30:00', name: 'Ride', indoor: true, minutes: Math.round(watts.length / 60), ftp: 250, stream: { watts: Float64Array.from(watts), hr: Float64Array.from(watts, () => 135), cadence: Float64Array.from(watts, () => 88), temp: Float64Array.from(watts, () => NaN) } as never }), ...more })

test('a linked ride does not keep the name and tag of a workout that its recording does not show', () => {
  const r = asRidden(ride(easy, { planned: true, name: '30/15s at 300 W', intervalTag: '30/15' }))
  assert.equal(r.name, 'Morning indoor ride'); assert.equal(r.intervalTag, undefined); assert.equal(r.notRidden, '30/15s at 300 W')
  assert.equal(daysRidden([ride(easy, { intervalTag: '30/15' })], false)[0]!.hard, true); assert.equal(daysRidden([r], false)[0]!.hard, false)
})
test('a linked ride that shows the workout stays as it is, and another workout than the planned one loses the name', () => {
  const done = ride(eights, { planned: true, name: '4 x 8 min', intervalTag: '4 × 8 min' }); assert.equal(asRidden(done), done)
  const other = asRidden(ride(eights, { planned: true, name: '30/15s at 300 W' })); assert.equal(other.notRidden, '30/15s at 300 W'); assert.ok(other.facts?.workout)
})
test('a tag or name the rider gave, a race, a ride without power and names that cannot be checked are left alone', () => {
  const same = (r: RideSummary) => assert.equal(asRidden(r), r)
  same(ride(easy, { name: '30/15s at 300 W', intervalTag: '30/15' })); same(ride(easy, { planned: true, race: true, name: '4 x 8 min' })); same({ ...ride(easy, { planned: true, name: '4 x 8 min' }), facts: null })
  for (const name of ['Easy', 'Sprints 3 x 5', 'Sweet spot 3 x 15', 'Intervals', 'Ride on 2026-03-05']) same(ride(easy, { planned: true, name }))
})
test('formats are read from the names riders and calendars use', () => {
  for (const [text, want] of [['30/15s at 420 W', { short: '30/15' }], ['3 sets of 13: 30-15', { short: '30/15' }], ['4x8 seiler', { secs: 480, times: 4 }], ['Threshold, 3 x 15 min at 335 W', { secs: 900, times: 3 }], ['8 × 2 min', { secs: 120, times: 8 }], ['Zwift Racing League 2026/27', null], ['Tour 1 x 60', null]] as const) assert.deepEqual(namedIn(text), want, text)
})
test('the link is read from the list, and linking a ride later changes the kept ride without a new download', () => {
  assert.ok(FIELDS.includes('paired_event_id'))
  const [a] = readList([{ id: 'i1', start_date_local: '2026-03-05T09:30:00', type: 'VirtualRide', name: '4 x 8 min', moving_time: easy.length, paired_event_id: 7 }])!, t = { before: 250, after: 0 }
  const now = edited(ride(easy, { id: 'i1' }), a!, t); assert.equal(now?.planned, true); assert.equal(edited(now!, a!, t), null); assert.equal(edited(now!, { ...a!, paired_event_id: undefined }, t)?.planned, undefined)
})
