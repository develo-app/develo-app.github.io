// Tries the rules of src/calc/adapt.ts on made-up riders for 26 weeks, next to simpler rules.
//   node check/simulate_adapt.ts [riders per row]
// It shows whether the rules behave sensibly. It can't show that fitness improves, because fitness here is an input.
// The pass marks were written before the first run. The results are in docs/adaptive-intervals.md.
import { easierWeek, easyDays, adjustPlan, hardDayLimit, feelDue, nextGoal, readiness, usedToThree, weekFor, BLOCKS, GOAL, type Answer, type EasierAnswer, type GoalSession, type Hrv, type Press, type Readiness } from '../src/calc/adapt.ts'
import type { RideSummary } from '../src/calc/evaluate.ts'
import { dayOf, dowOf, isoOf, nextTarget, planFaults, planWeek, START, stretchOf, type Done, type Mark, type UsualWeek } from '../src/calc/plan.ts'
import { mean, roundEven } from '../src/calc/stats.ts'

// This simulation evaluates the original rotation only.
type Interval = '30/15' | '4 x 8' | '3 x 15'

const SEED = 20261216, RIDERS = Number(process.argv[2] ?? 300), WEEKS = 26, WARM = 10, FROM = dayOf('2026-01-05')
export const MARKS = {
  falseEasy: 0.25,      // a rested, honest rider loses at most one workout in four weeks
  falseHold: 0.20,      // and is told to hold at no more than one check in five
  caught: 0.80,         // a tired, honest rider is told to hold or ride easy within 7 days in at least 80 percent of cases
  caughtEasy: 0.60,     // and to ride easy within 14 days in at least 60 percent
  gap: 0.02,            // the average target is within 2 percent of true ability, after the fourth workout of a type and over the last 13 weeks
  over: 0.10,           // at most 10 percent of workouts ask for over 3 percent more than the rider's true ability
  unfinished: 0.12,     // at most 12 percent of workouts are cut short (8.3 percent in the better group of one trial)
  swing: 0.34,          // the number of hard days planned on Monday differs from the Monday before in at most one week in three
  // Written before the runs with the "Too tired" button, which was added later.
  buttonRides: 0.25,    // in two tired weeks, a rider who uses the button does at least a quarter fewer hard workouts than one who never does
  buttonRested: 0.25,   // a rested rider who uses it loses at most one workout in four weeks
  buttonEarly: 1,       // and gets at most one early suggestion of an easier week in 26 weeks
  gain: 0.10,           // the full check has to catch 10 points more tired riders than the question "ready?" with no more false alarms, or the question is enough
}

function random(seed: number) {
  let a = seed | 0
  const u = () => { a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296 }
  return { u, n: () => Math.sqrt(-2 * Math.log(1 - u())) * Math.cos(2 * Math.PI * u()) }
}
type Target = 'adapt' | 'mixed' | 'today' | 'reset' | 'byFeel' | 'fixed'
type Check = 'full' | 'feel' | 'heart' | 'withHrv' | 'ready' | 'none'
interface Plan { target: Target; check: Check; /** Also changes the number of hard days and suggests easier weeks. */ days: boolean; /** An extra day is only offered, and not taken. */ two?: boolean }
export const PLANS: Record<string, Plan> = {
  'Rule in use today': { target: 'today', check: 'none', days: false }, 'New rules': { target: 'adapt', check: 'full', days: true }, 'New rules, feel only': { target: 'adapt', check: 'feel', days: true },
  'New targets, no check': { target: 'adapt', check: 'none', days: false }, 'New rules, two hard days': { target: 'adapt', check: 'full', days: true, two: true }, 'New rules, by feel every turn': { target: 'mixed', check: 'full', days: true }, 'Plan page (by feel every turn, feel only, two hard days)': { target: 'mixed', check: 'feel', days: true, two: true }, 'Reset from last two + "Ready?"': { target: 'reset', check: 'ready', days: false }, 'Reset by feel + "Ready?"': { target: 'byFeel', check: 'ready', days: false }, 'Fixed plan': { target: 'fixed', check: 'none', days: false },
}
interface World { change: number; tired: number; answers: 'honest' | 'same' | 'random' | 'none'; trainer: boolean; rideNoise: number; weekNoise: number; normalFeel: number | null; own: number | null; habit: number; race: boolean; startByFeel: boolean; daily: number; tiredFeel: number; steep: number; /** Presses "Too tired" on mornings that feel bad enough. */ button: boolean }
const BASE: World = { change: 0, tired: 0, answers: 'honest', trainer: false, rideNoise: 1.5, weekNoise: 2, normalFeel: null, own: null, habit: 2, race: false, startByFeel: false, daily: 0.02, tiredFeel: 2, steep: 1, button: false }

