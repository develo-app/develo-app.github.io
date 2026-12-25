import { test } from 'node:test'
import assert from 'node:assert/strict'
import { nextGoal, readiness, type AdaptedDay, type GoalSession } from '../src/calc/adapt.ts'
import { dayOf, isoOf, perWorkout, type Done, type Interval } from '../src/calc/plan.ts'
import { responseText, workoutResponse } from '../src/calc/response.ts'
import { selectWorkouts, trainingDefaults, workoutRecord, type Training } from '../src/calc/training.ts'

const today = '2026-12-16', day = dayOf(today)
const attempt = (age: number, more: Partial<GoalSession> = {}): GoalSession => ({
  date: isoOf(day - age), planned: 3, done: 3, indoor: true, watts: 227, fade: 0.5, ...more
})
const hard = (age: number): Done => ({ date: day - age, hard: true, type: 'race', hours: 1 })
const rows = [attempt(42, { fade: 6 }), attempt(27, { effort: 9 }), attempt(20), attempt(10)]
const previous = [44, 29, 24, 14].map(hard)
function context(sessions: GoalSession[], done = previous, id: Interval = 'twelve', exclude: string[] = []) {
  const records = perWorkout(type => workoutRecord(type, id === type ? sessions : [], day, new Set(exclude)))
  return { done, records }
}

test('power compares the last two full rides to the previous two at the same setting and format', () => {
  const sessions = [attempt(21, { watts: 215 }), attempt(48, { watts: 210 }), attempt(12, { watts: 220 }),
    attempt(8, { watts: 231 }), attempt(2, { watts: 229 })]
  const c = context(sessions)
  assert.deepEqual(workoutResponse('twelve', c).progression, { from: 218, to: 230, change: 12 })
  assert.equal(c.records.twelve.rides.length, 3, 'ranking still uses the three most recent attempts')
  assert.equal(workoutResponse('twelve', c).completed, 5)
  assert.match(responseText('twelve', c), /230 W.*218 W/)
  assert.equal(responseText('twelve', context([attempt(1)])), '')
  assert.equal(workoutResponse('twelve', context([...sessions, attempt(1, { indoor: false })])).progression, null)
  assert.equal(workoutResponse('twelve', context([...sessions, attempt(1, { feel: true })])).progression, null)
})

test('a spacing pattern needs repeated observations on both sides and a known earlier hard ride', () => {
  const response = workoutResponse('twelve', context(rows))
  assert.deepEqual(response.spacing, { close: 2, hard: 2, wider: 2, steady: 2 })
  assert.equal(response.hard, 2)
  assert.equal(response.steady, 2)
  for (const done of [[], previous.slice(1), previous.map(d => ({ ...d, hard: false })), [hard(43), ...previous]]) {
    assert.equal(workoutResponse('twelve', context(rows, done)).spacing, null)
  }
  for (const change of [{ why: 'other' as const }, { indoor: false }, { waits: true }, { planned: 2, done: 2 },
    { effort: undefined, done: 2 }, { fade: -8, effort: undefined }, { watts: NaN }]) {
    const data = rows.map((s, i) => i === 1 ? { ...s, ...change } : s)
    assert.equal(workoutResponse('twelve', context(data)).spacing, null)
  }
  assert.equal(workoutResponse('twelve', context(rows, previous, 'twelve', [rows[0]!.date])).spacing, null)
})

test('a maximal effort or declining sprint power does not penalize SIT or set watt targets', () => {
  const c = context(rows.map(s => ({ ...s, effort: 10, fade: 22 })), previous, 'twenty')
  assert.deepEqual(workoutResponse('twenty', c), { attempts: 4, completed: 4, steady: 4, hard: 0, progression: null, spacing: null })
  assert.doesNotMatch(responseText('twenty', c), /power|hard/)
})

