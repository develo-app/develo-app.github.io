// The rules of the weekly plan: the next seven days from a usual week, days marked as races
// or days off, and what has been ridden. Nothing here forecasts fitness. The R version is
// lib_week_plan.R, with next_target() from lib_sessions.R. Days are whole numbers, counted
// from January 1, 1970.
import type { RideSummary } from './evaluate.ts'
import { HARD_SECS } from './facts.ts'
import { groupBy, median, roundEven, sum } from './stats.ts'
import { LIBRARY, type WorkoutId } from './library.ts'
import { fade, workoutId } from './workouts.ts'

export const DAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'] as const
export type Dow = typeof DAYS[number]
export type Interval = WorkoutId
export const INTERVALS = Object.keys(LIBRARY) as Interval[]
export const isInterval = (s: unknown): s is Interval => typeof s === 'string' && Object.hasOwn(LIBRARY, s)
export const perWorkout = <T>(f: (id: Interval) => T) => Object.fromEntries(INTERVALS.map(id => [id, f(id)])) as Record<Interval, T>
const THRESHOLD: Interval = '3 x 15', MIN_HARD = 1, LIMITED = 1, DAYS_BACK = 2, MIN_EASY = 0.5

/** Hours are from Monday to Sunday. */
export interface UsualWeek { hours: number[]; total: number; longest: number; most: number; hardDays: Dow[]; /** Shortest eligible workout, in hours. Omitted for the original schedule. */ minimumHard?: number }
/** `hardHere` and `easyHere` are workouts the rider moved to that day, and `dropped` one they took off it. */
export interface Mark { date: number; what: 'race' | 'off' | 'ill' | 'limited' | 'hardHere' | 'easyHere' | 'dropped'; name?: string | null; hours?: number | null }
/** One row for each day ridden. */
export interface Done { date: number; hours: number; hard: boolean; type: string | null }
export type Why = 'race' | 'ill' | 'off' | 'dropped' | 'moved' | 'back' | 'limited' | 'none' | 'usual' | 'nextFit' | 'full' | 'kept' | 'between' | 'after' | 'before' | 'enough'
export interface PlanDay { date: number; kind: 'race' | 'hard' | 'easy' | 'rest'; session: string; hours: number; why: Why }

export const dayOf = (iso: string) => Date.parse(iso.slice(0, 10) + 'T00:00:00Z') / 864e5
export const isoOf = (day: number) => new Date(day * 864e5).toISOString().slice(0, 10)
export const dowOf = (day: number) => ((day + 3) % 7 + 7) % 7
export const mondayBefore = (day: number) => day - dowOf(day)

/** The interval session of the weeks around a day: 30/15 and 4 x 8 take turns every three weeks. */
const FIRST = dayOf('2024-01-01')
/** The three-week turn a day belongs to, counted from 2024. */
export const turnOf = (day: number) => Math.floor((day - FIRST) / 21)
export const stretchOf = (day: number): Interval => Math.abs(turnOf(day) % 2) ? '4 x 8' : '30/15'

/** Most hard days in any seven that include one of `days`. */
export const crowd = (days: number[], hard: number[]) => Math.max(0, ...days.flatMap(d => [0, 1, 2, 3, 4, 5, 6].map(k => hard.filter(v => v >= d + k - 6 && v <= d + k).length)))
const on = (marks: Mark[], ...what: Mark['what'][]) => [...new Set(marks.filter(m => what.includes(m.what)).map(m => m.date))]

/** Days whose workout the rider put there. A race or illness comes first, then a hard workout, then an easy one. */
function moved(start: number, marks: Mark[], easyOn: number[] = []) {
  const taken = [...on(marks, 'race', 'ill'), ...easyOn], hard = on(marks, 'hardHere').filter(d => d >= start && !taken.includes(d))
  return { hard, easy: on(marks, 'easyHere').filter(d => d >= start && !taken.includes(d) && !hard.includes(d)) }
}

