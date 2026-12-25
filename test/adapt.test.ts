// The rules that change the plan from week to week: every row of the tables, missing data, and random calendars.
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { adjustPlan, easierWeek, easyDays, FEEL, feelDue, goalHistory, hardDayLimit, nextGoal, readiness, steadyLimit, TAPER, taper, usedToThree, weekFor, type Answer, type EasierAnswer, type GoalSession, type Hrv, type Readiness } from '../src/calc/adapt.ts'
import type { RideSummary } from '../src/calc/evaluate.ts'
import { DAYS, dayOf, isoOf, mondayBefore, planFaults, planWeek, START, stretchOf, turnOf, type Done, type Mark, type UsualWeek } from '../src/calc/plan.ts'
import { sum } from '../src/calc/stats.ts'

const TODAY = '2026-03-12', T = dayOf(TODAY), at = (back: number) => isoOf(T - back)   // a Thursday
const easy = (back: number, hr: number, o: { w?: number; indoor?: boolean; temp?: number; n?: number; workout?: boolean } = {}) => ({ id: `r${back}`, date: at(back), indoor: o.indoor ?? true, race: false, commute: false, ftp: 200, facts: o.workout ? { above: 900, workout: {} } : null, windows: Array.from({ length: o.n ?? 8 }, () => ({ w: o.w ?? 130, hr, kj: 200, temp: o.temp ?? 20 })) }) as unknown as RideSummary
const rides = (up: number) => [easy(2, 130 + up), easy(6, 130), easy(10, 131), easy(14, 129)]
const good: Answer = { date: TODAY, fatigue: 3, soreness: 4 }, bad: Answer = { date: TODAY, fatigue: 6, soreness: 3 }
const steady: Hrv[] = Array.from({ length: 28 }, (_, i) => ({ date: at(27 - i), ms: i % 2 ? 60 : 50 })), low: Hrv[] = steady.map((v, i) => i > 20 ? { ...v, ms: 35 } : v)
const ok = readiness([], [good], TODAY), hold = readiness(rides(6), [good], TODAY), tired = readiness([], [bad], TODAY), none = readiness([], [], TODAY)

