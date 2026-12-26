import './fixed-date.ts'
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { summarize, type RideSummary } from '../src/calc/evaluate.ts'
import { dayOf, isoOf } from '../src/calc/plan.ts'
import { rideLead } from '../src/ui/ride-lead.ts'
import { setUnits } from '../src/ui/settings.ts'

setUnits('miles')
const today = '2026-12-16', on = (ago: number) => isoOf(dayOf(today) - ago)
const made = (ago: number, w: number[], o: Partial<Parameters<typeof summarize>[0]> = {}): RideSummary => { const date = on(ago); return summarize({ id: `r${ago}`, date, indoor: true, name: 'Ride', minutes: w.length / 60, ftp: 250, stream: { watts: w, hr: w.map(() => 135) }, ...o }) }
const flat = (min: number, w: number) => new Array<number>(min * 60).fill(w)
const sets = (w: number, n = 3) => [...flat(15, 120), ...Array.from({ length: n }, () => [...flat(15, w), ...flat(5, 110)]).flat(), ...flat(5, 110)]
const words = (r: RideSummary, rides: RideSummary[], climbs: Parameters<typeof rideLead>[2] = []) => { const l = rideLead(r, rides, climbs); return l && [l.lead, ...l.rest] }

test('a workout is compared with earlier ones of its kind in the same setting', () => {
  const r = made(0, sets(240)); assert.equal(r.facts?.workout?.kind, '15 min')
  assert.match(words(r, [r])![0]!, /, your first workout of this kind indoors\.$/)
  const outside = made(20, sets(260), { indoor: false }), later = { ...made(0, sets(270)), id: 'later', date: on(-3) }
  assert.match(words(r, [later, r, outside])![0]!, /your first workout/)
  assert.match(words(r, [r, made(14, sets(234))])![0]!, / at 240 W, 6 W more than the only earlier workout of this kind indoors\.$/)
  assert.match(words(r, [r, made(14, sets(234)), made(30, sets(238))])![0]!, /, 2 W more than any earlier workout of this kind indoors\.$/)
  assert.match(words(r, [r, made(14, sets(245))])![0]!, /, 5 W below your highest for this kind of workout indoors, from Dec 2, 2026\.$/)
  assert.match(words(r, [r, made(14, sets(240))])![0]!, /, the same as your highest/)
})

test('a climb leads only when it was faster than every attempt before it', () => {
  const r = made(0, flat(60, 150))
  assert.equal(words(r, [r], [{ name: 'Quarry Hill', secs: 514, earlier: [522, 600] }])![0], '8:34 on Quarry Hill, 8 seconds faster than any earlier time.')
  assert.equal(words(r, [r], [{ name: 'Quarry Hill', secs: 514, earlier: [515] }])![0], '8:34 on Quarry Hill, 1 second faster than the time before.')
  for (const earlier of [[], [514.2], [500, 600]]) assert.match(words(r, [r], [{ name: 'Quarry Hill', secs: 514, earlier }])![0]!, /^An easy ride\./)
})

test('an ordinary ride says how hard it was, from its own FTP', () => {
  assert.deepEqual(words(made(0, flat(60, 150)), []), ['An easy ride. All of it was below 188 W.'])
  assert.deepEqual(words(made(0, [...flat(40, 150), ...flat(20, 200)]), []), ['A moderate ride. 33% of it was at 188 W or more.'])
  assert.equal(words(made(0, flat(60, 150), { ftp: undefined }), []), null)
})

test('a race is ranked among races of about the same length', () => {
  const race = (ago: number, w: number, min = 60) => made(ago, flat(min, w), { race: true }), r = race(0, 230)
  assert.equal(words(r, [r, race(9, 220)]), null)
  assert.equal(words(r, [r, race(9, 220), race(18, 225), race(27, 260, 20)])![0], '230 W normalized power, your highest in 3 races of about this length indoors.')
  assert.equal(words(r, [r, race(9, 240), race(18, 225)])![0], '230 W normalized power, your 2nd highest in 3 races of about this length indoors.')
})

test('the longest ride and the best power need enough riding to compare with', () => {
  const r = made(0, flat(120, 150)), past = [7, 14, 21, 28, 35].map(d => made(d, flat(60, 140)))
  assert.ok(!words(r, [r, ...past])!.some(t => /longest|longer/.test(t)))
  assert.ok(words(r, [r, ...past, made(100, flat(60, 140))])!.includes('2 h 0 min, longer than any earlier ride.'))
  assert.ok(words(r, [r, ...past, made(100, flat(130, 140))])!.includes('Your longest ride since Sep 7, 2026.'))
  assert.equal(words(r, [r, ...past])![0], '150 W for 60 minutes, your best indoors in 90 days.')
  assert.ok(!words(r, [r, ...past.slice(1)])!.some(t => /your best/.test(t)))
})

test('heart rate gets a sentence only when it is clearly different', () => {
  const beats = (ago: number, hr: number) => { const w = flat(60, 160); return made(ago, w, { stream: { watts: w, hr: w.map(() => hr) } }) }, past = [7, 14, 21, 28, 35].map(d => beats(d, 135))
  assert.ok(words(beats(0, 128), past)!.includes('At 160 W your heart rate was 128 bpm, 7 bpm lower than usual for that power.'))
  assert.ok(!words(beats(0, 132), past)!.some(t => /heart rate/.test(t)))
})