/** `easyOn` are days to keep easy whatever the rules would put there. */
export function planWeek(start: number, S: UsualWeek, marks: Mark[], done: Done[], stretch: (day: number) => Interval = stretchOf, n = 7, easyOn: number[] = []): PlanDay[] {
  const ill = on(marks, 'ill'), race = on(marks, 'race').filter(d => d >= start && !ill.includes(d)), off = on(marks, 'off'), dropped = on(marks, 'dropped'), limited = on(marks, 'limited')
  const back = (d: number) => ill.some(v => d > v && d <= v + DAYS_BACK), pins = moved(start, marks, easyOn)
  const D = Array.from({ length: n }, (_, i) => {
    const date = start + i, cap = Math.min(S.hours[dowOf(date)]!, S.longest)
    const kind = race.includes(date) ? 'race' : ill.includes(date) ? 'off' : pins.hard.includes(date) ? 'hardHere' : pins.easy.includes(date) ? 'easyHere' : off.includes(date) ? 'off' : dropped.includes(date) ? 'dropped'
      : back(date) ? 'back' : limited.includes(date) ? 'limited' : easyOn.includes(date) ? 'kept' : cap <= 0 ? 'rest' : 'free'
    return { date, week: mondayBefore(date), cap, usual: S.hardDays.includes(DAYS[dowOf(date)]!), kind: kind as typeof kind | 'hard', session: '', hours: 0 }
  })

  // Choose the hard days: the most this week, then the most overall with the rider's usual days
  // ahead of others, then the earliest. Another day is used only in place of a usual one that was
  // put off or cannot be used, so a session moved once does not shift every week after.
  const H = [...new Set([...done.filter(d => d.hard && d.date < start).map(d => d.date), ...race, ...pins.hard])], weeks = [...new Set(D.map(d => d.week))]
  const can = D.map((_, i) => i).filter(i => D[i]!.kind === 'free' && D[i]!.cap >= (S.minimumHard ?? MIN_HARD) && !H.includes(D[i]!.date - 1) && !H.includes(D[i]!.date + 1))
  const spare = new Map(weeks.map(w => {
    if (!S.hardDays.length) return [w, 7]
    const usual = S.hardDays.map(d => w + DAYS.indexOf(d)).filter(d => !H.includes(d)), before = H.filter(d => d < start)
    return [w, usual.filter(d => d < start && crowd([d], [...before, d]) <= S.most).length + usual.filter(d => d >= start && d < start + n && !can.includes(d - start)).length]
  }))
  const need = new Map(weeks.map(w => {
    const inWeek = (d: number) => d >= w && d < w + 7, weekend = [...race, ...done.filter(d => d.type === 'race').map(d => d.date)].some(d => d === w + 5 || d === w + 6)
    const s = stretch(Math.max(w, start)), x: string[] = weekend ? [s, THRESHOLD] : [s, THRESHOLD, s]
    for (const t of [...done.filter(d => inWeek(d.date) && d.date < start).map(d => d.type), ...marks.filter(m => m.what === 'hardHere' && pins.hard.includes(m.date) && inWeek(m.date)).map(m => m.name)]) { const i = x.indexOf(t ?? ''); if (i >= 0) x.splice(i, 1) }
    return [w, x]
  }))
  let best: number[] = [], top = [0, 0, 0]
  for (let b = 1; b < 2 ** can.length; b++) {
    const pick = can.filter((_, k) => b >> k & 1)
    if (pick.some((v, k) => pick[k + 1] === v + 1) || weeks.some(w => { const x = pick.filter(i => D[i]!.week === w); return x.length > need.get(w)!.length || x.filter(i => !D[i]!.usual).length > spare.get(w)! })) continue
    const dates = pick.map(i => D[i]!.date); if (crowd(dates, [...H, ...dates]) > S.most) continue
    const v = [pick.filter(i => D[i]!.week === weeks[0]).length, sum(pick.map(i => D[i]!.usual ? 1 : 0.6)), -sum(pick)], k = v.findIndex((x, j) => Math.abs(x - top[j]!) > 1e-9)
    // The sum of places is never compared between picks of different sizes, so counting from 0 is safe.
    if (k >= 0 && v[k]! > top[k]!) { best = pick; top = v }
  }
  for (const i of best) D[i]!.kind = 'hard'
  for (const w of weeks) D.filter(d => d.kind === 'hard' && d.week === w).forEach((d, j) => { d.session = need.get(w)![j] === THRESHOLD ? THRESHOLD : stretch(d.date) })

  // Hours: races take the time they were given, and easy days give way when the week is full.
  for (const d of D) {
    const races = marks.filter(m => m.what === 'race' && m.date === d.date), here = marks.find(m => (m.what === 'hardHere' || m.what === 'easyHere') && m.date === d.date)
    if (d.kind === 'race') { d.hours = races.every(m => m.hours != null) ? sum(races.map(m => m.hours!)) : d.cap > 0 ? d.cap : S.longest; d.session = races[0]!.name ?? 'Race' }
    else if (d.kind === 'hardHere' || d.kind === 'easyHere') { d.hours = here!.hours ?? d.cap; d.session = d.kind === 'easyHere' ? 'Easy' : marks.find(m => m.what === 'hardHere' && m.date === d.date)!.name ?? '' }
    else if (d.kind === 'hard' || d.kind === 'free' || d.kind === 'kept') d.hours = d.cap
    else if (d.kind === 'back' || d.kind === 'limited') d.hours = Math.min(d.cap, LIMITED)
  }
  const easy = ['free', 'kept', 'back', 'limited']
  for (const w of weeks) {
    const all = D.filter(d => d.week === w), e = all.filter(d => easy.includes(d.kind)), room = sum(e.map(d => d.hours)), over = sum(done.filter(d => d.date >= w && d.date < start).map(d => d.hours)) + sum(all.map(d => d.hours)) - S.total
    if (over > 0 && room > 0) for (const d of e) { const h = Math.floor(d.hours * Math.max(0, 1 - over / room) * 4 + 1e-6) / 4; d.hours = h < MIN_EASY ? 0 : h }
  }

  const hard = [...H, ...D.filter(d => d.kind === 'hard').map(d => d.date)]
  return D.map(d => {
    const before = hard.includes(d.date - 1), after = hard.includes(d.date + 1), k = d.kind
    const why: Why = k === 'race' || k === 'dropped' || k === 'back' || k === 'limited' ? k : k === 'off' ? ill.includes(d.date) ? 'ill' : 'off' : k === 'hardHere' || k === 'easyHere' ? 'moved' : k === 'rest' ? 'none'
      : k === 'hard' ? d.usual ? 'usual' : 'nextFit' : d.hours === 0 ? 'full' : k === 'kept' ? 'kept' : before && after ? 'between' : before ? 'after' : after ? 'before' : 'enough'
    const session = d.session || (easy.includes(k) && d.hours > 0 ? 'Easy' : 'Rest')
    return { date: d.date, kind: k === 'race' ? 'race' : k === 'hard' || k === 'hardHere' ? 'hard' : session === 'Rest' ? 'rest' : 'easy', session, hours: d.hours, why }
  })
}