test('every row of the recovery table gives its one result', () => {
  const rows: [RideSummary[], Answer[], Hrv[], string, string][] = [
    [rides(0), [good], steady, 'normal', 'allNormal'], [rides(6), [good], steady, 'hold', 'oneOff'], [rides(0), [bad], steady, 'hold', 'oneOff'], [rides(0), [good], low, 'hold', 'oneOff'], [rides(6), [bad], steady, 'easy', 'severalOff'], [rides(6), [bad], low, 'easy', 'severalOff'],
    [rides(0), [good], [], 'normal', 'allNormal'], [rides(6), [good], [], 'hold', 'oneOff'], [rides(6), [bad], [], 'easy', 'severalOff'], [rides(6), [], low, 'easy', 'severalOff'],
    [[], [good], [], 'normal', 'allNormal'], [[], [bad], [], 'easy', 'feelOff'], [rides(0), [], [], 'normal', 'allNormal'], [rides(6), [], [], 'hold', 'oneOff'], [[], [], steady, 'normal', 'allNormal'], [[], [], low, 'hold', 'oneOff'], [[], [], [], 'unknown', 'noData']]
  rows.forEach(([r, a, hrv, state, code], i) => { const x = readiness(r, a, TODAY, { hrv }); assert.deepEqual([x.state, x.code], [state, code], `row ${i}`) })
})
test('feel is off at 6 or 7, or when the two add to 10', () => {
  for (const [fatigue, soreness, off] of [[5, 4, false], [5, 5, true], [6, 1, true], [1, 7, true], [4, 4, false], [6, undefined, true], [3, undefined, null], [0, 9, null]] as const) assert.equal(readiness([], [{ date: TODAY, fatigue, soreness }], TODAY).signals[0]!.off, off, `${fatigue} and ${soreness}`)
})
test('heart rate is compared at the same power, in the same setting, and only with enough rides', () => {
  const heart = (r: RideSummary[]) => readiness(r, [], TODAY).signals[1] as any
  assert.ok(Math.abs(heart(rides(6)).change - 6) < 1e-9); assert.equal(heart(rides(4)).off, true); assert.equal(heart(rides(3.9)).off, false); assert.equal(heart(rides(-9)).off, false)
  // 10 W more is worth 4.5 beats for a threshold of 200 W, so heart rate 4.5 higher is no change.
  assert.ok(Math.abs(heart([easy(2, 134.5, { w: 140 }), easy(6, 130), easy(10, 130)]).change) < 1e-9)
  assert.equal(heart([easy(2, 130, { w: 165 }), easy(6, 130), easy(10, 130)]).missing, 'otherPower')
  assert.equal(heart([easy(2, 140), easy(6, 130, { indoor: false }), easy(10, 130, { indoor: false })]).missing, 'fewEarlierRides')
  assert.equal(heart([easy(2, 140, { indoor: false, temp: 32 }), easy(6, 130, { indoor: false }), easy(10, 130, { indoor: false })]).missing, 'hotter')
  for (const r of [[easy(4, 140), easy(6, 130), easy(10, 130)], [easy(0, 140), easy(6, 130), easy(10, 130)], [easy(2, 140, { n: 4 }), easy(6, 130), easy(10, 130)], [easy(2, 140, { workout: true }), easy(6, 130), easy(10, 130)]]) assert.equal(heart(r).missing, 'noRecentRide')
})
test('a check stands for two more days, and a new answer replaces it', () => {
  const a = [{ ...bad, date: at(2) }]; assert.equal(readiness([], a, TODAY).state, 'easy'); assert.equal(readiness([], a, TODAY).date, at(2)); assert.equal(readiness([], [{ ...bad, date: at(3) }], TODAY).state, 'unknown')
  assert.equal(readiness([], [...a, good], TODAY).state, 'normal'); assert.equal(readiness([], [{ ...bad, date: at(-1) }], TODAY).state, 'unknown')
})
test('"no" and "Too tired" decide alone, and the rider can ride anyway', () => {
  assert.equal(readiness(rides(0), [{ ...good, ready: false }], TODAY, { hrv: steady }).code, 'saidNo')
  const p = readiness(rides(0), [good], TODAY, { hrv: steady, presses: [{ date: TODAY, session: '4 x 8' }] }); assert.deepEqual([p.state, p.code, p.easyHours], ['easy', 'tooTired', 0.75])
  const anyway = readiness([], [{ ...bad, anyway: true }], TODAY); assert.deepEqual([anyway.state, anyway.anyway, anyway.easyHours, easyDays(anyway)], ['easy', true, 1, []])
  // On later days the press is feel being off: with normal heart rate that means hold.
  for (const [back, state, alone] of [[1, 'hold', 'easy'], [3, 'hold', 'easy'], [4, 'normal', 'unknown']] as const) { assert.equal(readiness(rides(0), [], TODAY, { presses: [{ date: at(back) }] }).state, state); assert.equal(readiness([], [], TODAY, { presses: [{ date: at(back) }] }).state, alone) }
  // A newer answer replaces the press, whether it is good or bad. On the day of the press, the press decides.
  for (const back of [1, 2, 3]) { const p = { presses: [{ date: at(back) }] }; assert.deepEqual([readiness([], [good], TODAY, p).state, readiness([], [good], TODAY, p).code], ['normal', 'allNormal']); assert.equal(readiness([], [bad], TODAY, p).code, 'feelOff') }
  assert.equal(readiness([], [good], TODAY, { presses: [{ date: TODAY }] }).code, 'tooTired')
  assert.equal(readiness([], [{ ...good, date: at(2) }], TODAY, { presses: [{ date: at(1) }] }).state, 'easy', 'a press after the last answer')
})

