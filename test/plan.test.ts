// The weekly plan against the R version, on made-up weeks. Every day must be the same.
import './fixed-date.ts'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import { summarize, type RideSummary } from '../src/calc/evaluate.ts'
import { DAYS, dayOf, daysRidden, dowOf, hardDaysThatFit, isoOf, nextTarget, planFaults, planForRider, planWeek, planWithCare, sessionsOf, STARTER, stretchOf, suggestWeek, usualRaces, workoutSteps, type Done, type Interval, type Mark, type PlanDay, type Swap, type Tired, type UsualWeek, type Why } from '../src/calc/plan.ts'
import { loaded, state } from '../src/ui/state.ts'
import { nextWorkout } from '../src/ui/next-workout.ts'
import { answer, askAfter, askMorning, changeAnswer, cleanPlan, comingWeek, extraOffer, noteAsked, pressTired, readKept, rideAnyway, saveKept, undoTired, workoutOn, type Kept } from '../src/ui/plan-choices.ts'
import { reason, swapLine } from '../src/ui/plan-words.ts'
import { workoutFile, zwoXml } from '../src/calc/zwo.ts'

const ref = JSON.parse(readFileSync(new URL('./fixtures/plan.json', import.meta.url), 'utf8'))
/** Reasons are kept as codes, so the page can word them for any rider. This is what R says for each. */
const R_WORDS: Record<Why, string> = {
  race: 'On your calendar', ill: 'Marked sick or injured', off: 'Marked unavailable', dropped: 'Taken off my calendar', moved: 'Moved here on my calendar', back: 'Easy, just back from being sick or injured', limited: 'Marked limited', none: 'No riding time in my usual week', usual: 'My usual day for a hard session',
  nextFit: 'The next day a hard session fits', full: "The week's hours are already full", kept: 'Keeping it easy', between: 'Between two hard days', after: 'The day after a hard day', before: 'The day before a hard day', enough: 'No more hard sessions fit this week' }
const WHAT: Record<string, Mark['what']> = { pin_hard: 'hardHere', pin_easy: 'easyHere' }
const inputs = (x: any) => {
  const start = dayOf(x.start), S: UsualWeek = { hours: x.hours, total: x.total, longest: x.longest, most: x.most, hardDays: x.days }
  return { start, S, marks: x.cal.map(([at, what, name, hours]: any): Mark => ({ date: start + at, what: WHAT[what] ?? what, name, hours })) as Mark[], done: x.done.map(([at, hours, hard, type]: any): Done => ({ date: start + at, hours, hard, type })) as Done[], easyOn: x.easy ? [start] : [] }
}

test(`${ref.weeks.length} weeks get the same plan as in R, and none breaks a rule`, () => {
  assert.ok(ref.weeks.length >= 300); const seen = new Set<string>()
  ref.weeks.forEach((x: any, i: number) => {
    const { start, S, marks, done, easyOn } = inputs(x), P = planWeek(start, S, marks, done, stretchOf, 7, easyOn)
    P.forEach(d => seen.add(d.why))
    assert.deepEqual(P.map(d => [d.date - start, d.kind, d.session, d.hours, R_WORDS[d.why]]), x.plan.map((d: any, k: number) => [k, d[0], d[1], d[2], ref.whys[d[3]]]), `week ${i}, ${x.type}, from ${x.start}`)
    assert.deepEqual(planFaults(P, start, S, marks, done), [], `week ${i}`)
  })
  assert.deepEqual([...seen].sort(), Object.keys(R_WORDS).sort(), 'every reason comes up')
})

test('spoiled plans have the same faults as in R', () => {
  const found = new Set<string>()
  for (const [i, rows, faults] of ref.spoiled) {
    const { start, S, marks, done } = inputs(ref.weeks[i]), P = rows.map(([at, kind, session, hours]: any): PlanDay => ({ date: start + at, kind, session, hours, why: 'usual' }))
    assert.deepEqual(planFaults(P, start, S, marks, done), faults, `week ${i}`); faults.forEach((f: string) => found.add(f))
  }
  assert.ok(found.size >= 8)
})

test('no mix of days breaks a rule', () => {
  let a = 20270201; const u = () => (a = a * 48271 % 2147483647) / 2147483647, of = <T>(x: readonly T[]) => x[Math.floor(u() * x.length)]!
  for (let i = 0; i < 3000; i++) {
    const start = 20800 + Math.floor(u() * 400), S: UsualWeek = { hours: DAYS.map(() => of([0, 0.5, 1, 1.5, 2, 3])), total: 3 + Math.floor(u() * 12), longest: of([1, 2, 4]), most: of([0, 1, 2, 3]), hardDays: DAYS.filter(() => u() < 0.4) }
    const marks = Array.from({ length: Math.floor(u() * 7) }, (): Mark => ({ date: start + Math.floor(u() * 19) - 3, what: of(['race', 'race', 'off', 'ill', 'limited'] as const), hours: of([null, 1, 3]) }))
    const done = Array.from({ length: 9 }, (_, k): Done => ({ date: start - 9 + k, hours: of([0.5, 1, 2, 3]), hard: u() < 0.5, type: of(['race', '30/15', '3 x 15', null]) })).filter(() => u() < 0.5)
    assert.deepEqual(planFaults(planWeek(start, S, marks, done), start, S, marks, done), [], `mix ${i}`)
  }
})