/** The same plan with more care around being sick. planWeek() alone, like the R version, fills the rest of the week with
    the time lost. Here neither hours nor hard workouts lost to being sick move to another day, and rides stay easy from the
    first sick day until `well`, the day the rider said they had recovered. The two easy days of the rules start on that day. */
export function planWithCare(start: number, S: UsualWeek, marks: Mark[], done: Done[], well: number | null = null, easyOn: number[] = []): { plan: PlanDay[]; sickFrom: number | null } {
  const days = Array.from({ length: 7 }, (_, i) => start + i), ill = marks.filter(m => m.what === 'ill'), rest = marks.filter(m => m.what !== 'ill'), over = ill.filter(m => well !== null && m.date < well), now = ill.filter(m => !over.includes(m)), sickFrom = now.length ? Math.min(...now.map(m => m.date)) : null
  const plan = (extra: Mark[], easy = easyOn) => planWeek(start, S, [...rest, ...extra], done, stretchOf, 7, easy), usual = new Map(days.map(d => [d, planWeek(mondayBefore(d), S, rest, [])[dowOf(d)]!.hours]))
  /** Each day at most as long as in `was`, and as in a usual week where `lost` says so. Races keep their length. */
  const held = (P: PlanDay[], was: PlanDay[], lost: (d: number) => boolean) => P.map((d, i): PlanDay => {
    if (d.kind === 'race') return d
    const hours = Math.min(d.hours, was[i]!.hours, lost(d.date) ? usual.get(d.date)! : Infinity); if (hours === d.hours) return d
    return d.kind === 'hard' && hours >= (S.minimumHard ?? MIN_HARD) ? { ...d, hours } : hours > 0 ? { ...d, kind: 'easy', session: 'Easy', hours, why: d.kind === 'hard' ? 'full' : d.why } : { ...d, kind: 'rest', session: 'Rest', hours: 0, why: 'full' }
  })
  let P = plan([])
  if (well !== null) {
    const first = Math.min(well - 1, ...over.map(m => m.date)), hit = (d: number) => mondayBefore(d) + 6 >= first && mondayBefore(d) < well + DAYS_BACK   // weeks with a sick day or an easy day after it
    P = held(plan([...over, { date: well - 1, what: 'ill' }], [...easyOn, ...days.filter((d, i) => (hit(d) || P[i]!.kind !== 'hard') && S.hardDays.length && !S.hardDays.includes(DAYS[dowOf(d)]!))]), P, hit)
  }
  if (sickFrom !== null) {
    const Q = plan([...over, ...(well !== null ? [{ date: well - 1, what: 'ill' } as Mark] : []), ...now, ...days.filter(d => d >= sickFrom).map((date): Mark => ({ date, what: 'limited' }))])
    P = held(Q, P, () => true).map((d, i) => d.date < sickFrom ? P[i]! : d)
  }
  // A hard day that became easy above gives way, like any easy ride, when the week is already full.
  P = P.map((d): PlanDay => {
    if (d.kind !== 'easy' || d.why !== 'full') return d
    const w = mondayBefore(d.date), over = sum([...P.filter(v => mondayBefore(v.date) === w), ...done.filter(v => v.date >= w && v.date < start)].map(v => v.hours)) - S.total, hours = over > 1e-9 ? Math.floor((d.hours - over) * 4 + 1e-6) / 4 : d.hours
    return hours < MIN_EASY ? { ...d, kind: 'rest', session: 'Rest', hours: 0 } : { ...d, hours }
  })
  return { plan: P, sickFrom }
}

