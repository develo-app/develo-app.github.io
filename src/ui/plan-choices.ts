// The rider's saved choices for the plan, the seven days that follow from them, and the target watts. The Plan page and the
// next workout on the Now page both start here, so they always agree.
import { eventInfo, placements, readPlacements, type EventInfo, type Placements } from '../calc/calendar.ts'
import { adjustPlan, easyDays, BLOCKS, easierWeek, feelDue, finished, goalHistory, HARD, hardDayLimit, nextGoal, readiness, steadyLimit, TAPER, taper, weekFor, type AdaptedDay, type Answer, type EasierAnswer, type EasierWeek, type Goal, type GoalSession, type HardLimit, type Note, type Readiness } from '../calc/adapt.ts'
import type { RideSummary } from '../calc/evaluate.ts'
import { intervalRide } from '../calc/interval-tags.ts'
import { LIBRARY, type Physiology } from '../calc/library.ts'
import { allowed, inSetting, minimumHours, readTraining, riderPower, selectWorkouts, trainingDefaults, workoutRecord, type Recommendation, type Training, type WorkoutRecords } from '../calc/training.ts'
import { workoutId } from '../calc/workouts.ts'
import { DAYS, dayOf, daysRidden, dowOf, isInterval, isoOf, last, mondayBefore, planFaults, planForRider, sessionsOf, STEP, stretchOf, suggestWeek, titleOf, turnOf, workoutSteps, type Done, type Interval, type Mark, type PlanDay, type Step, type Swap, type UsualWeek } from '../calc/plan.ts'
import { sum } from '../calc/stats.ts'
import { loaded, state } from './state.ts'

export type Marked = 'race' | 'off' | 'limited' | 'ill'
const MARKS: string[] = ['race', 'off', 'limited', 'ill'] satisfies Marked[], TYPES = Object.keys(STEP) as Interval[]
/** A day that became easy because the rider was too tired: the day, its workout, when that was said, and where the workout went. `by` is 'answer' when it followed from the questions on the morning of the workout. */
export interface Press { date: string; workout: string; pressed: string; to: string | null; hours: number | null; by: 'rider' | 'answer' }
/** What the rider said after a workout, kept by ride. */
export interface Said { date: string; effort?: number; why?: 'tooHard' | 'other'; skip?: boolean }
/** What the plan asked for on a day. `watts` is null for a workout by feel. `waits` means that a workout by feel was put off to the next one. */
export interface Asked { workout: Interval; watts: number | null; blocks: number; waits: boolean }
export interface Kept {
  training: Training
  /** A choice or shorter time for this date only. */
  picks: Record<string, Interval>; minutes: Record<string, number>
  week: UsualWeek | null; /** Hard days a week the rider chose, or null to follow the suggestion. */ most: number | null
  moves?: Placements
  marks: Record<string, EventInfo & { what: Marked; hours: number | null; /** A main race, with shorter days before it. */ main: boolean }>
  /** The day the rider said they had recovered. */ well: string; zwift: number; tired: Press[]; answers: Answer[]; /** The last morning the questions were skipped. */ skipped: string
  said: Record<string, Said>; asked: Record<string, Asked>; easier: EasierAnswer[]; /** One hard day added by the rider. */ extra: { date: string; workout: Interval } | null
  /** The first workout of each three-week turn is ridden by feel. */ byFeel: boolean; /** Days on which the rider chose a set target instead. */ set: string[]
}
export const LIMITS = { day: [0.5, 24], total: [0.5, 100], longest: [0.5, 24], race: [0.25, 24], zwift: [50, 600] } as const
/** Marks and answers are kept this many days. */
export const KEEP = 28