const s = (back: number, o: Partial<GoalSession> = {}): GoalSession => ({ date: at(back), planned: 4, done: 4, watts: 250, fade: 0.5, effort: 6, target: 250, ...o })
const goal = (h: GoalSession[], r: Readiness = ok, presses: { date: string }[] = []) => { const g = nextGoal('4 x 8', h, r, TODAY, 240, presses); return [g.watts, g.code] }
test('every row of the target table', () => {
  assert.deepEqual(goal([]), [Math.round(START['4 x 8'] * 240), 'first'])
  assert.deepEqual(goal([s(7)]), [252, 'held']); assert.deepEqual(goal([s(7, { effort: 8 })]), [250, 'hard']); assert.deepEqual(goal([s(7, { fade: 2 })]), [250, 'someFade']); assert.deepEqual(goal([s(7, { fade: 4.1 })]), [248, 'fell']); assert.deepEqual(goal([s(7, { effort: 9 })]), [248, 'veryHard'])
  assert.deepEqual(goal([s(7)], hold), [250, 'tired']); assert.deepEqual(goal([s(7)], tired), [250, 'tired'])
  assert.deepEqual(goal([s(7, { done: 3 })]), [250, 'cutShort']); assert.deepEqual(goal([s(7, { done: 3, why: 'tooHard' })]), [248, 'cutTooHard']); assert.deepEqual(goal([s(7, { done: 3, why: 'other' })]), [250, 'cutShort'])
  assert.deepEqual(goal([s(10, { done: 3 }), s(7, { done: 2 })]), [248, 'cutTwice']); assert.deepEqual(goal([s(10, { done: 3, why: 'other' }), s(7, { done: 2 })]), [250, 'cutShort'])
  assert.deepEqual(goal([s(7, { done: 3, effort: 10 })]), [248, 'veryHard'], 'the lowest result wins')
})
test('one raise in seven days', () => {
  const h = [s(9, { target: 247, watts: 247 }), s(6)]; assert.deepEqual(goal(h), [250, 'raisedLately']); assert.deepEqual(goal([h[0]!, s(7)]), [252, 'held'])
})
test('without a rating or a check, two held workouts at the same target are needed', () => {
  const q = { effort: undefined }
  assert.deepEqual(goal([s(7, q)]), [250, 'secondNeeded']); assert.deepEqual(goal([s(14, q), s(7, q)]), [252, 'heldTwice']); assert.deepEqual(goal([s(14, { ...q, done: 3 }), s(7, q)]), [250, 'secondNeeded'])
  assert.deepEqual(goal([s(21, { ...q, target: 247, watts: 247 }), s(14, { ...q, target: 247, watts: 247 }), s(8, q)]), [250, 'secondNeeded'], 'the one before the raise does not count')
  assert.deepEqual(goal([s(7)], none), [250, 'secondNeeded']); assert.deepEqual(goal([s(14), s(7)], none), [252, 'heldTwice'])
})
test('after six weeks the target is the lower of the last one and the starting point', () => { assert.deepEqual(goal([s(42)]), [245, 'longGap']); assert.deepEqual(goal([s(42, { watts: 230, target: 230 })]), [230, 'longGap']); assert.deepEqual(goal([s(41)]), [252, 'held']) })
test('a shortened workout never raises the target, with or without a kept target', () => {
  for (const target of [undefined, 250]) for (const effort of [undefined, 1, 6]) for (const watts of [250, 280]) { const [w] = goal([s(14, { target }), s(7, { target, effort, watts, done: 3 })]); assert.ok((w as number) <= 250) }
})
test('a workout on a "Too tired" day neither lowers nor raises', () => {
  const p = [{ date: at(3) }]; assert.deepEqual(goal([s(10), s(3, { done: 2, why: 'tooHard', effort: 10 })], ok, p), goal([s(10)])); assert.deepEqual(goal([s(10, { effort: undefined }), s(3, { effort: undefined })], ok, p), [250, 'secondNeeded'])
})
test('a set of 30/15s counts only when it is nearly whole', () => {
  const r = (reps: number[]) => [{ id: 'a', date: at(5), race: false, ftp: 240, facts: { workout: { kind: '30/15', label: '', blocks: reps.map(n => ({ reps: n, secs: n * 45, w: 280 })) } } }] as unknown as RideSummary[]
  for (const [reps, done] of [[[13, 13, 13], 3], [[13, 13, 8], 2], [[13, 12], 2]] as const) assert.equal(goalHistory(r([...reps]), '30/15', TODAY, { a: { effort: 6 } })[0]!.done, done)
})