/** A day the rider was too tired for its workout. `to` and `hours` are where the workout went and how long that day was, as last shown; they are only used once `date` is in the past. */
export interface Tired { date: number; workout: string; to: number | null; hours: number | null }
/** `to` is null when no later day fits and the workout is left out. */
export interface Swap { from: number; to: number | null; workout: string }

/** The best later easy day for the workout of `from`, at least two days on: a usual hard day first, then the earliest, where no rule is broken. All other workouts stay where they are. */
function swapDay(P: PlanDay[], from: number, start: number, S: UsualWeek, marks: Mark[], done: Done[], closed: (d: number) => boolean): { plan: PlanDay[]; to: number | null } {
  const T = P.find(d => d.date === from)!, usual = (d: number) => S.hardDays.includes(DAYS[dowOf(d)]!), easy: PlanDay = { ...T, kind: 'easy', session: 'Easy', why: 'kept' }
  /** The easy ride gives way, like any other, when the hard days alone fill the week. */
  const settle = (plan: PlanDay[]) => { const w = mondayBefore(from), over = sum([...plan.filter(d => mondayBefore(d.date) === w), ...done.filter(d => d.date >= w && d.date < start)].map(d => d.hours)) - S.total
    return over <= 1e-9 ? plan : plan.map((d): PlanDay => { if (d.date !== from) return d; const hours = Math.floor((d.hours - over) * 4 + 1e-6) / 4; return hours < MIN_EASY ? { ...d, kind: 'rest', session: 'Rest', hours: 0 } : { ...d, hours } }) }
  for (const E of P.filter(d => d.date > from && d.kind === 'easy' && d.date > from + 1 && d.why !== 'back' && d.why !== 'limited' && !closed(d.date) && Math.min(S.hours[dowOf(d.date)]!, S.longest) >= (S.minimumHard ?? MIN_HARD)).sort((a, b) => Number(usual(b.date)) - Number(usual(a.date)) || a.date - b.date)) {
    // The two days trade hours only when the workout needs more than the easy ride had, so the week stays as long as it was.
    const hours = Math.max(E.hours, Math.min(T.hours, S.hours[dowOf(E.date)]!, S.longest)), plan = settle(P.map((d): PlanDay => d === T ? { ...easy, hours: T.hours - (hours - E.hours) } : d === E ? { ...d, kind: 'hard', session: T.session, hours, why: 'moved' } : d))
    const w = mondayBefore(E.date), weekend = plan.some(d => d.kind === 'race' && d.date >= w + 5 && d.date < w + 7), count = plan.filter(d => d.kind === 'hard' && mondayBefore(d.date) === w).length + done.filter(d => d.date >= w && d.date < start && isInterval(d.type ?? '')).length
    if ((mondayBefore(from) === w || count <= (weekend ? 2 : 3)) && !planFaults(plan, start, S, marks, done).length) return { plan, to: E.date }
  }
  return { plan: settle(P.map(d => d === T ? easy : d)), to: null }
}