test('the two interval sessions take turns as in R', () => { for (const t of ref.turns) assert.equal(stretchOf(dayOf(t.date)), t.type, t.date) })
test('days and dates agree', () => { assert.equal(isoOf(dayOf('2026-12-16')), '2026-12-16'); assert.equal(DAYS[dowOf(dayOf('2026-12-16'))], 'Wed'); assert.equal(dowOf(dayOf('1969-12-29')), 0) })
test('target watts match R', () => { for (const t of ref.targets) assert.equal(nextTarget(t.type as Interval, t.start, t.done.map(([date, first, fade]: any) => ({ date, first, fade }))), t.target, JSON.stringify(t)) })

test('workouts match R step by step except when the original file exceeded the day', () => {
  let overruns = 0
  for (const x of ref.workouts) {
    if (x.secs.reduce((n: number, s: number) => n + s, 0) > 3600 * x.hours) {
      assert.equal(x.session, '3 x 15'); assert.equal(x.hours, 1); overruns++
      assert.throws(() => workoutSteps(x.session, x.watts, x.hours, x.ftp), RangeError)
      continue
    }
    const got = workoutSteps(x.session, x.watts ?? NaN, x.hours, x.ftp), what = `${x.session} ${x.hours} h`
    assert.deepEqual(got.map(s => s.secs), x.secs, what); assert.deepEqual(got.map(s => s.watts), x.w, what)
    assert.deepEqual(got.flatMap((s, i) => s.hard ? [i] : []), x.hard, what); assert.deepEqual(Object.fromEntries(got.flatMap((s, i) => s.text ? [[String(i), s.text]] : [])), Array.isArray(x.text) ? {} : x.text, what)
  }
  assert.equal(overruns, 3)
})
test('Zwift files match R character by character', () => {
  for (const x of ref.files) { const f = workoutFile(x.date, x.session, x.watts ?? NaN, workoutSteps(x.session, x.watts ?? NaN, x.hours, x.ftp), x.zwift); assert.equal(f.file, x.file); assert.equal(f.xml, x.xml) }
})
test('a Zwift file is refused without a sensible FTP, and text is escaped', () => {
  const s = [{ secs: 60, watts: 100, text: 'a < b & "c"', hard: false }]
  for (const f of [NaN, 0, 3.55, 5000]) assert.throws(() => zwoXml('t', 'd', s, f)); assert.throws(() => zwoXml('t', 'd', [], 250))
  assert.match(zwoXml('R&D', 'd', s, 300), /<name>R&amp;D<\/name>[\s\S]*message="a &lt; b &amp; &quot;c&quot;"/)
})

const ride = (date: string, minutes: number, kind?: string, race = false) => ({ id: date, date, minutes, race, facts: kind ? { workout: { kind, label: kind, blocks: [300, 297, 291].map(w => ({ w })) } } : null }) as unknown as RideSummary
test('rides become days, with races and found workouts as hard days', () => {
  const d = daysRidden([ride('2026-12-15', 60, '8 min'), ride('2026-12-15', 30), ride('2026-12-13', 50, undefined, true), ride('2026-12-12', 40), ride('2026-12-11', 60, '5 min')])
  assert.deepEqual(d.map(x => [isoOf(x.date), x.hours, x.hard, x.type]), [['2026-12-15', 1.5, true, '4 x 8'], ['2026-12-13', 50 / 60, true, 'race'], ['2026-12-12', 40 / 60, false, null], ['2026-12-11', 1, true, null]])
})
test('the last session of a type comes from the past year, and races are left out', () => {
  const r = [ride('2026-12-01', 60, '8 min'), ride('2026-12-02', 60, '15 min'), ride('2025-12-01', 60, '8 min'), ride('2026-12-03', 60, '8 min', true)], s = sessionsOf(r, '4 x 8', '2026-12-16')
  assert.equal(s.length, 1); assert.equal(s[0]!.first, 300); assert.ok(Math.abs(s[0]!.fade - 3) < 1e-9); assert.equal(nextTarget('4 x 8', 250, s), 300)
})
test('the suggested week follows the last eight full weeks', () => {
  const rides = Array.from({ length: 8 }, (_, k) => dayOf('2026-12-07') - 7 * k).flatMap(m => [ride(isoOf(m + 1), 75, '8 min'), ride(isoOf(m + 3), 60), ride(isoOf(m + 5), 120, undefined, true)])
  assert.deepEqual(suggestWeek([...rides, ride('2026-12-15', 400), ride('2026-01-05', 900)], '2026-12-16'), { general: false, weeks: 8, hardDays: 2, week: { hours: [0, 1.25, 0, 1, 0, 2, 0], total: 4.25, longest: 2, most: 2, hardDays: ['Tue', 'Sat'] } })
  assert.deepEqual(suggestWeek([], '2026-12-16'), { general: true, weeks: 0, hardDays: 0, week: { ...STARTER, most: 1, hardDays: ['Sat'] } })
})