const hardOn = (weeks: number[][]): Done[] => weeks.flatMap((w, i) => [0, 1, 2, 3, 4, 5, 6].map(k => ({ date: mondayBefore(T) - 7 * (weeks.length - i) + k, hours: 1.25, hard: w.includes(k), type: null })))
const two = [1, 5], three = [1, 3, 5], mine = { days: 2, chosen: false }
test('used to three means five of the last eight full weeks', () => {
  assert.equal(usedToThree(hardOn([three, three, three, two, three, three, two, two]), TODAY).yes, true); assert.equal(usedToThree(hardOn([three, three, two, two, three, three, two, two]), TODAY).yes, false); assert.equal(usedToThree(hardOn([three, three, three, three, three]), TODAY).yes, false)
})
test('the number of hard days, suggested or chosen', () => {
  const d2 = hardOn(Array(8).fill(two)), d3 = hardOn(Array(8).fill(three)), limit = (d: Done[], own: typeof mine, r: Readiness, easier = false) => { const x = hardDayLimit(d, own, r, TODAY, easier); return [x.limit, x.code] }
  assert.deepEqual(limit(d2, mine, ok), [3, 'extraEarned']); assert.deepEqual(limit(d2, mine, hold), [2, 'extraTired']); assert.deepEqual(limit(d2, mine, tired), [2, 'extraTired']); assert.deepEqual(limit(d2, mine, none), [2, 'extraOffered']); assert.deepEqual(limit([], mine, ok), [2, 'two'])
  assert.deepEqual(limit(d3, mine, ok), [3, 'usedToThree']); assert.deepEqual(limit(d3, mine, hold), [3, 'usedToThree']); assert.deepEqual(limit(d3, mine, none), [3, 'usedToThree']); assert.deepEqual(limit(d3, mine, tired), [2, 'extraTired'])
  for (const days of [1, 2, 3, 4]) for (const r of [ok, hold, tired, none]) { assert.deepEqual(limit(d3, { days, chosen: true }, r), [Math.min(3, days), 'chosen']); assert.deepEqual(limit(d3, { days, chosen: true }, r, true), [1, 'easierWeek']) }
  const last = d2.filter(d => d.hard).at(-1)!.date; assert.equal(hardDayLimit(d2, mine, ok, TODAY, false, { '4 x 8': [s(T - last, { done: 3 })] }).code, 'extraUnfinished')
})

test('an easier week is suggested after three normal weeks, and ignoring it is respected', () => {
  const monday = mondayBefore(T), days = (n: number) => Array.from({ length: 30 }, (_, i) => monday - 7 * 20 + 7 * i).flatMap(w => [1, 3, 5].map((k): Done => ({ date: w + k, hours: n / 3, hard: k !== 3, type: null }))).filter(d => d.date < monday + 140), ask = (t: number, a: EasierAnswer[], o = {}, marks: Mark[] = [], h = 9) => easierWeek(days(h).filter(d => d.date < t), marks, a, isoOf(t), h, o)
  assert.equal(ask(monday, []).state, 'suggested'); assert.equal(ask(monday + 2, []).state, 'suggested'); assert.equal(ask(monday + 3, []).code, 'late')
  const no: EasierAnswer[] = [{ week: isoOf(monday), answer: 'ignored' }]
  assert.deepEqual([0, 1, 2, 3, 4, 5, 6].map(k => ask(monday + k, no).state), Array(7).fill('ignored')); assert.deepEqual([1, 2, 3].map(k => ask(monday + 7 * k, no).code), ['waiting', 'waiting', 'threeWeeks'])
  const yes: EasierAnswer[] = [{ week: isoOf(monday), answer: 'accepted' }]; assert.equal(ask(monday + 4, yes).state, 'accepted'); assert.deepEqual([1, 2, 3, 4].map(k => ask(monday + 7 * k, yes).code), ['tooSoon', 'tooSoon', 'tooSoon', 'threeWeeks'])
  assert.equal(ask(monday, [], {}, [{ date: monday - 10, what: 'ill' }]).code, 'tooSoon'); assert.equal(ask(monday, [], { tapering: true }).code, 'taper'); assert.equal(ask(monday, [], {}, [], 4).code, 'lowHours'); assert.equal(ask(monday, [], { ready: tired }, [], 4).state, 'suggested')
  // Two presses bring the offer early. It can still be ignored, and an easier week clears them.
  const p = [{ date: isoOf(monday - 5) }, { date: isoOf(monday - 2) }], quiet: EasierAnswer[] = [{ week: isoOf(monday - 7), answer: 'accepted' }]
  assert.equal(ask(monday, [{ week: isoOf(monday - 14), answer: 'accepted' }], { presses: p }).code, 'tooTired'); assert.equal(ask(monday, [{ week: isoOf(monday - 14), answer: 'accepted' }], { presses: p.slice(1) }).code, 'tooSoon'); assert.equal(ask(monday, quiet, { presses: p }).code, 'tooSoon'); assert.equal(ask(monday, no, { presses: p }).state, 'ignored'); assert.equal(ask(monday + 7, no, { presses: p.concat({ date: isoOf(monday + 1) }) }).code, 'waiting')
})

