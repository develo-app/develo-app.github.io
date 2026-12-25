import './fixed-date.ts'
import assert from 'node:assert/strict'
import { afterEach, test } from 'node:test'
import { summarize, type RideSummary } from '../src/calc/evaluate.ts'
import { buildSteps, LIBRARY, minSeconds, type WorkoutId } from '../src/calc/library.ts'
import { dayOf, isoOf, type UsualWeek } from '../src/calc/plan.ts'
import { askDid, cleanPlan, comingWeek, noteVisit, readKept, saveKept, weekOffer, workoutOn } from '../src/ui/plan-choices.ts'
import { dayReason } from '../src/ui/plan-words.ts'
import { turnLine } from '../src/ui/plan-notices.ts'
import { choose, makeSource, refresh, state } from '../src/ui/state.ts'

const box = new Map<string, string>(), before = state.source
Object.defineProperty(globalThis, 'localStorage', { configurable: true, value: { getItem: (k: string) => box.get(k) ?? null, setItem: (k: string, v: string) => box.set(k, v), removeItem: (k: string) => box.delete(k), key: (i: number) => [...box.keys()][i] ?? null, get length() { return box.size } } })
afterEach(() => { box.clear(); refresh(); choose(before) })

const today = '2026-12-16', day = dayOf(today)
const easy = (ago: number, minutes = 90, w = 150, ftp = 230): RideSummary => summarize({ id: `e${ago}`, date: isoOf(day - ago), name: 'Ride', indoor: true, minutes, ftp, stream: w ? { watts: Array(minutes * 60).fill(w), hr: [] } : null })
const intervals = (id: WorkoutId, ago: number, ftp = 230, blocks = LIBRARY[id].blocks) => { const watts = buildSteps(id, Math.round(LIBRARY[id].start * ftp), minSeconds(id, blocks) / 3600, ftp, { blocks }).flatMap(s => Array(s.secs).fill(s.watts)); return summarize({ id: `h${ago}`, date: isoOf(day - ago), name: 'Ride', indoor: true, minutes: watts.length / 60, ftp, stream: { watts, hr: [] } }) }
/** Ten weeks with a workout on Tuesday and Saturday. Today is a Wednesday. */
const habit = () => Array.from({ length: 10 }, (_, k) => 7 * k).flatMap(k => [intervals('4 x 8', 8 + k), easy(6 + k), intervals('4 x 8', 4 + k), easy(3 + k)])
function rider(rides: RideSummary[], now = today, guess = false) { refresh(); choose(makeSource({ id: 'q', label: '', about: '', today: now, estimate: 230, own: true, guess }, () => rides)); return readKept() }
/** A hard workout before the usual one on Saturday. */
const soon = (c: ReturnType<typeof comingWeek>) => c.plan.slice(0, 3).some(d => d.kind === 'hard')
const asked = { workout: '4 x 8' as const, watts: 235, blocks: 4, waits: false }

test('a planned workout that was ridden but not found counts as hard until the rider answers', () => {
  const k = rider([...habit(), easy(1, 70, 0)]); k.asked[isoOf(day - 1)] = asked
  const plain = comingWeek({ ...k, asked: {} }), c = comingWeek(k)
  assert.equal(soon(plain), true, 'without the record another workout comes before Saturday')
  assert.equal(soon(c), false); assert.equal(askDid(c)?.date, isoOf(day - 1))
  for (const did of ['all', 'part'] as const) { k.did = { [isoOf(day - 1)]: did }; const d = comingWeek(k); assert.equal(askDid(d), null); assert.equal(soon(d), false) }
  k.did = { [isoOf(day - 1)]: 'other' }; assert.equal(soon(comingWeek(k)), true); assert.equal(askDid(comingWeek(k)), null)
})
test('an easy or very short ride on a workout day is not taken for the workout', () => {
  for (const r of [easy(1, 70, 130), easy(1, 15, 0)]) { const k = rider([...habit(), r]); k.asked[isoOf(day - 1)] = asked; assert.equal(askDid(comingWeek(k)), null) }
})
test('a planned workout ridden below the cutoffs is found and moves the target', () => {
  const weak = { ...intervals('4 x 8', 1, 210), ftp: 230 }; assert.equal(summarize({ id: 'x', date: today, name: '', indoor: true, minutes: 60, ftp: 260, stream: null }).facts, null)
  const lost = { ...weak, facts: { ...weak.facts!, workout: null } }, k = rider([...habit(), lost]); k.asked[isoOf(day - 1)] = asked
  const c = comingWeek(k); assert.equal(askDid(c), null); assert.equal(c.history['4 x 8'].at(-1)!.date, isoOf(day - 1)); assert.equal(c.days.find(d => d.date === day - 1)!.type, '4 x 8')
})
test('a visit keeps the workouts of the coming days, and a different workout on such a day still counts', () => {
  const k = rider(habit()), c = comingWeek(k); assert.ok(noteVisit(k, c)); assert.ok(!noteVisit(k, comingWeek(k)))
  const hard = c.plan.filter(d => d.kind === 'hard').map(d => isoOf(d.date)); assert.ok(hard.length >= 2); assert.deepEqual(Object.keys(k.asked).sort(), hard)
  assert.ok(Object.entries(k.asked).every(([date, a]) => !!a.ahead === (date !== today)))
  const m = rider([...habit(), intervals('3 x 15', 1)]); m.asked[isoOf(day - 1)] = { ...asked, ahead: true }; assert.equal(comingWeek(m).history['3 x 15'].length, 1)
  m.asked[isoOf(day - 1)] = asked; assert.equal(comingWeek(m).history['3 x 15'].length, 0)
})