const key = () => `develo.plan.${state.source.id}`, within = (v: unknown, a: number, b: number): v is number => typeof v === 'number' && v >= a && v <= b, dated = (v: unknown): v is string => typeof v === 'string' && /^\d{4}-\d\d-\d\d$/.test(v) && Number.isFinite(dayOf(v))
const stored = () => { try { return localStorage.getItem(key()) } catch { return null } }
export const visited = () => stored() !== null
const suggestion = () => suggestWeek(loaded().rides, state.source.today)
const entries = (v: unknown) => Object.entries<any>(v && typeof v === 'object' && !Array.isArray(v) ? v : {}), many = (v: unknown): any[] => Array.isArray(v) ? v : [], whole = (v: unknown, a: number, b: number) => Number.isInteger(v) && within(v, a, b) ? v : undefined
function readWeek(w: any): UsualWeek | null {
  const ok = w && Array.isArray(w.hours) && w.hours.length === 7 && w.hours.every((v: unknown) => v === 0 || within(v, ...LIMITS.day)) && within(w.total, ...LIMITS.total) && within(w.longest, ...LIMITS.longest) && Array.isArray(w.hardDays)
  return ok ? { hours: [...w.hours], total: w.total, longest: w.longest, most: w.most, hardDays: DAYS.filter(d => w.hardDays.includes(d)) } : null
}
export function readKept(): Kept {
  let v: any = null; try { v = JSON.parse(stored() ?? 'null') } catch { /* a spoiled entry counts as none */ }
  return readChoices(v)
}
/** The choices as they are stored. Empty parts are left out by JSON, so a settings file compares well with what is stored. */
function written(k: Kept, perWeek: number | undefined) {
  const { most, zwift, training, picks, minutes, ...rest } = k
  // Omit empty optional fields so an existing settings file still round-trips exactly.
  const t = readTraining(training)
  return JSON.parse(JSON.stringify({
    ...rest, hard: { perWeek: most ?? perWeek, from: most === null ? 'suggested' : 'chosen' },
    zwift: Number.isFinite(zwift) ? zwift : null,
    training: JSON.stringify(t) === JSON.stringify(trainingDefaults()) ? undefined : t,
    picks: Object.keys(picks).length ? picks : undefined, minutes: Object.keys(minutes).length ? minutes : undefined
  }))
}
/** The plan choices in a settings file, with only the parts that make sense. */
export const cleanPlan = (v: unknown): object => written(readChoices(v), whole((v as any)?.hard?.perWeek, 0, 7))
/** An unsaved plan with no access to the active rider's choices. */
export const defaultPlan = () => readChoices(null)
function readChoices(v: any): Kept {
  const marks: Kept['marks'] = {}, week = readWeek(v?.week), count = (n: unknown) => whole(n, 0, 7) ?? null, said: Kept['said'] = {}, asked: Kept['asked'] = {}
  for (const [date, m] of entries(v?.marks)) if (dated(date) && MARKS.includes(m?.what)) marks[date] = { what: m.what, hours: within(m.hours, ...LIMITS.race) ? m.hours : null, main: m.what === 'race' && m.main === true, ...(m.what === 'race' && eventInfo(m)) }
  for (const [id, n] of entries(v?.said)) if (dated(n?.date) && id !== '__proto__') said[id] = { date: n.date, effort: whole(n.effort, 0, 10), why: n.why === 'tooHard' || n.why === 'other' ? n.why : undefined, skip: n.skip === true || undefined }
  for (const [date, a] of entries(v?.asked)) if (dated(date) && isInterval(a?.workout) && whole(a.blocks, 1, BLOCKS[a.workout as Interval])) asked[date] = { workout: a.workout, watts: within(a.watts, 1, 2000) ? a.watts : null, blocks: a.blocks, waits: a.waits === true }
  // Before the number had its own place it was kept with the week, where one unlike the suggestion must have been chosen.
  const old = v?.hard === undefined && week ? count(week.most) : null, most = v?.hard?.from === 'chosen' ? count(v.hard.perWeek) : old !== null && old !== suggestion().week.most ? old : null
  const tired = many(v?.tired).flatMap((t): Press[] => dated(t?.date) ? [{ date: t.date, workout: isInterval(t.workout) ? t.workout : '', pressed: dated(t.pressed) ? t.pressed : t.date, to: dated(t.to) ? t.to : null, hours: within(t.hours, 0.25, 24) ? t.hours : null, by: t.by === 'answer' ? 'answer' : 'rider' }] : []).filter((t, i, x) => x.findIndex(y => y.date === t.date) === i)
  // "Keep today easy" was an earlier name for the same thing.
  if (dated(v?.easy) && !tired.some(t => t.date === v.easy)) tired.push({ date: v.easy, workout: '', pressed: v.easy, to: null, hours: null, by: 'rider' })
  const answers = many(v?.answers).flatMap((a): Answer[] => dated(a?.date) ? [{ date: a.date, fatigue: whole(a.fatigue, 1, 7), soreness: whole(a.soreness, 1, 7), anyway: a.anyway === true || undefined }] : [])
  const easier = many(v?.easier).flatMap((a): EasierAnswer[] => dated(a?.week) && (a.answer === 'accepted' || a.answer === 'ignored') ? [{ week: a.week, answer: a.answer }] : [])
  const picks = Object.fromEntries(entries(v?.picks).filter(([date, type]) => dated(date) && isInterval(type)))
  const minutes = Object.fromEntries(entries(v?.minutes).filter(([date, n]) => dated(date) && whole(n, 25, 1440)))
  return { ...readPlacements(v?.moves), training: readTraining(v?.training), picks, minutes, week, most, marks, well: dated(v?.well) ? v.well : '', zwift: within(v?.zwift, ...LIMITS.zwift) ? v.zwift : NaN, tired, answers, skipped: dated(v?.skipped) ? v.skipped : '', said, asked, easier, extra: dated(v?.extra?.date) && isInterval(v.extra.workout) ? { date: v.extra.date, workout: v.extra.workout } : null, byFeel: v?.byFeel !== false, set: many(v?.set).filter(dated) }
}
/** False when this browser does not allow anything to be kept. */
export function saveKept(k: Kept): boolean {
  const from = dayOf(state.source.today) - KEEP, recent = (d: string) => dayOf(d) >= from, { plan, swaps, start, moved } = comingWeek(k)
  if (k.moves) {
    for (const date of Object.keys(k.moves)) if (!moved.includes(dayOf(date))) delete k.moves[date]
    if (!Object.keys(k.moves).length) delete k.moves
  }
  // A sickness stays until the rider has recovered.
  for (const [d, m] of Object.entries(k.marks)) if (!recent(d) && !(m.what === 'ill' && d >= k.well)) delete k.marks[d]
  for (const [id, n] of Object.entries(k.said)) if (!recent(n.date)) delete k.said[id]
  // Match the lookback in sessionsOf. Otherwise three of four intervals can
  // turn into a successful 3 x 12 when a prescription expires.
  for (const date of Object.keys(k.asked)) if (dayOf(date) < dayOf(state.source.today) - 365) delete k.asked[date]
  for (const part of [k.picks, k.minutes]) for (const date of Object.keys(part)) if (dayOf(date) < start) delete part[date]
  k.answers = k.answers.filter(a => recent(a.date)); k.easier = k.easier.filter(a => recent(a.week)); k.set = k.set.filter(recent); if (k.extra && !recent(k.extra.date)) k.extra = null
  k.tired = k.tired.filter(t => recent(t.date)).map(t => { const s = dayOf(t.date) >= start ? swaps.find(v => v.from === dayOf(t.date)) : null; return dayOf(t.date) < start ? t : !s ? { ...t, to: null, hours: null } : { ...t, workout: s.workout, to: s.to === null ? null : isoOf(s.to), hours: plan.find(d => d.date === s.to)?.usualHours ?? null } })
  try { localStorage.setItem(key(), JSON.stringify(written(k, suggestion().week.most))); return true } catch { return false }
}

