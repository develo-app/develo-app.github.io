import './fixed-date.ts'
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { findAsked, ruledOut, withAsked } from '../src/calc/asked.ts'
import { nextGoal, readiness, taper, type GoalSession } from '../src/calc/adapt.ts'
import { summarize, type RideSummary } from '../src/calc/evaluate.ts'
import { buildSteps, LIBRARY, minSeconds, type WorkoutId } from '../src/calc/library.ts'
import { dayOf, daysRidden, isoOf, suggestWeek, thresholdSure, type Done } from '../src/calc/plan.ts'
import { RETURN, returning } from '../src/calc/returning.ts'

const today = '2026-12-16', day = dayOf(today)
const rode = (...ago: number[]): Done[] => ago.map(a => ({ date: day - a, hours: 1.5, hard: false, type: null }))
const usual = (from: number) => Array.from({ length: 24 }, (_, i) => from + 2 * i)
/** A workout as planned, with `wave` percent of slow change in the power. */
function recording(id: WorkoutId, o: { scale?: number; wave?: number; blocks?: number; ftp?: number; ago?: number } = {}): RideSummary {
  const { scale = 1, wave = 0, blocks = LIBRARY[id].blocks, ftp = 230, ago = 1 } = o, steps = buildSteps(id, Math.round(LIBRARY[id].start * ftp), minSeconds(id, blocks) / 3600, ftp, { blocks })
  let t = 0; const watts = steps.flatMap(s => Array.from({ length: s.secs }, () => s.watts * (s.hard ? scale : 1) * (1 + wave / 100 * Math.SQRT2 * Math.sin(t++ / 23))))
  return summarize({ id: `${id}-${ago}`, date: isoOf(day - ago), name: 'Ride', indoor: true, minutes: watts.length / 60, ftp, stream: { watts, hr: [] } })
}

test('a planned workout is found when its power was uneven or below the usual cutoffs', () => {
  for (const id of ['4 x 8', '3 x 15', 'twelve', 'two', 'three', '30/15', 'five', 'minute', 'down2', 'down3', 'sweet15', 'sweet20', 'sweet25', 'sweet60'] as const) {
    const watts = Math.round(LIBRARY[id].start * 230), blocks = LIBRARY[id].blocks, found = findAsked(recording(id, { scale: 0.92, wave: 5 }).facts!, { workout: id, watts, blocks }, 230)
    assert.equal(found?.id, id); assert.equal(found!.blocks.length, blocks)
    const mean = found!.blocks.reduce((a, b) => a + b.w, 0) / blocks; assert.ok(Math.abs(mean / (0.92 * watts) - 1) < 0.04, `${id}: ${mean}`)
  }
  assert.equal(recording('3 x 15', { wave: 5 }).facts!.workout, null, 'the general search misses this one')
})
test('two of four intervals still count, and a shortened workout before a race is found', () => {
  assert.equal(findAsked(recording('4 x 8', { blocks: 2 }).facts!, { workout: '4 x 8', watts: 235, blocks: 4 }, 230)?.blocks.length, 2)
  for (const id of ['four', 'twelve'] as const) assert.equal(findAsked(recording(id, { blocks: 2 }).facts!, { workout: id, watts: Math.round(LIBRARY[id].start * 230), blocks: 2 }, 230)?.blocks.length, 2)
})
test('a steady ride, a tempo ride, and a workout far below the plan are not taken for it', () => {
  const steady = (w: number) => summarize({ id: 's', date: today, name: 'Ride', indoor: true, minutes: 90, ftp: 230, stream: { watts: Array(5400).fill(w), hr: [] } })
  for (const w of [150, 200, 235]) assert.equal(findAsked(steady(w).facts!, { workout: '4 x 8', watts: 235, blocks: 4 }, 230), null)
  assert.equal(findAsked(recording('4 x 8', { scale: 0.75 }).facts!, { workout: '4 x 8', watts: 235, blocks: 4 }, 230), null)
  assert.ok(ruledOut(steady(150).facts!, { workout: '4 x 8', watts: 235, blocks: 4 }, 230)); assert.ok(!ruledOut(steady(200).facts!, { workout: '4 x 8', watts: 235, blocks: 4 }, 230))
  const own = recording('4 x 8'); assert.equal(withAsked(own, { workout: '3 x 15', watts: 212, blocks: 3 }, 230), own, 'a recognized format stays')
})