test('the usual week stays when rides are missed, and a clear change is only offered', () => {
  const full = habit(), k = rider(full, isoOf(day - 35)); noteVisit(k, comingWeek(k)); const first = k.base!; assert.ok(first); saveKept(k)
  const less = full.filter(r => dayOf(r.date) < day - 35 || r.id.startsWith('h')), later = rider([...less.filter(r => dayOf(r.date) < day - 35), ...less.filter(r => dayOf(r.date) >= day - 35).filter((_, i) => i % 2)])
  assert.deepEqual(later.base, first); const c = comingWeek(later); assert.equal(c.week.total, first.week.total); assert.ok(c.suggested.week.total < first.week.total - 1)
  const offer = weekOffer(later, c)!, w = offer.week as UsualWeek; assert.ok(offer.hours && !offer.hard); assert.equal(w.total, c.suggested.week.total)
  later.base = { week: w, on: today }; assert.equal(weekOffer(later, comingWeek(later)), null); assert.equal(comingWeek(later).week.total, w.total)
  assert.equal(weekOffer({ ...later, base: first, week: first.week }, c), null, 'the week the rider entered is left alone')
})

test('a new rider rides easy until they say they do intervals', () => {
  const k = rider([easy(1, 60, 150, 145), easy(6, 60, 150, 145)]), c = comingWeek(k); assert.ok(c.askFirst); assert.ok(c.plan.every(d => d.kind !== 'hard')); assert.ok(c.days.every(d => !d.hard))
  assert.ok(c.plan.some(d => /until you say/.test(dayReason(d, c, k)))); assert.equal(turnLine(k, c), '')
  k.knows = true; const yes = comingWeek(k); assert.ok(!yes.askFirst); assert.equal(yes.plan.filter(d => d.kind === 'hard').length, 1)
  assert.ok(!comingWeek(rider(habit())).askFirst)
})
test('after months without a ride, the plan starts easy with the hours from before', () => {
  const k = rider(habit().map(r => ({ ...r, date: isoOf(dayOf(r.date) - 90) }))), c = comingWeek(k); assert.equal(c.back?.cause, 'break'); assert.ok(c.plan.every(d => d.kind !== 'hard')); assert.ok(!c.suggested.general)
  const hours = c.plan.reduce((a, d) => a + d.hours, 0); assert.ok(hours > 0 && hours <= 0.62 * c.week.total, `${hours} of ${c.week.total}`)
  assert.ok(c.plan.some(d => /get back into riding/.test(dayReason(d, c, k)))); assert.ok(c.plan.every(d => !/undefined|NaN/.test(dayReason(d, c, k))))
  k.skipReturn = [c.back!.key]; const usual = comingWeek(k); assert.ok(usual.back!.skipped); assert.ok(usual.plan.some(d => d.kind === 'hard'))
})
test('without any power, workouts have no watts', () => {
  const k = rider(habit().map(r => ({ ...r, facts: null, intervalTag: 'Intervals' })), today, true), c = comingWeek(k); assert.ok(c.noPower)
  const d = c.plan.find(v => v.kind === 'hard')!, w = workoutOn(d, c); assert.ok(w.feel); assert.ok(Number.isNaN(w.watts))
})
test('a "no race" answer is forgotten once its day is long past', () => {
  const k = rider(habit()), next = isoOf(dayOf(today) + 1); k.noRace = [isoOf(dayOf(today) - 400), next]; saveKept(k); assert.deepEqual(readKept().noRace, [next])
})
test('the new choices survive a settings file, and spoiled ones are dropped', () => {
  const k = rider(habit()); noteVisit(k, comingWeek(k)); k.did = { [today]: 'part' }; k.skipReturn = ['break:2026-11-01']; k.knows = true; k.noRace = [isoOf(dayOf(today) + 2)]
  saveKept(k); const again = readKept(); assert.deepEqual([again.did, again.skipReturn, again.knows, again.noRace, again.base], [k.did, k.skipReturn, true, k.noRace, k.base])
  const bad = cleanPlan({ did: { [today]: 'maybe', x: 'all' }, skipReturn: ['<b>', 4], base: { week: { hours: [1] }, on: 'x' }, knows: 'yes', noRace: ['soon', 3] }) as Record<string, unknown>
  for (const key of ['did', 'skipReturn', 'base', 'knows', 'noRace']) assert.equal(bad[key], undefined)
})