export interface Coming {
  ftp: number
  records: WorkoutRecords; options: Record<number, Recommendation>; power: Physiology; matched: RideSummary[]
  today: number; start: number; rode: boolean; days: Done[]; done: Done[]; suggested: ReturnType<typeof suggestWeek>
  /** The rider's own week. `most` is their number, or the suggested one. */ week: UsualWeek; /** The week the rules worked with, which can hold an added hard day. */ used: UsualWeek
  moved: number[]; marks: Mark[]; plan: AdaptedDay[]; sickFrom: number | null; /** Workouts put off because the rider was too tired. */ swaps: Swap[]
  ready: Readiness; easier: EasierWeek; limit: HardLimit; taper: ReturnType<typeof taper>; /** Monday of a week with a hard day added by the rider, when it fits. */ extra: number | null
  history: Record<Interval, GoalSession[]>; goals: Record<Interval, Goal>; /** Days with a workout by feel. */ feel: number[]; /** Days on which a workout by feel would come, but a set target was chosen or the rider is tired. */ set: number[]
}
const byType = <T>(f: (t: Interval) => T) => Object.fromEntries(TYPES.map(t => [t, f(t)])) as Record<Interval, T>
/** What the rider said and what the plan asked for, put together for each ride. */
function notesOf(k: Kept, rides: RideSummary[], today: string): Record<string, Note> {
  return Object.fromEntries(rides.map(ride => {
    const mine = k.asked[ride.date], answer = k.said[ride.id]
    const s = answer?.date === ride.date && !answer.skip && dayOf(ride.date) >= dayOf(today) - KEEP ? answer : undefined
    return [ride.id, { effort: s?.effort, why: s?.why, ...(mine ? { planned: mine.blocks, target: mine.watts ?? undefined, feel: mine.watts === null, waits: mine.waits } : {}) }]
  }))
}