interface Tally { weeks: number; checks: number; easy: number; hold: number; normal: number; done: number; cut: number; over: number; sum: number; n: number; early: number[]; late: number[]; seven: number[]; easy14: number[]; first: number[]; mondays: number; moved: number; hard: number; up: number; down: number; suggested: number; faults: number; pressed: number; early2: number; tiredRides: number; tiredCut: number }
const zero = (): Tally => ({ weeks: 0, checks: 0, easy: 0, hold: 0, normal: 0, done: 0, cut: 0, over: 0, sum: 0, n: 0, early: [], late: [], seven: [], easy14: [], first: [], mondays: 0, moved: 0, hard: 0, up: 0, down: 0, suggested: 0, faults: 0, pressed: 0, early2: 0, tiredRides: 0, tiredCut: 0 })

function rider(k: number, plan: Plan, o: World, T: Tally) {
  // Separate streams, so that every plan meets the same rider, the same days, and the same noise.
  const who = random(SEED + 7919 * k), day = random(SEED + 104729 * k + 1), ftp0 = 170 + 150 * who.u(), feelNormal = o.normalFeel ?? 3 + who.u(), rater = 7 + 0.7 * who.n()
  const fit = { '30/15': 1.02 + 0.04 * who.n(), '4 x 8': 1.02 + 0.04 * who.n(), '3 x 15': 1.02 + 0.04 * who.n() } as Record<Interval, number>, from = FROM + 7 * WARM, until = from + 7 * WEEKS
  const sick = from + 35 + Math.floor(who.u() * 84), isTired = (d: number) => d >= sick && d < sick + 14
  const usual: UsualWeek = { hours: [1, 1.25, 1, 1.25, 0, 2, 1.5], total: 8, longest: 2, most: o.habit, hardDays: o.habit === 3 ? ['Tue', 'Thu', 'Sat'] : ['Tue', 'Sat'] }
  if (o.race) { usual.hardDays = ['Mon', 'Wed', 'Fri', 'Sun']; usual.hours = [1.25, 1.25, 1.25, 1, 1.25, 1, 2] }
  const rides: RideSummary[] = [], done: Done[] = [], answers: Answer[] = [], hrv: Hrv[] = [], said: EasierAnswer[] = [], presses: Press[] = [], marks: Mark[] = [], H: Record<Interval, GoalSession[]> = { '30/15': [], '4 x 8': [], '3 x 15': [] }
  const growth = (d: number) => (1 + o.change) ** (Math.max(0, d - from) / 7), truth = (t: Interval, d: number) => START[t] * fit[t] * ftp0 * growth(d), stage = (d: number) => Math.floor((d - dayOf('2024-01-01')) / 21)
  let weekNoise = 0, lastCount = -1; let hardSeen = false, easySeen = false

  const target = (t: Interval, d: number, r: Readiness): number => {
    const h = H[t], ftp = ftp0 * growth(d), start = roundEven(START[t] * ftp0), last = h.at(-1)
    if (plan.target === 'fixed') return start
    if (plan.target === 'mixed' && feelDue(h, d, presses)) return NaN
    if (plan.target === 'adapt' || plan.target === 'mixed') return nextGoal(t, h, r, isoOf(d), ftp, presses).watts
    if (!last) return plan.target === 'byFeel' ? NaN : start
    if (plan.target === 'today') return nextTarget(t, start, h.map(s => ({ date: s.date, first: s.watts * (1 + Math.min(s.fade, 10) / 200), fade: s.fade })))
    if (stage(dayOf(last.date)) === stage(d)) return plan.target === 'byFeel' ? roundEven(h.findLast(s => !s.target)!.watts) : last.target ?? roundEven(last.watts)
    if (plan.target === 'byFeel') return NaN
    const two = h.filter(s => s.done >= s.planned).slice(-2); return two.length ? roundEven(mean(two.map(s => s.watts))) : last.target ?? roundEven(last.watts)
  }

  for (let d = FROM; d < until; d++) {
    const live = d >= from, today = isoOf(d), monday = dowOf(d) === 0, tired = o.tired > 0 && isTired(d), f = random(SEED + 611953 * k + 31 * d), z = Array.from({ length: 16 }, () => f.n())
    if (monday) weekNoise = o.weekNoise * day.n()
    const habitual = usual.hardDays.some(x => ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'].indexOf(x) === dowOf(d))
    hrv.push({ date: today, ms: Math.exp(4 + 0.15 * z[10]!) })
    let kind: string = habitual ? 'hard' : usual.hours[dowOf(d)]! > 0 ? 'easy' : 'rest', session: Interval | null = null, ready: Readiness | null = null
    if (live) {
      if (o.race && dowOf(d) === 2) marks.push({ date: d + 7, what: 'race' }); if (o.race && d === from) marks.push({ date: d + 2, what: 'race' })
      const near = rides.slice(-24), past = done.filter(x => x.date >= d - 70), level = (tired ? feelNormal + o.tiredFeel : feelNormal) + 0.6 * z[0]!, item = (e: number) => Math.min(7, Math.max(1, Math.round(level + 0.5 * e)))
      const check = (asked: boolean): Readiness => {
        const a = [...answers]
        if (asked && ['full', 'feel', 'withHrv'].includes(plan.check) && o.answers !== 'none') a.push(o.answers === 'honest' ? { date: today, fatigue: item(z[1]!), soreness: item(z[2]!) } : o.answers === 'same' ? { date: today, fatigue: 4, soreness: 4 } : { date: today, fatigue: 2 + Math.floor(5 * f.u()), soreness: 2 + Math.floor(5 * f.u()) })
        if (asked && plan.check === 'ready' && o.answers === 'honest' && level + 0.5 * z[1]! > 5.5) a.push({ date: today, ready: false })
        if (asked) answers.splice(0, answers.length, ...a.slice(-6))
        return readiness(plan.check === 'full' || plan.check === 'heart' || plan.check === 'withHrv' ? near : [], a, today, { presses: presses.slice(-6), hrv: plan.check === 'withHrv' ? hrv.slice(-28) : [] })
      }
      const build = (r: Readiness) => {
        const easier = easierWeek(past, marks, said, today, usual.total, { ready: r, presses }), limit = plan.days ? hardDayLimit(past, { days: o.own ?? 2, chosen: o.own !== null || !!plan.two }, r, today, easier.state === 'accepted', Object.fromEntries(Object.entries(H).map(([t, h]) => [t, h.slice(-4)]))) : null
        const S = limit ? weekFor(usual, limit) : usual, P = planWeek(d, S, marks, past, stretchOf, 7, easyDays(r)), A = limit ? adjustPlan(P, marks, past, usual.total, { ready: r, limit, easier, taper: [] }) : P
        T.faults += planFaults(A as never, d, S, marks, past).length
        return { A, easier, limit }
      }
      ready = check(false); let { A, easier } = build(ready)
      if (monday && plan.days && easier.state === 'suggested') { T.suggested++; if (easier.code === 'tooTired') T.early2++; said.push({ week: today, answer: f.u() < 0.5 ? 'accepted' : 'ignored' }); A = build(ready).A }
      if (monday) { const c = A.filter(x => x.kind === 'hard' || x.kind === 'race').length; if (lastCount >= 0) { T.mondays++; if (c !== lastCount) T.moved++ } lastCount = c; T.weeks++ }
      // The question is asked on the morning of a hard workout.
      const press = o.button && A[0]!.kind === 'hard' && level + 0.5 * z[11]! > 5.5
      if (press) { presses.push({ date: today, session: A[0]!.session }); T.pressed++ }
      if (A[0]!.kind === 'hard' && (plan.check !== 'none' || press)) {
        ready = check(!press && plan.check !== 'none'); if (ready.state !== 'unknown') { T.checks++; T[ready.state]++ }
        if (isTired(d)) { if (ready.state !== 'normal' && ready.state !== 'unknown' && !hardSeen) { hardSeen = true; T.first.push(d - sick); if (d < sick + 7) T.seven.push(1) } if (ready.state === 'easy' && !easySeen) { easySeen = true; T.easy14.push(1) } }
        A = build(ready).A
      }
      const x = A[0]!; kind = x.kind; if (x.kind === 'hard') session = x.session as Interval
    }
    if (kind === 'hard' && session) {
      const asked = target(session, d, ready!), able = truth(session, d) * (1 + o.daily * z[3]! + (tired ? -0.05 : 0)), open = Number.isNaN(asked) || o.startByFeel && !H[session].length, goal = open ? able * (1 + 0.015 * z[4]!) : asked
      // Nobody holds more than 6 percent over what they are able to do that day.
      const watts = Math.min(1.06 * able, o.trainer && !open ? goal : goal * (1 + 0.008 * z[5]!)), above = 100 * (goal / able - 1) * o.steep, short = f.u() < 1 / (1 + Math.exp(2.45 - 0.75 * above)), planned = BLOCKS[session], gone = short ? Math.min(planned - 1, Math.max(1, planned - 1 - (f.u() < 0.3 ? 1 : 0))) : planned
      const fade = o.trainer && !open ? 0.3 * z[6]! : Math.max(0, 1 + 0.6 * above) + 1.2 * z[6]!, effort = o.answers === 'none' ? undefined : o.answers === 'same' ? 7 : o.answers === 'random' ? 5 + Math.floor(5 * f.u()) : Math.round(Math.min(10, Math.max(1, rater + 0.6 * above + 0.6 * z[7]!))), off = goal / truth(session, d) - 1
      const before = H[session].at(-1)?.target
      H[session].push({ date: today, planned, done: gone, watts, fade, effort, target: open ? undefined : asked, feel: open, why: short && o.answers === 'honest' && above > 1 ? 'tooHard' : undefined })
      if (before && !open) { if (asked > before) T.up++; else if (asked < before) T.down++ }
      if (isTired(d)) { T.tiredRides++; if (short) T.tiredCut++ }
      T.done++; if (short) T.cut++; if (off > 0.03) T.over++; if (H[session].length === 5) T.early.push(off); if (d >= until - 91) T.late.push(off)
    }
    if (kind === 'hard' || kind === 'race') { if (live) T.hard++; done.push({ date: d, hours: 1.25, hard: true, type: kind === 'race' ? 'race' : session }) }
    else if (kind === 'easy') {
      done.push({ date: d, hours: usual.hours[dowOf(d)]!, hard: false, type: null })
      const ftp = ftp0 * growth(d), w = ftp * (0.62 + 0.03 * z[8]!), hr = 72 + 90 * w / ftp + weekNoise + o.rideNoise * z[9]! + (tired ? o.tired === 99 ? -3 : o.tired : 0)
      rides.push({ id: today, date: today, indoor: true, race: false, commute: false, ftp, facts: null, windows: Array.from({ length: 12 }, () => ({ w, hr, kj: 300, temp: 20 })) } as unknown as RideSummary)
    }
  }
}
function run(plan: Plan, o: Partial<World>) { const T = zero(), w = { ...BASE, ...o }; for (let k = 0; k < RIDERS; k++) rider(k, plan, w, T); return T }
const pc = (v: number, n = 0) => Number.isFinite(v) ? `${(100 * v).toFixed(n).replace(/^-(0(\.0+)?)$/, '$1')}%` : '', per = (a: number, b: number) => b ? a / b : NaN, table = (head: string[], rows: string[][]) => console.log([head, head.map(() => '---'), ...rows].map(r => `| ${r.join(' | ')} |`).join('\n') + '\n')
let faults = 0
const keep = (T: Tally) => { faults += T.faults; return T }

console.log(`${RIDERS} riders in each row, ${WEEKS} weeks, seed ${SEED}\n\n### Recovery check`)
const checks: [string, Check][] = [['Feel and heart rate', 'full'], ['Feel only', 'feel'], ['Heart rate only', 'heart'], ['Feel, heart rate, and HRV that says nothing', 'withHrv'], ['"Ready?" question', 'ready']]
const signalRow = (name: string, c: Check, o: Partial<World>, tired: number) => {
  const p: Plan = { target: 'adapt', check: c, days: false }, rest = keep(run(p, o)), sick = keep(run(p, { ...o, tired }))
  return [name, per(rest.easy, rest.weeks).toFixed(2), pc(per(rest.hold, rest.checks)), pc(rest.seven.length / RIDERS), pc(sick.seven.length / RIDERS), pc(sick.easy14.length / RIDERS), sick.first.length ? String([...sick.first].sort((a, b) => a - b)[sick.first.length >> 1]) : '']
}
const signalHead = ['Check', 'Rested: workouts swapped a week', 'Rested: told to hold, share of checks', 'Rested: hold or easy within 7 days, by chance', 'Tired: hold or easy within 7 days', 'Tired: easy within 14 days', 'Middle number of days']
table(signalHead, checks.map(([n, c]) => signalRow(n, c, {}, 5)))
console.log('Feel and heart rate, with other assumptions'); table(signalHead, ([['As above', {}, 5], ['Heart rate up 3 when tired', {}, 3], ['Heart rate down 3 when tired', {}, 99], ['Noisier rides (3 bpm a ride)', { rideNoise: 3 }, 5], ['Rested riders feel 4 and 4', { normalFeel: 4 }, 5], ['Tired riders feel only 1 point worse', { tiredFeel: 1 }, 5], ['Same answer every time (4 and 4)', { answers: 'same' }, 5], ['Random answers from 2 to 6', { answers: 'random' }, 5], ['No answers', { answers: 'none' }, 5]] as [string, Partial<World>, number][]).map(([n, o, t]) => signalRow(n, 'full', o, t)))

console.log('### The "Too tired" button')
table(['Rider', 'Presses a week', 'Workouts swapped a week, presses included', 'Hard workouts in the two tired weeks', 'Cut short in those weeks', 'Suggested easier weeks, per 26 weeks', 'Of these, early', 'Hard days a week', 'Target against ability, last 13 weeks'],
  ([['Rested', 0], ['Two tired weeks', 5]] as const).flatMap(([n, tired]) => ([['answers', 'honest'], ['does not answer', 'none']] as const).flatMap(([a, answers]) => [false, true].map(button => {
    const T = keep(run(PLANS['New rules']!, { tired, answers, button })), w = T.weeks
    return [`${n}, ${a}, ${button ? 'uses the button' : 'never uses it'}`, per(T.pressed, w).toFixed(2), per(T.easy, w).toFixed(2), tired ? per(T.tiredRides, RIDERS).toFixed(1) : '', tired ? pc(per(T.tiredCut, T.tiredRides)) : '', per(T.suggested, RIDERS).toFixed(1), per(T.early2, RIDERS).toFixed(1), per(T.hard, w).toFixed(2), pc(mean(T.late), 1)]
  }))))
const planRow = (name: string, p: Plan, o: Partial<World>) => { const T = keep(run(p, o)), w = RIDERS * WEEKS; return [name, pc(mean(T.early), 1), pc(mean(T.late), 1), pc(mean(T.late.map(Math.abs)), 1), pc(per(T.over, T.done)), pc(per(T.cut, T.done)), per(T.up, w).toFixed(2), per(T.down, w).toFixed(2), per(T.hard, w).toFixed(2), pc(per(T.moved, T.mondays))] }
const planHead = ['Plan', 'Target against ability, fifth workout', 'Last 13 weeks', 'Average distance from ability, last 13 weeks', 'Workouts over 3% too hard', 'Cut short', 'Raises a week', 'Cuts a week', 'Hard days a week', 'Weeks with another number of hard days']
for (const [name, o] of [['Fitness flat', {}], ['Fitness up 0.5 percent a week', { change: 0.005 }], ['Fitness down 0.5 percent a week', { change: -0.005 }], ['Fitness flat, trainer holds the power', { trainer: true }], ['Fitness flat, trainer holds the power, no answers', { trainer: true, answers: 'none' }], ['Fitness flat, no answers', { answers: 'none' }], ['Fitness flat, same answer every time', { answers: 'same' }], ['Fitness flat, first workout by feel', { startByFeel: true }], ['Fitness up 0.5 percent a week, first workout by feel', { startByFeel: true, change: 0.005 }], ['Two tired weeks', { tired: 5 }]] as [string, Partial<World>][]) {
  console.log(`### ${name}`); table(planHead, Object.entries(PLANS).map(([n, p]) => planRow(n, p, o)))
}

console.log('### Riders with a chosen number of hard days')
table(['Rider', 'Hard days a week', 'Told to hold, per week', 'Told to ride easy, per week', 'Checks', 'Suggested easier weeks, per 26 weeks'], ([['Suggested number, used to two', {}], ['Suggested number, used to three', { habit: 3 }], ['Chose 3', { own: 3, habit: 3 }], ['Chose 3, with a race every Wednesday', { own: 3, habit: 3, race: true }], ['Chose 3, two tired weeks', { own: 3, habit: 3, tired: 5 }], ['Chose 3, with a race every Wednesday, two tired weeks', { own: 3, habit: 3, race: true, tired: 5 }]] as [string, Partial<World>][]).map(([n, o]) => { const T = keep(run(PLANS['New rules']!, o)); return [n, per(T.hard, T.weeks).toFixed(2), per(T.hold, T.weeks).toFixed(2), per(T.easy, T.weeks).toFixed(2), String(T.checks), per(T.suggested, RIDERS).toFixed(1)] }))

// "Used to three": how often the rule gives the right answer, for riders whose weeks vary by chance.
console.log('### Used to three hard days')
const g = random(SEED), kinds: [string, number[]][] = [['Two a week, three in 1 week of 5', [0.1, 0.7, 0.2]], ['Two or three, half and half', [0.05, 0.45, 0.5]], ['Three a week, 1 week of 5 with fewer', [0.1, 0.1, 0.8]], ['Three a week, with an easier week every fourth', [-1]]]
const counts = kinds.map(([, p]) => Array.from({ length: 4000 }, () => Array.from({ length: 8 }, (_, i) => { if (p[0]! < 0) return i % 4 === 3 ? 1 : g.u() < 0.1 ? 2 : 3; const u = g.u(); return u < p[0]! ? 1 : u < p[0]! + p[1]! ? 2 : 3 })))
table(['Rider', ...[3, 4, 5, 6, 7].map(n => `${n} of 8 weeks`)], kinds.map(([name], i) => [name, ...[3, 4, 5, 6, 7].map(n => pc(per(counts[i]!.filter(w => w.filter(v => v >= 3).length >= n).length, 4000)))]))
const days = (w: number[]): Done[] => w.flatMap((n, i) => [1, 3, 5].slice(0, n).map(k => ({ date: FROM + 7 * i + k, hours: 1, hard: true, type: null })))
if (counts.flat().some(w => usedToThree(days(w), isoOf(FROM + 56)).yes !== (w.filter(v => v >= 3).length >= 5))) throw new Error('usedToThree() does not match its rule')
console.log(`Plans that break a rule of plan.ts: ${faults}. Steps: ${GOAL.step}. Pass marks: ${JSON.stringify(MARKS)}`)