/** The plan with everything the rider has said: sick days, days they were too tired for a workout, in the order they said so, and
    one hard day they added (`extra`). */
export function planForRider(start: number, S: UsualWeek, marks: Mark[], done: Done[], o: { well?: number | null; tired?: Tired[]; extra?: { date: number; workout: string } | null; /** Days that stay easy whatever the rules would put there. */ calm?: readonly number[] } = {}): { plan: PlanDay[]; sickFrom: number | null; swaps: Swap[] } {
  const { well = null, tired = [], extra = null, calm = [] } = o, days = Array.from({ length: 7 }, (_, i) => start + i), swaps: Swap[] = []
  // A workout put off on an earlier day stays on the day it was moved to, as long as the rules still allow that. Nothing else takes the place of a day put off.
  const past = tired.filter(t => t.date < start && !done.some(d => d.date === t.date && d.hard)), weeks = past.map(t => mondayBefore(t.date)), again = new Set(past.map(t => t.date))
  const make = (pins: Tired[]) => planWithCare(start, S, [...marks, ...pins.map((t): Mark => ({ date: t.to!, what: 'hardHere', name: t.workout, hours: t.hours === null ? null : Math.min(t.hours, S.hours[dowOf(t.to!)]!, S.longest) }))], done, well,
    days.filter(d => !pins.some(t => t.to === d) && (calm.includes(d) || again.has(d - 1) || S.hardDays.length > 0 && weeks.includes(mondayBefore(d)) && !S.hardDays.includes(DAYS[dowOf(d)]!))))
  let pins: Tired[] = []
  const added: Tired[] = extra ? [{ date: NaN, workout: extra.workout, to: extra.date, hours: null }] : []
  for (const t of [...past, ...added]) if (t.to !== null && t.to >= start && !again.has(t.to) && !calm.includes(t.to) && isInterval(t.workout)) {
    const more = [...pins, t], { plan, sickFrom } = make(more), at = plan.find(d => d.date === t.to)
    if (at?.kind === 'hard' && at.hours >= (S.minimumHard ?? MIN_HARD) && (sickFrom === null || t.to < sickFrom) && (well === null || t.to >= well + DAYS_BACK) && !planFaults(plan, start, S, marks, done).length) { pins = more; if (t.date < start) swaps.push({ from: t.date, to: t.to, workout: t.workout }) }
  }
  let { plan, sickFrom } = make(pins)
  // An added day does not change which workout is on the other days.
  if (extra && pins.some(t => Number.isNaN(t.date))) { const was = make(pins.filter(t => !Number.isNaN(t.date))).plan; plan = plan.map((d, i) => d.kind === 'hard' && d.date !== extra.date && was[i]!.kind === 'hard' ? { ...d, session: was[i]!.session } : d) }
  for (const t of tired) {
    const now = plan.find(d => d.date === t.date); if (now?.kind !== 'hard') continue
    const earlier = tired.slice(0, tired.indexOf(t)), r = swapDay(plan, t.date, start, S, marks, done, d => calm.includes(d) || earlier.some(v => v.date === d))
    plan = r.plan; swaps.push({ from: t.date, to: r.to, workout: isInterval(t.workout) ? t.workout : now.session })
  }
  return { plan, sickFrom, swaps }
}