// Only use a prescription once, and only with a matching recording. A shorter ride
// can otherwise look exactly like a different, completed workout.
function matchedRides(rides: RideSummary[], k: Kept, today: string) {
  const observed = rides.filter(r => r.date <= today && intervalRide(r))
  const seen = new Set<string>(), ambiguous = new Set<string>()
  for (const r of observed) { if (seen.has(r.date)) ambiguous.add(r.date); seen.add(r.date) }
  return observed.filter(r => {
    if (!r.facts?.workout) return false
    const asked = k.asked[r.date], type = workoutId(r.facts.workout)
    return type && inSetting(r, k.training) && !ambiguous.has(r.date) && (!asked || asked.workout === type)
  })
}

/** The next seven days. They start tomorrow when the rider has already ridden today. */
export function comingWeek(k: Kept, rides: RideSummary[] = loaded().rides, context: { today: string; ftp: number } = state.source): Coming {
  const iso = context.today, suggested = suggestWeek(rides, iso), today = dayOf(iso), days = daysRidden(rides), rode = days.some(d => d.date === today), start = rode ? today + 1 : today, done = days.filter(d => d.date < start)
  const chosen = k.most !== null, week: UsualWeek = { ...(k.week ?? suggested.week), most: chosen ? Math.min(HARD.most, Math.max(1, k.most!)) : suggested.week.most }, marks = Object.entries(k.marks).map(([d, m]): Mark => ({ date: dayOf(d), what: m.what, hours: m.hours, ...(m.name && { name: m.name }) }))
  const matched = matchedRides(rides, k, iso), notes = notesOf(k, matched, iso)
  const power = riderPower(rides, k.training, iso)
  // Only the rider's own answers are used. Heart rate and its variability added more false alarms than help in the simulation.
  const presses = k.tired.filter(t => t.by === 'rider').map(t => ({ date: t.date, session: t.workout })), ready = readiness([], k.answers, iso, { presses }), history = byType(t => goalHistory(matched, t, iso, notes))
  const race = taper(Object.keys(k.marks).filter(d => k.marks[d]!.main), isoOf(start)), easier = easierWeek(days, marks, k.easier, iso, week.total, { tapering: race.days.some(d => mondayBefore(d.date) === mondayBefore(today)), ready, presses })
  const hours = [...week.hours]
  for (let d = start; d < start + 7; d++) hours[dowOf(d)] = Math.min(hours[dowOf(d)]!, (k.minutes[isoOf(d)] ?? Infinity) / 60)
  const minimumHard = minimumHours(allowed(k.training, history))
  const limit = steadyLimit(hardDayLimit(days, { days: week.most, chosen }, ready, iso, easier.state === 'accepted', history), suggested.week.most), used = weekFor({ ...week, hours, minimumHard }, limit), wanted = !chosen && easier.state !== 'accepted' && k.extra && dayOf(k.extra.date) >= start ? { date: dayOf(k.extra.date), workout: k.extra.workout } : null
  const well = k.well ? dayOf(k.well) : null, easy = easyDays(ready)
  const placed = placements(k.moves, start, used, date => !!k.marks[isoOf(date)] || easy.includes(date) ||
    well !== null && date < well + 2 || k.tired.some(t => t.date === isoOf(date) || t.to === isoOf(date)) || k.extra?.date === isoOf(date))
  const pins = placed?.pins ?? []
  // The scheduler uses the new dates. Adaptation and the final safety check see only the
  // original marks, so a move can never exempt a workout from recovery or taper rules.
  const P = planForRider(start, used, [...marks, ...pins], done, { well, tired: k.tired.map(t => ({ date: dayOf(t.date), workout: t.workout, to: t.to ? dayOf(t.to) : null, hours: t.hours })), extra: wanted }), extra = wanted && P.plan.some(d => d.date === wanted.date && d.kind === 'hard') ? mondayBefore(wanted.date) : null
  const plan = adjustPlan(P.plan, marks, done, week.total, { ready, limit, easier, taper: race.days, extra }), swaps = P.swaps.map(s => s.to !== null && plan.some(d => d.date === s.to && d.kind !== 'hard') && !P.swaps.some(v => v.from === s.to) ? { ...s, to: null } : s)
  const excluded = new Set(k.tired.map(t => t.date))
  const records = byType(id => workoutRecord(id, history[id], today, excluded))
  const options = selectWorkouts(plan, k.training, { ...placed?.picks, ...k.picks }, history, done, swaps, week.total, records)
  if (pins.length && (pins.some(p => {
    const day = plan[p.date - start]!
    return p.what === 'hardHere' ? day.kind !== 'hard' || P.sickFrom !== null && day.date >= P.sickFrom
      : p.what === 'easyHere' ? day.kind !== 'easy' : day.kind !== 'rest'
  }) || planFaults(plan, start, used, marks, done).length)) return comingWeek({ ...k, moves: undefined }, rides, context)
  for (const swap of swaps) if (swap.to !== null && !plan.some(d => d.date === swap.to && d.kind === 'hard') && !swaps.some(s => s.from === swap.to)) swap.to = null
  // The first workout of each type in a three-week turn is ridden by feel, unless the rider is tired that day, a main race is near, or they chose a set target.
  const goals = byType(t => nextGoal(t, history[t], ready, iso, context.ftp, presses, power)), feel: number[] = [], set: number[] = []
  if (k.byFeel) plan.forEach((d, i) => {
    if (d.kind !== 'hard' || !isInterval(d.session) || !LIBRARY[d.session].increment || d.blocks !== null || !feelDue(history[d.session], d.date, presses) || plan.slice(0, i).some(v => v.session === d.session && turnOf(v.date) === turnOf(d.date) && !(set.includes(v.date) && v.date === today && ready.state === 'easy'))) return
    (k.set.includes(isoOf(d.date)) || d.date === today && ready.state === 'easy' ? set : feel).push(d.date)
  })
  return { ftp: context.ftp, moved: pins.map(p => p.date), records, options, power, matched, today, start, rode, days, done, suggested, week, used, marks, plan, sickFrom: P.sickFrom, swaps, ready, easier, limit, taper: race, extra, history, goals, feel, set }
}