test('commutes do not count, and enough time above threshold makes a day hard', () => {
  const at = (date: string, watts: number, o = {}) => summarize({ id: date + watts, date, name: 'r', indoor: true, minutes: 40, ftp: 250, stream: { watts: new Array(2400).fill(0).map((_, i) => i > 600 && i < 600 + watts ? 280 : 150), hr: new Array(2400).fill(140) }, ...o })
  const d = daysRidden([at('2026-12-01', 700), at('2026-12-02', 300), at('2026-12-03', 700, { commute: true })])
  assert.deepEqual(d.map(v => v.hard), [true, false])
})

// ---- what the page adds to the rules ----
const RULES = (S: UsualWeek) => ({ used: S, race: null, extra: null, limit: { limit: S.most, normal: S.most, chosen: true, code: 'chosen' as const, optional: false, used: { yes: false, threes: 0, weeks: 0 } }, easier: { state: 'none' as const, code: 'tooSoon' as const, week: 0, normalWeeks: 0, presses: 0, nextAsk: null } })
const TUE = dayOf('2026-12-15'), WEEK: UsualWeek = { hours: [0, 1.25, 1.5, 1.25, 0, 2, 1.5], total: 6, longest: 2, most: 2, hardDays: ['Thu', 'Sat'] }, ill = (...d: number[]): Mark[] => d.map(date => ({ date, what: 'ill' }))
test('marking tomorrow as sick leaves today as it was, and nothing hard follows', () => {
  for (const start of [TUE, TUE + 1, TUE + 2]) {
    const was = planWithCare(start, WEEK, [], []).plan, { plan, sickFrom } = planWithCare(start, WEEK, ill(start + 1), [])
    assert.deepEqual(plan[0], was[0]); assert.equal(sickFrom, start + 1); assert.ok(plan.slice(1).every(d => d.kind !== 'hard'))
  }
})
test('rides stay easy until the rider has recovered, and for two days after', () => {
  const sick = ill(TUE - 5), waiting = planWithCare(TUE, WEEK, sick, []); assert.equal(waiting.sickFrom, TUE - 5); assert.ok(waiting.plan.every(d => d.kind === 'easy' && d.hours <= 1 || d.kind === 'rest'))
  const back = planWithCare(TUE, WEEK, sick, [], TUE); assert.equal(back.sickFrom, null); assert.deepEqual(back.plan.slice(0, 2).map(d => d.kind), ['easy', 'easy']); assert.equal(back.plan[2]!.kind, 'hard')
  assert.deepEqual(planWithCare(TUE, WEEK, [], [], TUE).plan.slice(0, 2).map(d => d.why), ['back', 'back'], 'also when the only sick day was the day of recovery')
  assert.equal(planWithCare(TUE, WEEK, [...sick, ...ill(TUE + 3)], [], TUE).sickFrom, TUE + 3, 'a new sickness counts again')
})
test('being sick never adds an hour or a hard workout to any day, and breaks no rule', () => {
  let a = 20261219; const u = () => (a = a * 48271 % 2147483647) / 2147483647, of = <T>(x: readonly T[]) => x[Math.floor(u() * x.length)]!
  for (let i = 0; i < 3000; i++) {
    const start = TUE + Math.floor(u() * 60), S: UsualWeek = { hours: DAYS.map(() => of([0, 0.5, 1, 1.5, 2, 3])), total: 2 + Math.floor(u() * 10), longest: of([1, 2, 3]), most: of([1, 2, 3]), hardDays: DAYS.filter(() => u() < 0.4) }, what = `mix ${i}`
    const others = Array.from({ length: Math.floor(u() * 3) }, (): Mark => ({ date: start + Math.floor(u() * 7), what: of(['race', 'off', 'limited'] as const), hours: null })), done = [5, 4, 3, 2, 1].filter(() => u() < 0.5).map((k): Done => ({ date: start - k, hours: of([0.5, 1, 2]), hard: u() < 0.4, type: of(['race', '30/15', null]) }))
    const sick = ill(start - 6 + Math.floor(u() * 13)), well = u() < 0.5 ? start - Math.floor(u() * 2) : null, was = planWithCare(start, S, others, done).plan, { plan, sickFrom } = planWithCare(start, S, [...others, ...sick], done, well)
    assert.deepEqual(was, planWeek(start, S, others, done), what)
    plan.forEach((d, k) => { if (d.kind !== 'race') assert.ok(d.hours <= was[k]!.hours + 1e-9, `${what}: day ${k} got longer`); if (d.kind === 'hard' && was[k]!.kind !== 'hard') assert.ok(!S.hardDays.length || S.hardDays.includes(DAYS[dowOf(d.date)]!), `${what}: a hard workout moved`); if (sickFrom !== null && d.date >= sickFrom) assert.notEqual(d.kind, 'hard', what) })
    assert.deepEqual(planFaults(plan, start, S, [...others, ...sick], done), [], what)
    const around = { today: start, week: S, marks: [...others, ...sick], done, sickFrom, swaps: [], ...RULES(S), chosen: true }
    for (const d of plan) assert.doesNotMatch(reason(d, plan, around), /undefined|NaN|null/, what)
    for (const d of was) assert.doesNotMatch(reason(d, was, { ...around, sickFrom: null, marks: others }), /undefined|NaN|no hard workout is due/, `${what} ${JSON.stringify([S, others, done, was])}`)
  }
})
test('reasons name the day or the limit behind them', () => {
  const say = (S: UsualWeek, marks: Mark[], done: Done[], k: number, start = TUE) => { const { plan, sickFrom } = planWithCare(start, S, marks, done); return reason(plan[k]!, plan, { today: start, week: S, marks, done, sickFrom, swaps: [], ...RULES(S), chosen: true }) }
  const race: Done[] = [{ date: TUE, hours: 1, hard: true, type: 'race' }]
  assert.equal(say(WEEK, [], race, 3, TUE + 1), "Easy: yesterday's race and Thursday's workout make 2 hard days, the most you set for any seven days")
  assert.equal(say(WEEK, [], race, 0, TUE + 1), "Easy between yesterday's race and Thursday's workout")
  assert.equal(say(WEEK, [{ date: TUE + 2, what: 'off' }], [], 5), "Easy after Saturday's workout")
  assert.match(say(WEEK, ill(TUE + 1), [], 0), /lost to being sick do not move/); assert.equal(say(WEEK, [], [], 6), 'There is no riding time on Mondays in your usual week')
})
test('a usual race day is found from the last eight weeks', () => {
  const tue = (n: number) => Array.from({ length: n }, (_, k) => ride(isoOf(TUE - 7 * k), 50, undefined, true))
  assert.deepEqual(usualRaces(tue(5), '2026-12-16', TUE + 1), [{ date: TUE + 7, times: 5, hours: 0.75 }]); assert.deepEqual(usualRaces(tue(2), '2026-12-16', TUE + 1), []); assert.equal(usualRaces(tue(20), '2026-12-16', TUE + 1)[0]!.times, 8)
})
test('hard days that fit with no two in a row', () => {
  const fit = (hours: number[], hardDays: UsualWeek['hardDays'] = []) => hardDaysThatFit({ hours, total: 9, longest: 3, most: 3, hardDays })
  assert.equal(fit([1, 1, 1, 1, 1, 1, 1]), 3); assert.equal(fit([1, 0.5, 0, 0, 0, 0, 1]), 1); assert.equal(fit([1, 1, 1, 1, 1, 1, 1], ['Tue', 'Wed', 'Sat']), 2); assert.equal(fit([0, 0, 0, 0, 0, 0, 0]), 0)
})