test('a break brings an easier week, a long one two, and riding on ends it', () => {
  const short = returning(rode(...usual(13)), day)!
  assert.deepEqual([short.cause, short.size, short.key, short.days.length], ['break', 12, `break:${isoOf(day - 13)}`, 7])
  assert.deepEqual(short.days.map(d => d.noHard), [true, true, true, true, false, false, false]); assert.ok(short.days.every(d => d.share === RETURN.short.share && !d.feel))
  const long = returning(rode(...usual(40)), day)!; assert.ok(long.days.every(d => d.share === 0.5 && d.noHard)); assert.equal(long.until, day + 13)
  const later = returning(rode(1, 3, 5, 8, ...usual(40)), day)!; assert.equal(later.from, day - 8); assert.ok(later.days.every(d => d.share === 0.75 && !d.noHard && d.one)); assert.equal(later.days.length, 6)
  assert.equal(returning(rode(1, 3, 5, 7, 9, 11, 14, ...usual(40)), day), null)
  assert.equal(returning(rode(...usual(9)), day), null); assert.equal(returning(rode(13, 15), day), null, 'too few rides to know what is usual')
  assert.equal(returning(rode(...Array.from({ length: 8 }, (_, i) => 14 + 7 * i)), day), null, 'one missed week is normal with one ride a week')
  assert.ok(returning(rode(...usual(13)), day, { skipped: [short.key] })!.skipped)
})
test('a longer illness and a main race are followed by easier days', () => {
  const ill = returning(rode(...usual(9)), day, { sick: { from: day - 8, well: day } })!; assert.equal(ill.cause, 'sick'); assert.equal(ill.days[0]!.noHard, true)
  assert.equal(returning(rode(...usual(3)), day, { sick: { from: day - 2, well: day } }), null)
  const race = (hours: number) => returning([{ date: day - 1, hours, hard: true, type: 'race' }, ...rode(...usual(3))], day, { mainRaces: [day - 1] })!
  assert.equal(race(5).days.length, 5); assert.equal(race(1).days.length, 3); assert.ok(race(1).days.every(d => d.noHard))
  assert.equal(returning(rode(...usual(1)), day, { mainRaces: [day + 9] }), null)
})

test('few rides give a general week and no hard day from an untested threshold', () => {
  const steady = (ago: number) => summarize({ id: `r${ago}`, date: isoOf(day - ago), name: 'Ride', indoor: false, minutes: 60, ftp: 140, stream: { watts: Array(3600).fill(150), hr: [] } })
  const few = [steady(1), steady(9)]; assert.ok(!thresholdSure(few, today)); assert.ok(thresholdSure([1, 8, 15, 22].map(steady), today)); assert.ok(thresholdSure([{ ...steady(1), ftpAfter: 200 }], today))
  assert.ok(daysRidden(few, false).every(d => !d.hard)); assert.ok(daysRidden(few).every(d => d.hard))
  assert.deepEqual([suggestWeek(few, today).general, suggestWeek(few, today).week.most], [true, 1])
  assert.equal(suggestWeek([8, 10, 12, 15, 17, 19].map(steady), today).week.most, 1)
})
test('a tag for intervals makes a day hard unless the power says otherwise', () => {
  const ride = (tag: string, w: number) => ({ ...summarize({ id: 'a', date: today, name: 'Ride', indoor: true, minutes: 40, ftp: 230, stream: { watts: Array.from({ length: 2400 }, (_, i) => i > 600 && i < 900 ? w : 120), hr: [] } }), intervalTag: tag })
  assert.ok(daysRidden([ride('Intervals', 260)])[0]!.hard); assert.ok(!daysRidden([ride('Intervals', 150)])[0]!.hard); assert.ok(!daysRidden([ride('Sweet spot', 260)])[0]!.hard)
  assert.ok(daysRidden([{ ...ride('Intervals', 0), facts: null }])[0]!.hard)
})

test('targets follow an honest 10 by feel, a light effort, and two results that agree', () => {
  const s = (ago: number, watts: number, more: Partial<GoalSession> = {}): GoalSession => ({ date: isoOf(day - ago), planned: 4, done: 4, watts, fade: 1, ...more }), none = readiness([], [], today), goal = (...h: GoalSession[]) => nextGoal('4 x 8', h, none, today, 230)
  assert.equal(goal(s(20, 235), s(8, 242, { feel: true, effort: 10 })).watts, 242)
  const light = goal(s(8, 235, { target: 235, effort: 4 })); assert.deepEqual([light.code, light.watts], ['light', 242]); assert.equal(goal(s(8, 235, { target: 235, effort: 7 })).change, 'same')
  assert.equal(goal(s(20, 235), s(8, 290, { feel: true })).code, 'feelLimited')
  assert.equal(goal(s(40, 235), s(29, 288, { feel: true }), s(8, 292, { feel: true })).watts, 288)
})
test('two main races within two weeks are named', () => {
  assert.deepEqual(taper(['2026-12-20', '2026-12-27'], today).close, [day + 4, day + 11]); assert.equal(taper(['2026-12-20', '2027-01-10'], today).close, null); assert.equal(taper(['2026-12-01', '2026-12-20'], today).close, null)
})

test('a B race is followed by fewer easier days than an A race, and a C race by none of its own', () => {
  const race = (hours: number, o: object) => returning([{ date: day - 1, hours, hard: true, type: 'race' }, ...rode(...usual(3))], day, o)
  assert.equal(race(1, { mainRaces: [day - 1] })!.days.length, 3); assert.equal(race(1, { important: [day - 1] })!.days.length, 2)
  assert.equal(race(3, { important: [day - 1] })!.days.length, 3); assert.equal(race(1, {}), null)
})