/** The choices after "Too tired" on one day. */
export const pressTired = (k: Kept, date: string, by: Press['by'] = 'rider'): Kept => {
  const workout = comingWeek(k).plan.find(d => d.date === dayOf(date) && d.kind === 'hard')?.session ?? ''
  return { ...k, tired: [...k.tired.filter(t => t.date !== date), { date, workout, pressed: state.source.today, to: null, hours: null, by }] }
}
/** Takes one press back, and any later ones for the same workout, so the plan is as it was before. */
export function undoTired(k: Kept, date: string) {
  for (let d: string | null = date; d;) { const t: Press | undefined = k.tired.find(v => v.date === d); k.tired = k.tired.filter(v => v !== t); d = t?.to ?? null }
}

// ---- questions to the rider, all optional ----
/** Today is a hard day, and the rider has not answered, skipped, or said they are too tired. */
export const askMorning = (k: Kept, c: Coming) => c.start === c.today && c.plan[0]!.kind === 'hard' && k.skipped !== isoOf(c.today) && !k.answers.some(a => a.date === isoOf(c.today)) && !k.tired.some(t => t.date === isoOf(c.today))
/** The choices after an answer on the morning of a hard day. When it says easy, the workout moves as it does for "Too tired". */
export function answer(k: Kept, fatigue: number | undefined, soreness: number | undefined): Kept {
  const date = state.source.today, next: Kept = { ...k, answers: [...k.answers.filter(a => a.date !== date), { date, fatigue, soreness }] }, c = comingWeek(next)
  return c.ready.state === 'easy' && c.start === c.today && c.plan[0]!.kind === 'hard' ? pressTired(next, date, 'answer') : next
}
/** Rides the workout on a day the answers suggest an easy ride. */
export function rideAnyway(k: Kept) { const date = state.source.today; undoTired(k, date); k.answers = k.answers.map(a => a.date === date ? { ...a, anyway: true } : a) }
export function changeAnswer(k: Kept) { const date = state.source.today; if (k.tired.some(t => t.date === date && t.by === 'answer')) undoTired(k, date); k.answers = k.answers.filter(a => a.date !== date) }
/** The last workout within three days that the rider has not rated or skipped. `cut` means that some of it was not done. */
export function askAfter(k: Kept, c: Coming): { ride: RideSummary; type: Interval; cut: boolean } | null {
  const all = TYPES.flatMap(type => sessionsOf(c.matched, type, state.source.today).map(s => ({ type, ride: s.ride }))).sort((a, b) => b.ride.date.localeCompare(a.ride.date)), x = all[0]
  if (!x || dayOf(x.ride.date) < c.today - 3 || k.said[x.ride.id]?.date === x.ride.date) return null
  return { ...x, cut: !finished(c.history[x.type].findLast(s => s.date === x.ride.date)!) }
}
/** Keeps what today's plan asks for, so that the ride can be compared with it. True when something new was kept. */
export function noteAsked(k: Kept, c: Coming): boolean {
  if (c.start !== c.today) return false
  return rememberWorkout(k, c, c.plan[0]!)
}
/** Retain the format and block count for a future export, too. */
export function rememberWorkout(k: Kept, c: Coming, d: AdaptedDay): boolean {
  if (d.kind !== 'hard' || !isInterval(d.session)) {
    if (!k.asked[isoOf(d.date)]) return false
    delete k.asked[isoOf(d.date)]
    return true
  }
  const w = workoutOn(d, c), now: Asked = { workout: d.session, watts: w.feel ? null : w.watts, blocks: d.blocks ?? BLOCKS[d.session], waits: c.set.includes(d.date) && !k.set.includes(isoOf(d.date)) }, date = isoOf(d.date)
  if (JSON.stringify(k.asked[date]) === JSON.stringify(now)) return false
  k.asked[date] = now; return true
}
/** The day a third hard workout would fit this week, when the rules leave that choice to the rider. */
export function extraOffer(k: Kept, c: Coming): Kept['extra'] {
  if (!c.limit.optional || c.extra !== null || c.easier.state === 'accepted' || c.easier.state === 'suggested' || c.sickFrom !== null) return null
  const hard = c.plan.filter(d => d.kind === 'hard' || d.kind === 'race').map(d => d.date), monday = mondayBefore(c.today)
  if (new Set([...c.done.filter(d => d.hard && d.date >= monday).map(d => d.date), ...hard.filter(d => d < monday + 7)]).size !== HARD.usual) return null
  const typed = [...c.done.filter(d => d.date >= monday).map(d => d.type), ...c.plan.filter(d => d.date < monday + 7).map(d => d.session)]
  for (const d of c.plan) if (d.kind === 'easy' && d.date < monday + 7) {
    const extra = { date: isoOf(d.date), workout: typed.includes('3 x 15') ? stretchOf(d.date) : '3 x 15' as Interval }, then = comingWeek({ ...k, extra })
    if (then.extra !== null && then.plan.some(x => x.date === d.date && x.kind === 'hard') && hard.every(v => then.plan.some(x => x.date === v && x.session === c.plan.find(y => y.date === v)!.session)) && !planFaults(then.plan, c.start, then.used, c.marks, c.done).length) return { ...extra, workout: then.plan.find(x => x.date === d.date)!.session as Interval }
  }
  return null
}