// ---- too tired for a workout ----
const press = (date: number): Tired => ({ date, workout: '', to: null, hours: null }), of = (P: PlanDay[], d: number) => P.find(v => v.date === d)!
test('a workout trades places with a later easy day, a usual hard day first', () => {
  const S: UsualWeek = { hours: [0, 1.5, 1.5, 1.5, 1, 2, 1.5], total: 8, longest: 2, most: 2, hardDays: ['Tue', 'Thu'] }, r = planForRider(TUE, S, [], [], { tired: [press(TUE + 2)] })
  assert.equal(of(r.plan, TUE + 2).kind, 'easy'); assert.deepEqual(r.swaps, [{ from: TUE + 2, to: TUE + 4, workout: '3 x 15' }]); assert.equal(swapLine(r.swaps[0]!, S), 'Easy on Thursday. The 3 x 15 min moves to Saturday, the next day that fits.')
  const one = planForRider(TUE, { ...S, most: 1 }, [], [], { tired: [press(TUE)] }); assert.deepEqual(one.swaps.map(s => s.to), [TUE + 2]); assert.match(swapLine(one.swaps[0]!, S), /Thursday, one of your usual hard days/)
  const none = planForRider(TUE, S, [{ date: TUE + 4, what: 'race' }], [], { tired: [press(TUE + 2)] }), was = planForRider(TUE, S, [{ date: TUE + 4, what: 'race' }], []); if (of(was.plan, TUE + 2).kind === 'hard') { assert.equal(none.swaps[0]!.to, null); assert.match(swapLine(none.swaps[0]!, S), /left out/) }
  const race = planForRider(TUE, { ...S, most: 3 }, [{ date: TUE + 4, what: 'race' }], [], { tired: [press(TUE)] }); assert.notEqual(race.swaps[0]?.to, TUE + 3, 'never the day before a race')
})
test('one, two, or three presses break no rule, move no hours, and can be undone', () => {
  let a = 20261220; const u = () => (a = a * 48271 % 2147483647) / 2147483647, pick = <T>(x: readonly T[]) => x[Math.floor(u() * x.length)]!, count = [0, 0, 0, 0]; let moved = 0, kept = 0
  for (let i = 0; i < 4000; i++) {
    const start = TUE + Math.floor(u() * 60), S: UsualWeek = { hours: DAYS.map(() => pick([0, 0.5, 1, 1.5, 2, 3])), total: 3 + Math.floor(u() * 10), longest: pick([1, 2, 3]), most: pick([1, 2, 3, 4]), hardDays: DAYS.filter(() => u() < 0.4) }, what = `mix ${i}`
    const marks = Array.from({ length: Math.floor(u() * 3) }, (): Mark => ({ date: start - 2 + Math.floor(u() * 9), what: pick(['race', 'off', 'limited', 'ill'] as const), hours: null })), done = [5, 4, 3, 2, 1].filter(() => u() < 0.5).map((k): Done => ({ date: start - k, hours: pick([0.5, 1, 2]), hard: u() < 0.4, type: pick(['race', '30/15', null]) })), well = u() < 0.3 ? start - 1 : null
    const base = planWithCare(start, S, marks, done, well), tired: Tired[] = []; let was = planForRider(start, S, marks, done, { well }); assert.deepEqual(was, { ...base, swaps: [] }, what)
    for (let k = 1; k <= 3; k++) {
      const hard: PlanDay[] = was.plan.filter(d => d.kind === 'hard'); if (!hard.length) break
      const T: PlanDay = k > 1 && u() < 0.5 ? hard.find(d => d.date === was.swaps.at(-1)!.to) ?? pick(hard) : pick(hard), now = planForRider(start, S, marks, done, { well, tired: [...tired, press(T.date)] }), s = now.swaps.at(-1)!; count[k]!++
      assert.equal(s.from, T.date, what); assert.equal(s.workout, T.session); assert.deepEqual(planFaults(now.plan, start, S, marks, done), [], what); assert.ok(now.plan.reduce((x, d) => x + d.hours, 0) <= was.plan.reduce((x, d) => x + d.hours, 0) + 1e-9, `${what}: hours of the week`)
      now.plan.forEach((d, j) => { const b = was.plan[j]!; if (d.date === T.date) { assert.notEqual(d.kind, 'hard'); assert.ok(d.hours <= b.hours) } else if (d.date === s.to) { moved++; assert.ok(d.date > T.date + 1 && b.kind === 'easy' && d.kind === 'hard' && d.session === T.session && d.hours >= 1 && d.hours <= Math.max(b.hours, T.hours)) } else assert.deepEqual(d, b, what) })
      for (const d of now.plan) assert.doesNotMatch(reason(d, now.plan, { today: start, week: S, marks, done, sickFrom: now.sickFrom, swaps: now.swaps, ...RULES(S), chosen: true }), /undefined|NaN|null/)
      assert.deepEqual(planForRider(start, S, marks, done, { well, tired }), was, `${what}: undone`); tired.push(press(T.date)); was = now
    }
    // The day after: the rider rode easy on the day put off, and the workout is still where it was moved to.
    const one = base.plan[0]!.kind === 'hard' && !marks.length && well === null ? planForRider(start, S, [], done, { tired: [press(start)] }) : null, s = one?.swaps[0]; if (!one) continue; was = one
    const next = planForRider(start + 1, S, [], [...done, { date: start, hours: of(was.plan, start).hours, hard: false, type: null }], { tired: [{ date: start, workout: s!.workout, to: s!.to, hours: s!.to === null ? null : of(was.plan, s!.to).hours }] })
    if (s!.to !== null) { kept++; assert.deepEqual([of(next.plan, s!.to).kind, of(next.plan, s!.to).session], ['hard', s!.workout], `${what}: the day after ${JSON.stringify([start, S, done, was, next])}`) }
    assert.deepEqual(planFaults(next.plan, start + 1, S, [], [...done, { date: start, hours: of(was.plan, start).hours, hard: false, type: null }]), [], what)
  }
  assert.ok(count.slice(1).every(c => c > 100) && moved > 300 && kept > 20, JSON.stringify([count, moved, kept]))
})
test('an added hard day is kept only where the rules allow it', () => {
  const S = { ...WEEK, most: 3, hardDays: ['Wed', 'Sat'] as UsualWeek['hardDays'], hours: [1.5, 1.5, 1.5, 1.5, 1.5, 2, 1.5], total: 11 }, add = (date: number, marks: Mark[] = [], well: number | null = null) => of(planForRider(TUE, S, marks, [], { well, extra: { date, workout: '3 x 15' } }).plan, date)
  const free = planForRider(TUE, S, [], []).plan.find(d => d.kind === 'easy' && planForRider(TUE, S, [], [], { extra: { date: d.date, workout: '3 x 15' } }).plan.some(x => x.date === d.date && x.kind === 'hard'))
  assert.ok(free); assert.equal(add(free!.date).session, '3 x 15'); assert.notEqual(add(free!.date, [{ date: free!.date + 1, what: 'race' }]).kind, 'hard'); assert.notEqual(add(TUE + 1, [], TUE).kind, 'hard'); assert.notEqual(add(TUE + 4, ill(TUE)).kind, 'hard')
})