/** Every rule a plan breaks, in words; none for a good plan. A workout the rider moved is their choice, so it is not judged. */
export function planFaults(P: PlanDay[], start: number, S: UsualWeek, marks: Mark[], done: Done[], n = 7): string[] {
  const ill = on(marks, 'ill'), race = on(marks, 'race').filter(d => d >= start && !ill.includes(d)), pins = moved(start, marks), pin = [...pins.hard, ...pins.easy], hard = P.filter(d => d.kind === 'hard' && !pins.hard.includes(d.date)).map(d => d.date)
  const all = [...new Set([...done.filter(d => d.hard && d.date < start).map(d => d.date), ...race, ...pins.hard])].concat(hard), off = on(marks, 'off', 'dropped'), easyOnly = [...ill.flatMap(d => [d, d + 1, d + 2]), ...on(marks, 'off', 'limited', 'dropped')]
  const races = P.filter(d => d.kind === 'race').map(d => d.date), due = race.filter(d => d < start + n), x: string[] = [], bad = (is: boolean, text: string) => { if (is) x.push(text) }
  bad(P.length !== n || P.some((d, i) => d.date !== start + i), 'not seven days in order')
  bad(P.some(d => !(d.hours >= 0) || !d.session), 'missing value')
  bad(races.some(d => !due.includes(d)) || due.some(d => !races.includes(d)), 'a race is missing or made up')
  bad(hard.some(d => all.includes(d + 1) || all.includes(d - 1)), 'hard session beside a hard day')
  bad(crowd(hard, all) > S.most, 'too many hard days in seven')
  bad(hard.some(d => easyOnly.includes(d)), 'hard session on a day that must be easy or off')
  bad(P.some(d => d.kind !== 'race' && d.hours > 0 && (ill.includes(d.date) || off.includes(d.date) && !race.includes(d.date) && !pin.includes(d.date))), 'riding on a day off')
  bad(P.some(d => pins.hard.includes(d.date) && d.kind !== 'hard' || pins.easy.includes(d.date) && d.session !== 'Easy'), 'a moved workout was not kept')
  bad(P.some(d => d.kind !== 'race' && !pin.includes(d.date) && d.hours - Math.min(S.hours[dowOf(d.date)]!, S.longest) > 1e-9), 'longer than the day allows')
  for (const w of new Set(P.map(d => mondayBefore(d.date)))) {
    const p = P.filter(d => mondayBefore(d.date) === w)
    bad(sum(p.filter(d => d.kind === 'easy' && !pin.includes(d.date)).map(d => d.hours)) > 0 && sum(done.filter(d => d.date >= w && d.date < start).map(d => d.hours)) + sum(p.map(d => d.hours)) > S.total + 1e-9, "over the week's hours")
  }
  return x
}

// ---- target watts ----
/** Watts added when a session was held to the end. */
export const STEP = perWorkout(id => LIBRARY[id].increment)
/** Share of threshold power to start from, for a rider with no such session yet. */
export const START = perWorkout(id => LIBRARY[id].start)
/** `first` is the power of the first interval or set, and `fade` the fall to the last one in percent. */
export interface Session { date: string; first: number; fade: number }