const S: UsualWeek = { hours: [1, 1.25, 1, 1.25, 0, 2.5, 2], total: 9, longest: 3, most: 2, hardDays: ['Tue', 'Sat'] }
test('two weeks before a main race, hours fall by 41 to 60 percent and no hard workout comes the day before', () => {
  const race = mondayBefore(T) + 20, t = taper([isoOf(race)], isoOf(race - 16), 18); assert.equal(t.days.length, 14); assert.equal(t.days[0]!.daysToRace, 14); assert.ok(t.days.every(d => d.date < race && d.noHard === (d.date === race - 1)))
  assert.equal(taper([isoOf(race - 27), isoOf(race)], isoOf(race - 16), 16).days.length, 7); assert.equal(taper([isoOf(race)], isoOf(race + 1)).code, 'none'); assert.equal(taper([0, 60, 120, 180].map(k => isoOf(race + k)), TODAY).many, true); assert.equal(taper([0, 60, 120].map(k => isoOf(race + k)), TODAY).many, false)
  for (const total of [1, 1.5, 2]) {
    const W = { ...S, hours: S.hours.map(h => h * total), total: 9 * total, longest: 6 }, start = race - 13, limit = hardDayLimit([], mine, ok, TODAY, false), off = easierWeek([], [], [], isoOf(start), 9), P = planWeek(start, W, [], [], stretchOf, 7), A = adjustPlan(P, [], [], W.total, { ready: ok, limit, easier: off, taper: taper([isoOf(race)], isoOf(start)).days })
    const cut = 1 - sum(A.map(d => d.hours)) / sum(P.map(d => d.hours)); assert.ok(cut >= 0.4 && cut <= 0.6, `${cut}`); assert.equal(A.filter(d => d.kind === 'hard').length, P.filter(d => d.kind === 'hard').length); assert.ok(A.filter(d => d.kind === 'hard').every(d => d.blocks === TAPER.blocks['4 x 8']))
  }
})
test('an accepted easier week keeps one hard day and cuts easy hours; otherwise nothing changes', () => {
  const start = mondayBefore(T), limit = (e: boolean) => hardDayLimit([], mine, none, TODAY, e), P = planWeek(start, weekFor(S, limit(false)), [], []), e = (state: 'accepted' | 'ignored' | 'suggested') => ({ state, code: 'accepted' as const, week: start, normalWeeks: 3, presses: 0, nextAsk: null })
  for (const st of ['ignored', 'suggested'] as const) assert.deepEqual(adjustPlan(P, [], [], S.total, { ready: none, limit: limit(false), easier: e(st), taper: [] }).map(({ changed, usualHours, blocks, ...d }) => { assert.equal(changed, null); return d }), P)
  const A = adjustPlan(P, [], [], S.total, { ready: none, limit: limit(true), easier: e('accepted'), taper: [] }); assert.equal(A.filter(d => d.kind === 'hard').length, 1)
  const cut = 1 - sum(A.map(d => d.hours)) / sum(P.map(d => d.hours)); assert.ok(cut > 0.15 && cut < 0.5, `${cut}`)
})