// ---- the saved choices, with a stand-in for the browser's storage ----
const box = new Map<string, string>(); Object.defineProperty(globalThis, 'localStorage', { configurable: true, value: { getItem: (k: string) => box.get(k) ?? null, setItem: (k: string, v: string) => { box.set(k, v) } } })
test('the next workout on the Now page is the one on the Plan page, also after changes', () => {
  box.clear(); const same = () => { const P = comingWeek(readKept()).plan, d = P.find(v => v.kind === 'hard' || v.kind === 'race')!, n = nextWorkout()!, w = workoutOn(d); assert.deepEqual([n.day, n.title, n.watts, n.hours, n.steps], [d, w.title, w.watts, w.hours, w.steps]); return n.date }
  const first = same(), k = readKept(); assert.equal(first, '2026-12-16')
  k.marks[first] = { what: 'off', hours: null, main: false }; saveKept(k); const second = same(); assert.ok(second > first)
  k.most = 3; k.week = { ...comingWeek(k).week, hours: [1, 1, 1, 1, 1, 1, 1], total: 7, hardDays: [] }; saveKept(k); assert.equal(same(), '2026-12-17'); assert.equal(comingWeek(readKept()).plan.filter(d => d.kind === 'hard').length, 3)
  k.marks['2026-12-17'] = { what: 'ill', hours: null, main: false }; saveKept(k); assert.equal(nextWorkout()!.day.kind, 'easy')
})
test('a chosen number of hard days is kept apart from the suggested one', () => {
  box.clear(); const of = () => JSON.parse([...box.values()][0]!), k = readKept(), suggested = comingWeek(k).suggested.week.most; assert.equal(k.most, null)
  saveKept(k); assert.deepEqual(of().hard, { perWeek: suggested, from: 'suggested' }); assert.equal(readKept().most, null)
  saveKept({ ...k, most: suggested }); assert.deepEqual(of().hard, { perWeek: suggested, from: 'chosen' }); assert.equal(readKept().most, suggested, 'choosing the suggested number is a choice too')
  saveKept({ ...k, most: 3, week: null }); assert.equal(comingWeek(readKept()).week.most, 3)
  box.set([...box.keys()][0]!, JSON.stringify({ week: { hours: [0, 1, 0, 1, 0, 1, 0], total: 3, longest: 1, most: 3, hardDays: ['Tue'] } })); assert.equal(readKept().most, 3, 'a number saved before this change is still theirs')
})