function recommend(config: Partial<Training> = {}, opts: { recent?: number; shorter?: boolean; pick?: boolean; taper?: boolean; moved?: boolean } = {}) {
  const done = [...previous, hard(opts.recent ?? 2)]
  const history = perWorkout(id => id === 'twelve' ? rows : id === 'two' && opts.shorter ? [attempt(14, { planned: 2, done: 2 })] : [])
  const records = perWorkout(id => workoutRecord(id, history[id], day, new Set()))
  const d: AdaptedDay = { date: day, kind: 'hard', session: 'twelve', why: opts.moved ? 'moved' : 'usual',
    hours: 1.5, usualHours: 1.5, blocks: opts.taper ? 2 : null, changed: opts.taper ? 'taper' : null }
  const t: Training = { ...trainingDefaults(), focus: 'sustain', steady: 'same', ...config }
  const r = selectWorkouts([d], t, opts.pick ? { [today]: 'twelve' } : {}, history, done, [], 8, records)
  return { d, result: r[day]! }
}
test('one intervening day can favor a familiar shorter workout or easy riding, without adding effort', () => {
  const easy = recommend(), shorter = recommend({}, { shorter: true })
  assert.equal(easy.d.kind, 'easy')
  assert.equal(easy.result.reason, 'recover')
  assert.match(easy.result.advice!, /2 of 2/)
  assert.equal(shorter.d.session, 'two')
  assert.equal(shorter.result.reason, 'lighter')
  assert.ok(shorter.result.advice)
  assert.equal(recommend({ avoid: ['two'] }, { shorter: true }).d.kind, 'easy')
  assert.equal(recommend({}, { recent: 3 }).d.session, 'long')
  assert.equal(recommend({}, { recent: 12 }).d.session, 'long')
})

test('a progression gives way to the same warning', () => {
  const close = recommend({ steady: 'threshold' }); assert.equal(close.d.session, 'three'); assert.equal(close.result.reason, 'lighter'); assert.match(close.result.advice!, /less hard riding than 3 x 12 min/); assert.equal(close.result.progress, undefined)
  assert.equal(recommend({ steady: 'threshold', avoid: ['two', 'three'] }).d.kind, 'easy')
  const later = recommend({ steady: 'threshold' }, { recent: 3 }); assert.equal(later.d.kind, 'hard'); assert.equal(later.result.reason, 'step'); assert.ok(later.result.progress)
})

test('spacing changes no favorite, manual, moved or taper ride and honors history controls', () => {
  for (const { d, result } of [recommend({ favorite: 'twelve' }), recommend({ useHistory: false }), recommend({}, { pick: true }),
    recommend({}, { moved: true }), recommend({}, { taper: true })]) {
    assert.equal(d.kind, 'hard')
    assert.equal(d.session, 'twelve')
    assert.equal(result.advice, undefined)
  }
  assert.equal(recommend({ experience: 'new' }).d.kind, 'easy')
})

test('after a difficult effort, confirm the same format once before increasing a target', () => {
  const normal = readiness([], [{ date: today, fatigue: 4, soreness: 4 }], today)
  const goal = (...history: GoalSession[]) => nextGoal('twelve', history, normal, today, 240)
  const last = attempt(7, { effort: 6 })
  const earlier = attempt(18, { effort: 9 })
  assert.equal(goal(earlier, last).code, 'repeat')
  assert.equal(goal(earlier, attempt(14), last).change, 'up')
  assert.equal(goal({ ...earlier, indoor: false }, last).change, 'up')
  assert.equal(goal({ ...earlier, why: 'other' }, last).change, 'up')
  assert.equal(goal({ ...last, planned: 2, done: 2 }).change, 'same')
  assert.equal(goal({ ...last, waits: true }).change, 'same')
  assert.equal(goal({ ...last, effort: 9 }).change, 'down')
})

test('repeated dates and old recordings cannot establish a pattern', () => {
  const duplicate = context([...rows, rows[0]!, attempt(85), attempt(-1)])
  assert.equal(workoutResponse('twelve', duplicate).attempts, 3)
  assert.equal(workoutResponse('twelve', duplicate).spacing, null)
  assert.match(responseText('30/15', context([attempt(9), attempt(11)], [], '30/15')), /first and last sets/)
})

test('a shortcut, interruption or a fatigue override cannot raise power through the raw average', () => {
  const normal = readiness([], [{ date: today, fatigue: 4, soreness: 4 }], today)
  for (const last of [attempt(6, { planned: 2, done: 2, watts: 300 }), attempt(6, { waits: true, watts: 300 }),
    attempt(6, { why: 'other', watts: 300, effort: 10, fade: 12 })]) {
    const goal = nextGoal('twelve', [attempt(15), last], normal, today, 240)
    assert.equal(goal.watts, 227)
    assert.equal(goal.change, 'same')
  }
  for (const change of [{ fade: -8 }, { target: 250 }, { fade: NaN }]) {
    const goal = nextGoal('twelve', [attempt(6, { ...change, effort: 5 })], normal, today, 240)
    assert.equal(goal.change, 'same')
  }
})