export interface Target { type: Interval; watts: number; goal: Goal; from: ReturnType<typeof sessionsOf>[number] | undefined }
/** The next target of one type. All targets come from here. */
export const targetOf = (type: Interval, c = comingWeek(readKept())): Target => ({ type, watts: c.goals[type].watts, goal: c.goals[type], from: last(sessionsOf(c.matched, type, isoOf(c.today))) })

/** One day with its workout. `watts` is NaN for a day without a target, and `hours` comes from the same steps as the export. For a workout by feel, the power in `steps` is only a guide. */
export interface Workout { day: PlanDay; title: string; target: Target | null; watts: number; /** Power to expect in a workout by feel: the last average, or a share of threshold. */ guide: number; feel: boolean; blocks: number; hours: number; steps: Step[] }
export function workoutOn(d: PlanDay & { blocks?: number | null }, c = comingWeek(readKept())): Workout {
  const type = d.kind === 'hard' && isInterval(d.session) ? d.session : null, target = type ? targetOf(type, c) : null, feel = !!type && (LIBRARY[type].sprint || c.feel.includes(d.date)), blocks = type ? d.blocks ?? BLOCKS[type] : 0, guide = target ? target.goal.from?.watts ?? target.watts : NaN
  const steps = d.kind === 'hard' || d.kind === 'easy' ? workoutSteps(d.session, feel ? guide : target?.watts ?? NaN, d.hours, c.ftp, { blocks: blocks || undefined, feel, power: c.power }) : []
  return { day: d, title: type ? `${titleOf(type, blocks)}${feel ? ' by feel' : ''}` : d.session === 'Easy' ? 'Easy ride' : d.session, target, watts: feel ? NaN : target?.watts ?? NaN, guide, feel, blocks, hours: steps.length ? sum(steps.map(s => s.secs)) / 3600 : d.hours, steps }
}
/** The displayed target for hard starts and surges is a mean across the work. */
export function averagePower(steps: Step[]) {
  const first = steps.find(s => s.hard)
  return !!first && steps.some(s => s.hard && s.watts !== first.watts)
}
export { TAPER }