// ---- answers, easier weeks, and workouts by feel ----
const FULL: UsualWeek = { hours: [1, 1.5, 1.5, 1.5, 1, 2, 1.5], total: 10, longest: 2, most: 2, hardDays: ['Wed', 'Sat'] }, ISO = '2026-12-16', NOW = dayOf(ISO)
const begin = (o: Partial<Kept> = {}) => { box.clear(); const k = { ...readKept(), week: FULL, most: 2, ...o }; saveKept(k); return readKept() }, again = (k: Kept) => { saveKept(k); return readKept() }, planOf = (k: Kept) => comingWeek(k).plan
test('"Too tired" is saved with its workout, shown the same on the Now page, and undone with one press', () => {
  const k = begin(), before = planOf(k), first = before.find(d => d.kind === 'hard')!, iso = isoOf(first.date), t = again(pressTired(k, iso)), c = comingWeek(t), s = c.swaps[0] as Swap
  assert.equal(first.date, NOW); assert.ok(s.to! >= NOW + 2); assert.deepEqual(t.tired[0], { date: iso, workout: first.session, pressed: ISO, to: isoOf(s.to!), hours: c.plan.find(d => d.date === s.to)!.usualHours, by: 'rider' })
  assert.deepEqual(nextWorkout()!.day, c.plan.find(d => d.kind === 'hard')); assert.equal(c.week.most, 2); assert.equal(c.ready.code, 'tooTired'); assert.ok(c.plan.filter(d => d.date <= NOW + 2 && d.kind === 'easy').every(d => d.hours <= Math.max(0.5, 0.875 * d.usualHours)))
  undoTired(t, iso); assert.equal(again(t).tired.length, 0); assert.deepEqual(planOf(readKept()), before)
  box.set([...box.keys()][0]!, JSON.stringify({ easy: ISO })); assert.equal(readKept().tired[0]!.date, ISO, 'an earlier "Keep today easy" counts as too tired')
})
test('the morning questions can be answered, changed, skipped, or overruled', () => {
  const k = begin(), before = planOf(k); assert.ok(askMorning(k, comingWeek(k))); assert.ok(!askMorning({ ...k, skipped: ISO }, comingWeek(k))); assert.deepEqual(planOf(again({ ...k, skipped: ISO })), before)
  const good = again(answer(k, 3, 4)); assert.deepEqual(planOf(good), before); assert.equal(comingWeek(good).ready.code, 'allNormal'); assert.ok(!askMorning(good, comingWeek(good)))
  const bad = again(answer(k, 6, undefined)), c = comingWeek(bad); assert.equal(c.plan[0]!.kind, 'easy'); assert.ok(c.swaps[0]!.to! >= NOW + 2); assert.equal(bad.tired[0]!.by, 'answer')
  assert.equal(comingWeek(bad).easier.presses, 0, 'an answer is not a press')
  const any = readKept(); rideAnyway(any); const r = comingWeek(again(any)); assert.equal(r.plan[0]!.kind, 'hard'); assert.ok(r.ready.anyway); assert.equal(readKept().tired.length, 0)
  const back = readKept(); changeAnswer(back); assert.deepEqual(planOf(again(back)), before)
})
test('a rider who answers nothing keeps the same plan as long as nothing else changes', () => {
  box.clear(); const a = planOf(readKept()); saveKept(readKept()); saveKept(readKept()); assert.deepEqual(planOf(readKept()), a); assert.ok(a.filter(d => d.kind === 'hard').length >= 1); assert.equal(comingWeek(readKept()).ready.state, 'unknown')
})
test('an easier week changes the plan only when it is accepted, and can be undone', () => {
  const k = begin(), before = planOf(k), week = isoOf(NOW - 2), c = comingWeek({ ...k, easier: [{ week, answer: 'accepted' }] }), inWeek = (P: PlanDay[]) => P.filter(d => d.date < NOW + 5)
  assert.ok(inWeek(c.plan).filter(d => d.kind === 'hard').length <= 1); assert.ok(inWeek(c.plan).reduce((a, d) => a + d.hours, 0) < inWeek(before).reduce((a, d) => a + d.hours, 0)); assert.deepEqual(c.plan.filter(d => d.date >= NOW + 5).map(d => d.kind), before.filter(d => d.date >= NOW + 5).map(d => d.kind))
  const no = again({ ...k, easier: [{ week, answer: 'ignored' }] }); assert.deepEqual(planOf(no), before); assert.equal(comingWeek(no).easier.state, 'ignored'); assert.equal(comingWeek(again({ ...k, easier: [] })).easier.state === 'accepted', false)
})
test('a number of 4 saved before becomes 3, and an extra day is only an offer', () => {
  const four = begin({ most: 4 }); assert.equal(four.most, 4); assert.equal(comingWeek(four).week.most, 3)
  const mine = begin(); assert.equal(extraOffer(mine, comingWeek(mine)), null, 'no offer beside a number the rider chose')
  const x = begin({ most: null, week: { ...FULL, hardDays: ['Wed', 'Sat'] } }), c = comingWeek(x); if (c.suggested.week.most < 2) assert.equal(extraOffer(x, c), null)
})
test('a third day is offered to a rider used to two, and adding it changes nothing else', () => {
  box.clear(); const { rides } = loaded(), old = rides.map(r => r.race), today = state.source.today
  try {
    rides.forEach(r => { const k = dowOf(dayOf(r.date)); if (dayOf(r.date) > NOW - 80) r.race = k === 1 || k === 5 }); Object.assign(state.source, { today: '2026-12-14' })
    const k = { ...readKept(), week: { hours: [1, 1.5, 1.5, 1.5, 1.5, 2, 1.5], total: 11, longest: 2, most: 2, hardDays: ['Tue', 'Sat'] } as UsualWeek }, c = comingWeek(k), extra = extraOffer(k, c)!; assert.ok(c.limit.optional && extra); assert.equal(c.plan.filter(d => d.kind === 'hard').length, 2)
    const then = comingWeek({ ...k, extra }); assert.equal(then.plan.filter(d => d.kind === 'hard').length, 3); then.plan.forEach((d, i) => { if (d.date === dayOf(extra.date)) assert.equal(d.session, extra.workout); else { assert.equal(d.session, c.plan[i]!.session); assert.ok(d.hours <= c.plan[i]!.hours) } }); assert.equal(extraOffer({ ...k, extra }, then), null)
  } finally { rides.forEach((r, i) => { r.race = old[i]! }); Object.assign(state.source, { today }) }
})
test('a main race shortens the days before it', () => {
  const k = begin(), was = planOf(k), race = isoOf(NOW + 10), c = comingWeek(again({ ...k, marks: { [race]: { what: 'race', hours: null, main: true } } })); assert.equal(c.taper.code, 'taper'); assert.ok(c.plan.every((d, i) => d.hours <= was[i]!.hours)); const hard = c.plan.find(d => d.kind === 'hard')!
  assert.equal(workoutOn(hard, c).blocks, 2); assert.ok(!c.feel.includes(hard.date)); assert.equal(workoutOn(hard, c).title, hard.session === '30/15' ? '30/15s, 2 sets' : workoutOn(hard, c).title)
  const plain = again({ ...readKept(), marks: { [race]: { what: 'race', hours: null, main: false } } }); assert.deepEqual(planOf(plain), was)
})
test('the first workout of a type in a turn is by feel, unless the rider chose a set target or is tired', () => {
  const k = begin(), c = comingWeek(k), day = c.plan.find(d => d.kind === 'hard')!, w = workoutOn(day, c); assert.ok(c.feel.includes(day.date)); assert.ok(w.feel && Number.isNaN(w.watts) && w.guide > 0 && w.title.endsWith('by feel')); assert.ok(nextWorkout()!.title.endsWith('by feel'))
  const xml = workoutFile(ISO, day.session, NaN, w.steps, 250, w.title).xml; assert.match(xml, /<name>12-16 .* by feel<\/name>/); assert.equal(xml.match(/<FreeRide /g)!.length, w.blocks); assert.ok(xml.match(/<SteadyState /g)!.length >= w.blocks + 2)
  assert.ok(noteAsked(k, c)); assert.ok(!noteAsked(k, c)); assert.deepEqual(k.asked[ISO], { workout: day.session, watts: null, blocks: w.blocks, waits: false })
  const once = comingWeek(again({ ...k, set: [ISO] })); assert.ok(!once.feel.includes(NOW) && once.set.includes(NOW)); assert.ok(workoutOn(once.plan[0]!, once).watts > 0)
  const never = comingWeek(again({ ...k, set: [], byFeel: false })); assert.deepEqual(never.feel, []); assert.equal(readKept().byFeel, false)
  // Tired but riding anyway: a set target today, and the next one of the turn is by feel.
  const any = { ...k, byFeel: true, set: [], asked: {} }; const t = answer(any, 7, 7); rideAnyway(t); const r = comingWeek(t); assert.ok(!r.feel.includes(NOW) && r.set.includes(NOW)); noteAsked(t, r); assert.equal(t.asked[ISO]!.waits, true)
})
test('30/15s by feel are one free stretch for each set, with messages at every change', () => {
  const s = workoutSteps('30/15', 300, 1.5, 250, { feel: true }), xml = workoutFile(ISO, '30/15', NaN, s, 250, '30/15s by feel').xml; assert.equal(xml.match(/<FreeRide Duration="585"/g)!.length, 3); assert.equal(xml.match(/<textevent /g)!.length, 3 * 26 + 5 - 1)
  assert.equal(xml.match(/Duration="(\d+)"/g)!.reduce((a, d) => a + +d.match(/\d+/)![0], 0), 5400); assert.doesNotMatch(xml, /NaN/)
})
test('the workout after a ride is asked about once', () => {
  const k = begin(), c = comingWeek(k), x = askAfter(k, c); if (x) { assert.ok(askAfter({ ...k, said: { [x.ride.id]: { date: x.ride.date, skip: true } } }, c) === null) }
  const s = loaded().rides.filter(r => r.facts?.workout && !r.race)[0]!, old = state.source.today; Object.assign(state.source, { today: isoOf(dayOf(s.date) + 1) })
  try { const k2 = begin(), y = askAfter(k2, comingWeek(k2)); if (y) { assert.equal(y.ride.id, s.id); assert.equal(askAfter(again({ ...k2, said: { [s.id]: { date: s.date, effort: 7 } } }), comingWeek(readKept())), null); assert.equal(comingWeek(readKept()).history[y.type].at(-1)!.effort, 7) } else assert.fail('no question after a workout') } finally { Object.assign(state.source, { today: old }) }
})
test('marks and answers are kept for 28 days, and spoiled parts are left out', () => {
  const k = begin({ answers: [{ date: isoOf(NOW - 28), fatigue: 3 }, { date: isoOf(NOW - 29), fatigue: 3 }], skipped: ISO, said: { a: { date: isoOf(NOW - 30), effort: 5 }, b: { date: isoOf(NOW - 3), effort: 5 } }, marks: { [isoOf(NOW - 29)]: { what: 'off', hours: null, main: false }, [isoOf(NOW - 20)]: { what: 'off', hours: null, main: false } } })
  assert.equal(k.answers.length, 1); assert.deepEqual(Object.keys(k.said), ['b']); assert.deepEqual(Object.keys(k.marks), [isoOf(NOW - 20)])
  const v = JSON.parse([...box.values()][0]!); assert.deepEqual(cleanPlan(v), v); assert.equal(Object.keys((cleanPlan({ answers: [{ date: 'x' }, { date: ISO, fatigue: 99 }], said: { a: 5 }, asked: { [ISO]: { workout: 'x' } }, easier: [{}], tired: 7, set: ['x'] }) as any).said).length, 0)
})