export const last = <T extends Session>(done: T[]): T | undefined => done.reduce<T | undefined>((a, d) => !a || d.date > a.date ? d : a, undefined)
// Known flaw, also in the R version: only the fade is looked at, so a session that was cut short but even still raises the
// target. New target rules are being decided, so this stays the same as in R until then.
export function nextTarget(type: Interval, start: number, done: Session[]): number {
  const d = last(done); return d ? roundEven(d.first + STEP[type] * (d.fade <= 1 ? 1 : 0) - STEP[type] * (d.fade > 4 ? 1 : 0)) : start
}

// The calendar, preview and Zwift export use the same definitions.
export { buildSteps as workoutSteps, workoutTitle as titleOf, type Step } from './library.ts'
export const TITLE = perWorkout(id => LIBRARY[id].title)
export const BLOCKS = perWorkout(id => LIBRARY[id].blocks)

/** Weeks with rides that hold power before a threshold worked out from them can be trusted. Before that, a steady ride is often above it.
    Rides from intervals.icu bring their own estimate. */
export const SURE_WEEKS = 4
export const thresholdSure = (rides: readonly RideSummary[], today: string) => rides.some(r => (r.ftpAfter ?? 0) > 0) || new Set(rides.filter(r => r.facts && r.date <= today && dayOf(r.date) >= dayOf(today) - 365).map(r => mondayBefore(dayOf(r.date)))).size >= SURE_WEEKS
/** The rider's own tag for intervals makes a day hard, unless the power shows next to no time above threshold. Sprints are too short to show there. Sweet
    spot work stays below threshold, so its tag alone does not count. */
const TAG_SECS = 120
const taggedHard = (r: RideSummary) => !!r.intervalTag && r.intervalTag !== 'Sweet spot' && (!r.facts || r.intervalTag === 'Sprints' || r.facts.above >= TAG_SECS)
/** Commutes are left out. A day is hard with a race, a workout, a tag, or enough time above threshold when the threshold can be trusted. */
export const daysRidden = (rides: RideSummary[], sure = true): Done[] => [...groupBy(rides.filter(r => !r.commute), r => r.date)].map(([date, x]) => {
  const types = x.filter(r => !r.race && r.facts?.workout).map(r => workoutId(r.facts!.workout!))
  return { date: dayOf(date), hours: sum(x.map(r => r.minutes)) / 60, hard: x.some(r => r.race || r.facts?.workout || taggedHard(r) || sure && (r.facts?.above ?? 0) >= HARD_SECS), type: x.some(r => r.race) ? 'race' : types.find(t => t) ?? null }
})
/** The rider's sessions of one type in the past year. */
export const sessionsOf = (rides: RideSummary[], type: Interval, today: string) => rides.filter(r => !r.race && r.facts?.workout && r.date <= today && workoutId(r.facts.workout) === type && dayOf(r.date) >= dayOf(today) - 365)
  .map(ride => ({ date: ride.date, first: ride.facts!.workout!.blocks[0]!.w, fade: fade(ride.facts!.workout!), ride }))

export interface UsualRace { date: number; times: number; hours: number }
/** Days of the coming seven on whose weekday the rider raced at least three times in the last eight weeks. `hours` is the middle length of those races. */
export function usualRaces(rides: RideSummary[], today: string, start: number): UsualRace[] {
  const t = dayOf(today), races = [...groupBy(rides.filter(r => r.race && dayOf(r.date) >= t - 56 && dayOf(r.date) < t), r => dayOf(r.date))].map(([date, x]) => ({ date, hours: sum(x.map(r => r.minutes)) / 60 }))
  return Array.from({ length: 7 }, (_, i) => start + i).flatMap(date => { const x = races.filter(r => dowOf(r.date) === dowOf(date)); return x.length >= 3 ? [{ date, times: x.length, hours: Math.max(0.25, Math.round(median(x.map(r => r.hours)) * 4) / 4) }] : [] })
}