test('no mix of days, answers, races, and easier weeks breaks a rule of the plan', () => {
  let a = 20261217; const u = () => (a = a * 48271 % 2147483647) / 2147483647, of = <T>(x: readonly T[]) => x[Math.floor(u() * x.length)]!
  for (let i = 0; i < 3000; i++) {
    const start = 20500 + Math.floor(u() * 400), today = isoOf(start), W: UsualWeek = { hours: DAYS.map(() => of([0, 0.5, 1, 1.5, 2, 3])), total: 3 + Math.floor(u() * 12), longest: of([1, 2, 4]), most: 2, hardDays: DAYS.filter(() => u() < 0.4) }
    const marks = Array.from({ length: Math.floor(u() * 6) }, (): Mark => ({ date: start + Math.floor(u() * 10) - 2, what: of(['race', 'off', 'ill', 'limited', 'hardHere', 'easyHere'] as const), name: '4 x 8', hours: 1 })), done = Array.from({ length: 56 }, (_, k): Done => ({ date: start - 56 + k, hours: of([0.5, 1, 2]), hard: u() < 0.35, type: null })).filter(() => u() < 0.6)
    const ready = readiness([], u() < 0.7 ? [{ date: isoOf(start - Math.floor(u() * 3)), fatigue: 1 + Math.floor(u() * 7), soreness: 1 + Math.floor(u() * 7) }] : [], today, { presses: u() < 0.3 ? [{ date: isoOf(start - Math.floor(u() * 4)) }] : [] })
    const easier = easierWeek(done, marks, u() < 0.5 ? [{ week: today, answer: of(['accepted', 'ignored'] as const) }] : [], today, W.total, { ready }), own = { days: of([1, 2, 3, 4]), chosen: u() < 0.5 }, limit = hardDayLimit(done, own, ready, today, easier.state === 'accepted'), V = weekFor(W, limit), t = taper(u() < 0.3 ? [isoOf(start + Math.floor(u() * 20))] : [], today)
    const P = planWeek(start, V, marks, done, stretchOf, 7, easyDays(ready)), A = adjustPlan(P, marks, done, W.total, { ready, limit, easier, taper: t.days })
    // A workout the rider moved to a day that is now kept easy is no longer there, so it is not looked for.
    assert.deepEqual(planFaults(A, start, V, marks.filter(m => !(easyDays(ready).includes(m.date) && (m.what === 'hardHere' || m.what === 'easyHere'))), done), [], `mix ${i}`)
    A.forEach((d, k) => { assert.ok(d.hours <= P[k]!.hours + 1e-9, `mix ${i}`); assert.ok(d.kind !== 'hard' || P[k]!.kind === 'hard') })
    const pinned = (d: number) => marks.some(m => m.date === d && m.what === 'hardHere' && !easyDays(ready).includes(d))
    for (const w of new Set(A.map(d => mondayBefore(d.date)))) { const x = A.filter(d => mondayBefore(d.date) === w), placed = x.filter(d => d.kind === 'hard' && !pinned(d.date)).length, rest = x.filter(d => d.kind === 'race' || d.kind === 'hard' && pinned(d.date)).length + done.filter(d => d.hard && d.date >= w && d.date < start).length; assert.ok(placed <= Math.max(0, (easier.state === 'accepted' && w === easier.week ? 1 : limit.normal) - rest), `mix ${i}`) }
  }
})