/** For riders with too few rides to learn a week from. */
export const STARTER: UsualWeek = { hours: [0, 1, 0, 1, 0, 1.5, 0], total: 3.5, longest: 1.5, most: 2, hardDays: ['Tue', 'Sat'] }
/** Two hard days a week is the usual suggestion, also for a rider with somewhat fewer, since some workouts are not recognized. Below this average it is one. A rider who had three or more in at least this many of the last eight weeks keeps three. */
export const USUAL_TWO = 0.75
export const USED_TO_THREE = { threes: 5, weeks: 6 }
/** Fewer weeks with riding than this say little about a usual week, so there is at most one hard day. With fewer rides than `rides`, the general week is used. */
export const ENOUGH = { weeks: 4, rides: 4 }
/** A starting point for the usual week, from the last eight full weeks. `weeks` counts those with any riding. `all` holds the days ridden, when they are known already. */
export function suggestWeek(rides: RideSummary[], today: string, all = daysRidden(rides)): { week: UsualWeek; weeks: number; /** Hard days a week in those weeks. */ hardDays: number; /** Too few rides, so this is a general week. */ general: boolean } {
  const monday = mondayBefore(dayOf(today)), days = all.filter(d => d.date >= monday - 56 && d.date < monday), weeks = [...groupBy(days, d => mondayBefore(d.date)).values()], near = (v: number, to: number, least: number) => Math.max(least, Math.round(v / to) * to)
  if (weeks.length < 2 || days.length < ENOUGH.rides) return { week: { ...STARTER, most: 1, hardDays: ['Sat'] }, weeks: weeks.length, hardDays: weeks.length ? days.filter(d => d.hard).length / weeks.length : 0, general: true }
  const by = DAYS.map((_, k) => days.filter(d => dowOf(d.date) === k)), hard = by.map(x => x.filter(d => d.hard).length), order = [0, 1, 2, 3, 4, 5, 6]
  const threes = weeks.filter(w => w.filter(d => d.hard).length >= 3).length
  // As many days as in a usual week, the ones ridden most often.
  const often = order.filter(k => by[k]!.length).sort((a, b) => by[b]!.length - by[a]!.length || a - b).slice(0, Math.max(1, Math.round(days.length / weeks.length)))
  const hours = order.map(k => often.includes(k) ? near(median(by[k]!.map(d => d.hours)), 0.25, 0.5) : 0), most = threes >= USED_TO_THREE.threes && weeks.length >= USED_TO_THREE.weeks ? 3 : weeks.length >= ENOUGH.weeks && sum(hard) / weeks.length >= USUAL_TWO ? 2 : 1, chosen: number[] = []
  for (const k of often.filter(k => hours[k]! >= MIN_HARD).sort((a, b) => hard[b]! - hard[a]! || hours[b]! - hours[a]! || a - b)) if (chosen.length < most && !chosen.some(c => [1, 6].includes(Math.abs(c - k)))) chosen.push(k)
  return { week: { hours, total: Math.min(sum(hours), near(median(weeks.map(w => sum(w.map(d => d.hours)))), 0.5, 0.5)), longest: near(Math.max(...rides.filter(r => !r.commute && dayOf(r.date) >= monday - 56 && dayOf(r.date) < monday).map(r => r.minutes / 60)), 0.25, 0.5), most, hardDays: DAYS.filter((_, k) => chosen.includes(k)) }, weeks: weeks.length, hardDays: sum(hard) / weeks.length, general: false }
}
/** The most hard days a week that the usual days allow with no two in a row, Sunday and Monday included. */
export function hardDaysThatFit(S: UsualWeek): number {
  const able = DAYS.map((_, k) => k).filter(k => Math.min(S.hours[k]!, S.longest) >= (S.minimumHard ?? MIN_HARD) && (!S.hardDays.length || S.hardDays.includes(DAYS[k]!)))
  return Math.max(...Array.from({ length: 2 ** able.length }, (_, b) => able.filter((_, i) => b >> i & 1)).filter(x => x.every(k => !x.includes((k + 1) % 7))).map(x => x.length))
}