test('a workout by feel sets the next target from its average, within limits', () => {
  const was = s(14), feel = (o: Partial<GoalSession> = {}) => s(5, { feel: true, target: undefined, effort: 9, ...o }), g = (o: Partial<GoalSession>, h = [was]) => nextGoal('4 x 8', [...h, feel(o)], none, TODAY, 240)
  assert.deepEqual([g({ watts: 258 }).watts, g({ watts: 258 }).code, g({ watts: 258 }).change], [258, 'feelSet', 'up']); assert.deepEqual([g({ watts: 241 }).watts, g({ watts: 241 }).code, g({ watts: 241 }).change], [241, 'feelSet', 'down'])
  assert.deepEqual([g({ watts: 300 }).watts, g({ watts: 300 }).code], [Math.round(250 * (1 + FEEL.far)), 'feelLimited']); assert.deepEqual([g({ watts: 180 }).watts, g({ watts: 180 }).code], [Math.round(250 * (1 - FEEL.far)), 'feelLimited'])
  assert.deepEqual([g({ watts: 270, done: 3 }).watts, g({ watts: 270, done: 3 }).code], [250, 'feelCut']); assert.deepEqual([g({ watts: 258, fade: 5 }).watts, g({ watts: 258, fade: 5 }).code], [250, 'feelFell']); assert.equal(g({ watts: 244, fade: 5 }).watts, 244)
  // Without a recent target, the starting share of threshold stands in, with more room.
  const start = Math.round(START['4 x 8'] * 240); assert.equal(g({ watts: 262 }, []).watts, 262); assert.equal(g({ watts: 400 }, []).watts, Math.round(start * (1 + FEEL.start))); assert.equal(g({ watts: 262, done: 2 }, []).watts, start)
  // Later in the turn the usual rules go on from the new target.
  assert.deepEqual([nextGoal('4 x 8', [s(20), feel({ date: at(12), watts: 258 }), s(3, { target: 258, watts: 258 })], ok, TODAY, 240).watts], [261])
})
test('by feel comes once in a turn, and waits when the rider was tired', () => {
  const same = [s(3)], t = dayOf(at(3)); assert.equal(feelDue([], T), true); assert.equal(feelDue(same, T), turnOf(t) !== turnOf(T)); const first = T - ((T - dayOf('2024-01-01')) % 21)
  const on = (d: number, o = {}) => [{ ...s(0), date: isoOf(d), ...o }]; assert.equal(feelDue(on(first), first + 5), false); assert.equal(feelDue(on(first, { waits: true }), first + 5), true); assert.equal(feelDue(on(first - 1), first + 5), true); assert.equal(feelDue(on(first), first + 5, [{ date: isoOf(first) }]), true)
})
test('a third day that was earned is offered, not added, and the plan stays at the number the rider is used to', () => {
  const d2 = hardOn(Array(8).fill(two)), l = steadyLimit(hardDayLimit(d2, mine, ok, TODAY, false), 2); assert.deepEqual([l.limit, l.optional], [2, true]); assert.deepEqual([steadyLimit(hardDayLimit(d2, mine, ok, TODAY, false), 1).limit, steadyLimit(hardDayLimit(d2, mine, ok, TODAY, false), 1).optional], [1, false])
  const c = hardDayLimit(d2, { days: 3, chosen: true }, ok, TODAY, false); assert.deepEqual(steadyLimit(c, 1), c); assert.equal(steadyLimit(hardDayLimit(d2, mine, ok, TODAY, true), 2).limit, 1)
})

test('a B race has a shorter and smaller taper, and the larger cut counts when two races are near', () => {
  const race = mondayBefore(T) + 20, b = taper([], isoOf(race - 16), 18, [isoOf(race)])
  assert.equal(b.days.length, 7); assert.ok(b.days.every(d => d.priority === 'B' && d.share === 0.7 && d.race === race)); assert.deepEqual(b.days.filter(d => d.noHard).map(d => d.date), [race - 1])
  const both = taper([isoOf(race)], isoOf(race - 16), 18, [isoOf(race - 5)])
  assert.ok(both.days.every(d => d.date !== race - 5)); assert.ok(both.days.filter(d => d.date >= race - 14).every(d => d.priority === 'A' && d.share === 0.5)); assert.equal(both.days.find(d => d.date === race - 6)!.noHard, true)
  const after = taper([isoOf(race)], isoOf(race + 1), 14, [isoOf(race + 10)]); assert.equal(after.days.length, 7); assert.ok(after.days.every(d => d.race === race + 10))
  assert.deepEqual([TAPER.blocks['4 x 8'], TAPER.B.blocks['4 x 8'], TAPER.blocks.minute, TAPER.B.blocks.minute, TAPER.B.blocks.two], [2, 3, 4, 7, 2])
})
