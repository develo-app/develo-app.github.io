// The rider's saved choices for the plan, the seven days that follow from them, and the target watts. The Plan page and the
// next workout on the Now page both start here, so they always agree.
import { eventInfo, placements, readPlacements, type EventInfo, type Placements } from '../calc/calendar.ts'
import { adjustPlan, PRIORITIES, easyDays, BLOCKS, easierWeek, feelDue, finished, goalHistory, HARD, hardDayLimit, nextGoal, readiness, steadyLimit, TAPER, taper, weekFor, type AdaptedDay, type Answer, type EasierAnswer, type EasierWeek, type Goal, type GoalSession, type HardLimit, type Note, type Priority, type Readiness } from '../calc/adapt.ts'
import { ruledOut, withAsked, type Prescribed } from '../calc/asked.ts'
import type { RideSummary } from '../calc/evaluate.ts'
import { intervalRide } from '../calc/interval-tags.ts'
import { LIBRARY, minSeconds, type Physiology } from '../calc/library.ts'
import { buildUp, levelOf, restedSince, scaleWeek, type BuildUp, type Pace, type Rested, type Target as VolumeTarget } from '../calc/buildup.ts'
import { longRides, withLongRide } from '../calc/event-rides.ts'
import { drift, type Drift } from '../calc/drift.ts'
import { asPlanned, carriedGoal, isSteady } from '../calc/progression.ts'
import { RETURN, returning, type Returning } from '../calc/returning.ts'
import { allowed, inSetting, minimumHours, readTraining, riderPower, selectWorkouts, trainingDefaults, workoutRecord, type Recommendation, type Training, type WorkoutRecords } from '../calc/training.ts'
import { workoutId } from '../calc/workouts.ts'
import { DAYS, dayOf, daysRidden, ENOUGH, dowOf, isInterval, isoOf, last, mondayBefore, planFaults, planForRider, sessionsOf, STEP, stretchOf, suggestWeek, thresholdSure, titleOf, turnOf, workoutSteps, type Done, type Interval, type Mark, type PlanDay, type Step, type Swap, type UsualWeek } from '../calc/plan.ts'
import { sum } from '../calc/stats.ts'
import { forCopies } from './same-ride.ts'
import { riderSettings } from './settings.ts'
import { loaded, state } from './state.ts'

export type Marked = 'race' | 'off' | 'limited' | 'ill'
const MARKS: string[] = ['race', 'off', 'limited', 'ill'] satisfies Marked[], TYPES = Object.keys(STEP) as Interval[]
/** A day that became easy because the rider was too tired: the day, its workout, when that was said, and where the workout went. `by` is 'answer' when it followed from the questions on the morning of the workout. */
export interface Press { date: string; workout: string; pressed: string; to: string | null; hours: number | null; by: 'rider' | 'answer' }
/** What the rider said after a workout, kept by ride. */
export interface Said { date: string; effort?: number; why?: 'tooHard' | 'other'; skip?: boolean }
/** What the plan asked for on a day. `watts` is null for a workout by feel. `waits` means that a workout by feel was put off to the next one. */
export interface Asked { workout: Interval; watts: number | null; blocks: number; waits: boolean; /** Kept on an earlier day, so the plan may have changed before the ride. */ ahead?: boolean }
/** What the rider said about a planned workout that could not be found in the recording. */
export type Did = 'all' | 'part' | 'other'
/** The week the first suggestion gave, and the day it was set or last confirmed. */
export interface Base { week: UsualWeek; on: string }
export interface Kept {
  training: Training
  /** A choice or shorter time for this date only. */
  picks: Record<string, Interval>; minutes: Record<string, number>
  /** Kept so that missed rides do not lower the plan. The rider's own `week` comes first. */ base: Base | null
  /** Returns after a break the rider chose to skip. */ skipReturn: string[]; /** The rider said they are used to intervals. */ knows: boolean
  /** Weekly hours to build up to. */ target: VolumeTarget | null; /** How the last sickness was. */ illness: 'mild' | 'strong' | null; /** The answer to the question about a high heart rate, and the day it was given. */ strain: { on: string; why: Strain } | null
  week: UsualWeek | null; /** Hard days a week the rider chose, or null to follow the suggestion. */ most: number | null
  moves?: Placements
  marks: Record<string, EventInfo & { what: Marked; hours: number | null; /** How much a race matters: A has a full taper, B a smaller one, and C none. */ priority?: Priority }>
  /** The day the rider said they had recovered. */ well: string; zwift: number; tired: Press[]; answers: Answer[]; /** The last morning the questions were skipped. */ skipped: string
  said: Record<string, Said>; asked: Record<string, Asked>; /** By date. */ did: Record<string, Did>; easier: EasierAnswer[]; /** One hard day added by the rider. */ extra: { date: string; workout: Interval } | null
  /** The first workout of each three-week turn is ridden by feel. */ byFeel: boolean; /** Days on which the rider chose a set target instead. */ set: string[]; /** Usual race days on which the rider said there is no race. */ noRace: string[]
}
export type Strain = 'tired' | 'other'
const STRAINS: unknown[] = ['tired', 'other'] satisfies Strain[], PACE: unknown[] = ['gentle', 'quick'] satisfies Pace[]
export const LIMITS = { day: [0.5, 24], total: [0.5, 100], longest: [0.5, 24], race: [0.25, 24], zwift: [50, 600] } as const
/** Marks and answers are kept this many days. */
export const KEEP = 28

const key = () => `develo.plan.${state.source.id}`, within = (v: unknown, a: number, b: number): v is number => typeof v === 'number' && v >= a && v <= b, dated = (v: unknown): v is string => typeof v === 'string' && /^\d{4}-\d\d-\d\d$/.test(v) && Number.isFinite(dayOf(v))
const stored = () => { try { return localStorage.getItem(key()) } catch { return null } }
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
  const { most, zwift, training, picks, minutes, did, base, skipReturn, knows, noRace, target, illness, strain, ...rest } = k
  // Omit empty optional fields so an existing settings file still round-trips exactly.
  const t = readTraining(training)
  return JSON.parse(JSON.stringify({
    ...rest, hard: { perWeek: most ?? perWeek, from: most === null ? 'suggested' : 'chosen' },
    zwift: Number.isFinite(zwift) ? zwift : null,
    training: JSON.stringify(t) === JSON.stringify(trainingDefaults()) ? undefined : t,
    picks: Object.keys(picks).length ? picks : undefined, minutes: Object.keys(minutes).length ? minutes : undefined,
    did: Object.keys(did).length ? did : undefined, base: base ?? undefined, skipReturn: skipReturn.length ? skipReturn : undefined, knows: knows || undefined, noRace: noRace.length ? noRace : undefined,
    target: target ?? undefined, illness: illness ?? undefined, strain: strain ?? undefined
  }))
}
/** The plan choices in a settings file, with only the parts that make sense. */
export const cleanPlan = (v: unknown): object => written(readChoices(v), whole((v as any)?.hard?.perWeek, 0, 7))
/** An unsaved plan with no access to the active rider's choices. */
export const defaultPlan = () => readChoices(null)
/** Before there were three kinds, an event was either a main one or not. */
const readPriority = (m: any): Priority => PRIORITIES.includes(m.priority) ? m.priority : m.main === true ? 'A' : 'C'
function readChoices(v: any): Kept {
  const marks: Kept['marks'] = {}, week = readWeek(v?.week), count = (n: unknown) => whole(n, 0, 7) ?? null, said: Kept['said'] = {}, asked: Kept['asked'] = {}
  for (const [date, m] of entries(v?.marks)) if (dated(date) && MARKS.includes(m?.what)) marks[date] = { what: m.what, hours: within(m.hours, ...LIMITS.race) ? m.hours : null, ...(m.what === 'race' && { priority: readPriority(m), ...eventInfo(m) }) }
  for (const [id, n] of entries(v?.said)) if (dated(n?.date) && id !== '__proto__') said[id] = { date: n.date, effort: whole(n.effort, 0, 10), why: n.why === 'tooHard' || n.why === 'other' ? n.why : undefined, skip: n.skip === true || undefined }
  for (const [date, a] of entries(v?.asked)) if (dated(date) && isInterval(a?.workout) && whole(a.blocks, 1, BLOCKS[a.workout as Interval])) asked[date] = { workout: a.workout, watts: within(a.watts, 1, 2000) ? a.watts : null, blocks: a.blocks, waits: a.waits === true, ...(a.ahead === true ? { ahead: true } : {}) }
  const did = Object.fromEntries(entries(v?.did).filter(([date, d]) => dated(date) && ['all', 'part', 'other'].includes(d))) as Kept['did'], first = readWeek(v?.base?.week)
  // Before the number had its own place it was kept with the week, where one unlike the suggestion must have been chosen.
  const old = v?.hard === undefined && week ? count(week.most) : null, most = v?.hard?.from === 'chosen' ? count(v.hard.perWeek) : old !== null && old !== suggestion().week.most ? old : null
  const tired = many(v?.tired).flatMap((t): Press[] => dated(t?.date) ? [{ date: t.date, workout: isInterval(t.workout) ? t.workout : '', pressed: dated(t.pressed) ? t.pressed : t.date, to: dated(t.to) ? t.to : null, hours: within(t.hours, 0.25, 24) ? t.hours : null, by: t.by === 'answer' ? 'answer' : 'rider' }] : []).filter((t, i, x) => x.findIndex(y => y.date === t.date) === i)
  // "Keep today easy" was an earlier name for the same thing.
  if (dated(v?.easy) && !tired.some(t => t.date === v.easy)) tired.push({ date: v.easy, workout: '', pressed: v.easy, to: null, hours: null, by: 'rider' })
  const answers = many(v?.answers).flatMap((a): Answer[] => dated(a?.date) ? [{ date: a.date, fatigue: whole(a.fatigue, 1, 7), soreness: whole(a.soreness, 1, 7), anyway: a.anyway === true || undefined }] : [])
  const easier = many(v?.easier).flatMap((a): EasierAnswer[] => dated(a?.week) && (a.answer === 'accepted' || a.answer === 'ignored') ? [{ week: a.week, answer: a.answer }] : [])
  const picks = Object.fromEntries(entries(v?.picks).filter(([date, type]) => dated(date) && isInterval(type)))
  const minutes = Object.fromEntries(entries(v?.minutes).filter(([date, n]) => dated(date) && whole(n, 25, 1440)))
  return { ...readPlacements(v?.moves), training: readTraining(v?.training), did, base: first && dated(v.base.on) ? { week: first, on: v.base.on } : null, skipReturn: many(v?.skipReturn).filter((x): x is string => typeof x === 'string' && /^(break|sick|race|strain):\d{4}-\d\d-\d\d$/.test(x)), knows: v?.knows === true, target: within(v?.target?.hours, ...LIMITS.total) ? { hours: v.target.hours, pace: PACE.includes(v.target.pace) ? v.target.pace : null } : null, illness: v?.illness === 'mild' || v?.illness === 'strong' ? v.illness : null, strain: dated(v?.strain?.on) && STRAINS.includes(v.strain.why) ? { on: v.strain.on, why: v.strain.why } : null, picks, minutes, week, most, marks, well: dated(v?.well) ? v.well : '', zwift: within(v?.zwift, ...LIMITS.zwift) ? v.zwift : NaN, tired, answers, skipped: dated(v?.skipped) ? v.skipped : '', said, asked, easier, extra: dated(v?.extra?.date) && isInterval(v.extra.workout) ? { date: v.extra.date, workout: v.extra.workout } : null, byFeel: v?.byFeel !== false, set: many(v?.set).filter(dated), noRace: many(v?.noRace).filter(dated) }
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
  k.said = forCopies(k.said, (s, date) => ({ ...s, date }))
  // Match the lookback in sessionsOf. Otherwise three of four intervals can
  // turn into a successful 3 x 12 when a prescription expires.
  for (const part of [k.asked, k.did]) for (const date of Object.keys(part)) if (dayOf(date) < dayOf(state.source.today) - 365) delete part[date]
  k.skipReturn = k.skipReturn.slice(-6)
  for (const part of [k.picks, k.minutes]) for (const date of Object.keys(part)) if (dayOf(date) < start) delete part[date]
  k.answers = k.answers.filter(a => recent(a.date)); k.easier = k.easier.filter(a => recent(a.week)); k.set = k.set.filter(recent); k.noRace = k.noRace.filter(recent); if (k.extra && !recent(k.extra.date)) k.extra = null
  k.tired = k.tired.filter(t => recent(t.date)).map(t => { const s = dayOf(t.date) >= start ? swaps.find(v => v.from === dayOf(t.date)) : null; return dayOf(t.date) < start ? t : !s ? { ...t, to: null, hours: null } : { ...t, workout: s.workout, to: s.to === null ? null : isoOf(s.to), hours: plan.find(d => d.date === s.to)?.usualHours ?? null } })
  try { localStorage.setItem(key(), JSON.stringify(written(k, suggestion().week.most))); return true } catch { return false }
}

export interface Coming {
  /** Nothing gives an FTP yet, so workouts have no watts. */ noPower: boolean; /** Planned workouts that could not be found in the recording. */ unsure: Unsure[]; /** Easier days after a break, being sick, or a main race. */ back: Returning | null; /** The plan is easy until the rider says whether they are used to intervals. */ askFirst: boolean
  ftp: number
  records: WorkoutRecords; options: Record<number, Recommendation>; power: Physiology; matched: RideSummary[]
  today: number; start: number; rode: boolean; days: Done[]; done: Done[]; suggested: ReturnType<typeof suggestWeek>
  /** The rider's own week, before any build-up. */ usual: UsualWeek; /** The steps to the weekly hours the rider wants. */ build: BuildUp | null; /** Heart rate at the same power over the last rides, when it says something. */ drift: Drift | null; /** Lower targets after time off, until the next workout. */ rested: Rested | null
  /** The week the plan is made for. `most` is the rider's number, or the suggested one. */ week: UsualWeek; /** The week the rules worked with, which can hold an added hard day. */ used: UsualWeek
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
    return type && inSetting(r, k.training) && !ambiguous.has(r.date) && k.did[r.date] !== 'other' && (!asked || asked.workout === type || asked.ahead)
  })
}

/** Rides with the planned workout filled in where the plan asked for one and the general search found none. */
function withPlanned(rides: RideSummary[], k: Kept, today: string, ftp: number) {
  return rides.map(r => { const p = k.asked[r.date]; return p && r.date <= today && k.did[r.date] !== 'other' ? withAsked(r, p, r.ftp > 0 ? r.ftp : ftp) : r })
}
export interface Unsure { date: string; ride: RideSummary; asked: Prescribed }
/** Days on which a workout was planned and a ride of like length was recorded, but the workout was not found. The day counts as hard until the rider says
    otherwise, so that the same workout is not planned again the next day. Power that is clearly too low for the workout settles it without a question. */
function plannedDays(days: Done[], rides: RideSummary[], k: Kept, today: string, ftp: number) {
  const unsure: Unsure[] = []
  const known = days.map(d => {
    const date = isoOf(d.date), p = k.asked[date], said = k.did[date]; if (!p || date > today || d.type || said === 'other') return d
    const x = rides.filter(r => r.date === date && !r.commute), ride = x.reduce((a, r) => r.minutes > a.minutes ? r : a, x[0]!)
    if (!said) {
      if (ride.minutes * 60 < SAME_LENGTH * minSeconds(p.workout, Math.min(p.blocks, 2)) || ride.facts && ruledOut(ride.facts, p, ride.ftp > 0 ? ride.ftp : ftp)) return d
      unsure.push({ date, ride, asked: p })
    }
    return { ...d, hard: true, type: p.workout }
  })
  return { days: known, unsure }
}
/** Share of the shortest version of a workout that a ride must last to be taken for it. */
const SAME_LENGTH = 0.8

/** The next event the rider wants the long ride to grow for. */
export function eventToward(k: Kept, start: number): { date: number; hours: number; priority: Priority } | null {
  const next = Object.entries(k.marks).filter(([d, m]) => m.what === 'race' && m.build && m.hours && dayOf(d) >= start).sort(([a], [b]) => a.localeCompare(b))[0]
  return next ? { date: dayOf(next[0]), hours: next[1].hours!, priority: next[1].priority ?? 'C' } : null
}

/** The next seven days. They start tomorrow when the rider has already ridden today. */
export function comingWeek(k: Kept, recorded: RideSummary[] = loaded().rides, context: { today: string; ftp: number; guess?: boolean; own?: boolean; id?: string; /** A usual week worked out before. */ suggested?: ReturnType<typeof suggestWeek> } = state.source): Coming {
  const rides = withPlanned(recorded, k, context.today, context.ftp), entered = !!context.id && !!riderSettings(context.id).threshold
  const iso = context.today, today = dayOf(iso), { days, unsure } = plannedDays(daysRidden(rides, entered || thresholdSure(rides, iso)), rides, k, iso, context.ftp), rode = days.some(d => d.date === today), start = rode ? today + 1 : today, done = days.filter(d => d.date < start)
  // After a long break the last eight weeks are empty, so the weeks before it show what is usual.
  const lastRide = done.reduce((a, d) => Math.max(a, d.date), -Infinity), recent = context.suggested ?? suggestWeek(rides, iso, days), before = recent.general && today - lastRide > 7 && today - lastRide <= 26 * 7 ? suggestWeek(rides, isoOf(mondayBefore(lastRide) + 7), days) : recent, suggested = before.general ? recent : before
  const chosen = k.most !== null, usual = k.base?.week ?? suggested.week, ownWeek: UsualWeek = { ...(k.week ?? usual), most: chosen ? Math.min(HARD.most, Math.max(0, k.most!)) : usual.most }, marks = Object.entries(k.marks).map(([d, m]): Mark => ({ date: dayOf(d), what: m.what, hours: m.hours, ...(m.name && { name: m.name }) }))
  const matched = matchedRides(rides, k, iso), notes = notesOf(k, matched, iso)
  const power = riderPower(rides, k.training, iso)
  // Only the rider's own answers are used. Heart rate and its variability added more false alarms than help in the simulation.
  const presses = k.tired.filter(t => t.by === 'rider').map(t => ({ date: t.date, session: t.workout })), ready = readiness([], k.answers, iso, { presses }), history = byType(t => goalHistory(matched, t, iso, notes))
  const racesOf = (p: Priority) => Object.keys(k.marks).filter(d => k.marks[d]!.what === 'race' && k.marks[d]!.priority === p), mainRaces = racesOf('A').map(dayOf), sickDays = marks.filter(m => m.what === 'ill').map(m => m.date).filter(d => k.well && d < dayOf(k.well))
  const rested = restedSince(days, start), seen = marks.some(m => m.what === 'ill' && !(k.well && m.date < dayOf(k.well))) || rested ? null : drift(rides, iso, { ftp: context.ftp })
  const on = k.strain?.why === 'tired' ? dayOf(k.strain.on) : NaN, since = today - on < RETURN.strain.most ? Array.from({ length: today - on }, (_, i) => on + 1 + i).map(d => ({ d, x: drift(rides, isoOf(d), { ftp: context.ftp, since: on - 1 }) })) : [], state = since.at(-1)?.x?.state
  const strain = Number.isFinite(on) ? { on, over: since.find(v => v.x?.state === 'normal')?.d ?? null, high: state === undefined ? null : state !== 'normal' } : null
  const causes = { mainRaces, important: racesOf('B').map(dayOf), skipped: k.skipReturn, sick: sickDays.length ? { from: Math.min(...sickDays), well: dayOf(k.well), how: k.illness } : null, strain }, back = returning(days, start, causes), easing = back && !back.skipped ? back.days : []
  // The steps to the hours the rider wants. In easier days after a break or being sick, the shares count from the hours before it.
  const eased = new Set(k.easier.filter(a => a.answer === 'accepted').map(a => mondayBefore(dayOf(a.week)))), away = easing.length && (back!.cause === 'break' || back!.cause === 'sick')
  const former = !k.target ? 0 : Math.min(k.target.hours, away ? Math.max(ownWeek.total, levelOf(days, back!.from - back!.size - 1)) : ownWeek.total)
  const ahead = !k.target || !away ? [] : (() => { const x = returning(days, start, causes, 42)!.days, out: number[] = []; for (let w = mondayBefore(start); ; w += 7) { const v = x.filter(d => d.date >= w && d.date < w + 7); if (!v.length) return out; out.push(former * (sum(v.map(d => d.share)) + 7 - v.length) / 7) } })()
  const build = k.target ? buildUp(days, start, k.target, { skip: eased, easier: ahead }) : null
  const lately = Math.max(0, ...rides.filter(r => !r.commute && dayOf(r.date) >= today - 30 && dayOf(r.date) < start).map(r => r.minutes / 60)), scaled = build ? scaleWeek(ownWeek, k.target!.hours, away ? former : build.now, away ? 0 : lately, build.pace) : ownWeek
  // The long ride grows toward one event, and not in days that are easier for another reason.
  const toward = eventToward(k, start), long = toward && !easing.length ? longRides(days, start, toward, build?.pace) : null, week = long ? withLongRide(scaled, start, long.path.filter(p => !eased.has(p.week))) : scaled
  const race = taper(racesOf('A'), isoOf(start), 7, racesOf('B')), easier = easierWeek(days, marks, k.easier, iso, week.total, { tapering: easing.length > 0 || race.days.some(d => mondayBefore(d.date) === mondayBefore(today)), ready, presses })
  const hours = [...week.hours]
  for (let d = start; d < start + 7; d++) hours[dowOf(d)] = Math.min(hours[dowOf(d)]!, (k.minutes[isoOf(d)] ?? Infinity) / 60)
  // Before a few weeks of rides are here, intervals wait until the rider says they are used to them.
  const askFirst = suggested.weeks < ENOUGH.weeks && k.training.experience === 'regular' && k.training.focus !== 'distance' && !k.knows && k.most === null && !k.week && !days.some(d => d.type || d.hard)
  const training: Training = askFirst ? { ...k.training, experience: 'new' } : k.training
  const minimumHard = minimumHours(allowed(training, history))
  const limit = steadyLimit(hardDayLimit(days, { days: week.most, chosen }, ready, iso, easier.state === 'accepted', history), usual.most), used = weekFor({ ...week, hours, minimumHard }, limit), wanted = !chosen && easier.state !== 'accepted' && k.extra && dayOf(k.extra.date) >= start ? { date: dayOf(k.extra.date), workout: k.extra.workout } : null
  const well = k.well ? dayOf(k.well) : null, easy = easyDays(ready)
  const placed = placements(k.moves, start, used, date => !!k.marks[isoOf(date)] || easy.includes(date) ||
    well !== null && date < well + 2 || easing.some(d => d.noHard && d.date === date) || k.tired.some(t => t.date === isoOf(date) || t.to === isoOf(date)) || k.extra?.date === isoOf(date))
  const pins = placed?.pins ?? []
  // The scheduler uses the new dates. Adaptation and the final safety check see only the
  // original marks, so a move can never exempt a workout from recovery or taper rules.
  // In a progression every threshold or sweet spot workout is the steady one the weekly rules know. selectWorkouts() finds its step.
  const builds = k.training.steady !== 'same' && !k.training.favorite, name = (w: string) => builds ? asPlanned(w)! : w, planned = done.map(d => ({ ...d, type: asPlanned(d.type) }))
  const P = planForRider(start, used, [...marks, ...pins.map(p => p.name ? { ...p, name: name(p.name) } : p)], planned, { well, calm: easing.filter(d => d.noHard).map(d => d.date), tired: k.tired.map(t => ({ date: dayOf(t.date), workout: name(t.workout), to: t.to ? dayOf(t.to) : null, hours: t.hours })), extra: wanted }), extra = wanted && P.plan.some(d => d.date === wanted.date && d.kind === 'hard') ? mondayBefore(wanted.date) : null
  const plan = adjustPlan(P.plan, marks, done, week.total, { ready, limit, easier, taper: race.days, extra, back: easing }), swaps = P.swaps.map(s => s.to !== null && plan.some(d => d.date === s.to && d.kind !== 'hard') && !P.swaps.some(v => v.from === s.to) ? { ...s, to: null } : s)
  const excluded = new Set(k.tired.map(t => t.date))
  const records = byType(id => workoutRecord(id, history[id], today, excluded))
  const options = selectWorkouts(plan, training, { ...placed?.picks, ...k.picks }, history, done, swaps, week.total, records, excluded)
  if (pins.length && (pins.some(p => {
    const day = plan[p.date - start]!
    return p.what === 'hardHere' ? day.kind !== 'hard' || P.sickFrom !== null && day.date >= P.sickFrom
      : p.what === 'easyHere' ? day.kind !== 'easy' : day.kind !== 'rest'
  }) || planFaults(plan, start, used, marks, done).length)) return comingWeek({ ...k, moves: undefined }, rides, context)
  for (const swap of swaps) if (swap.to !== null && !plan.some(d => d.date === swap.to && d.kind === 'hard') && !swaps.some(s => s.from === swap.to)) swap.to = null
  // The first workout of each type in a three-week turn is ridden by feel, unless the rider is tired that day, a main race is near, or they chose a set target.
  const goals = byType(t => nextGoal(t, history[t], ready, iso, context.ftp * (rested?.share ?? 1), presses, power)), feel: number[] = [], set: number[] = []
  for (const t of TYPES) {
    const g = goals[t]
    // Power from before the time off is too high until a workout shows otherwise.
    if (rested && g.from && g.code !== 'longGap' && dayOf(g.from.date) <= rested.since) goals[t] = { ...g, watts: Math.round(g.before * rested.share), change: 'down', code: 'rested', rested: rested.days }
    else if (g.change === 'up' && (seen?.state === 'high' || strain?.high)) goals[t] = { ...g, watts: g.before, change: 'same', code: 'highHeart' }
  }
  // In a threshold progression the power carries over from step to step, so only the time changes.
  if (k.training.steady === 'threshold') { const carried = byType(t => carriedGoal(t, goals, history, today)); for (const t of TYPES) goals[t] = carried[t] ?? goals[t] }
  if (k.byFeel) plan.forEach((d, i) => {
    const p = options[d.date]?.progress; if (p?.ladder === 'threshold' && p.code !== 'start') return
    if (d.kind !== 'hard' || !isInterval(d.session) || !LIBRARY[d.session].increment || d.blocks !== null || d.before || easing.some(v => v.date === d.date && !v.feel) || !feelDue(history[d.session], d.date, presses) || plan.slice(0, i).some(v => v.session === d.session && turnOf(v.date) === turnOf(d.date) && !(set.includes(v.date) && v.date === today && ready.state === 'easy'))) return
    (k.set.includes(isoOf(d.date)) || d.date === today && ready.state === 'easy' ? set : feel).push(d.date)
  })
  return { usual: ownWeek, build, drift: k.strain && today - dayOf(k.strain.on) < RETURN.strain.most ? null : seen, rested, noPower: !entered && (!!context.guess || !!context.own && !rides.some(r => r.facts)), unsure, back, askFirst, ftp: context.ftp, moved: pins.map(p => p.date), records, options, power, matched, today, start, rode, days, done, suggested, week, used, marks, plan, sickFrom: P.sickFrom, swaps, ready, easier, limit, taper: race, extra, history, goals, feel, set }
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
/** Keeps what the plan asks for today and on the days ahead, so that a ride can be compared with it even when nobody opened the app that morning.
    True when something new was kept. */
export function noteAsked(k: Kept, c: Coming): boolean {
  let fresh = false; for (const d of c.plan) if (rememberWorkout(k, c, d)) fresh = true
  return fresh
}
/** Everything a visit keeps: the first suggested week, once there are enough rides, and the workouts ahead. */
export function noteVisit(k: Kept, c: Coming): boolean {
  const first = !k.base && !c.suggested.general && c.suggested.weeks >= ENOUGH.weeks
  if (first) k.base = { week: c.suggested.week, on: isoOf(c.today) }
  return noteAsked(k, c) || first
}
/** Another usual week to offer when the rides of the last weeks differ clearly from the one in use. Never changed without a press. */
export const OFFER = { after: 28, share: 0.2, hours: 1 }
export function weekOffer(k: Kept, c: Coming): { week: UsualWeek; hours: boolean; hard: boolean } | null {
  if (k.target || !k.base || c.today - dayOf(k.base.on) < OFFER.after || c.suggested.general || c.suggested.weeks < 6 || c.back && !c.back.skipped || c.easier.state === 'accepted' || c.taper.days.length || c.sickFrom !== null) return null
  const now = c.suggested.week, was = k.base.week
  const hours = !k.week && Math.abs(now.total - was.total) >= Math.max(OFFER.hours, OFFER.share * was.total), hard = k.most === null && now.most > was.most
  return hours || hard ? { week: { ...(hours ? now : was), most: hard ? now.most : was.most }, hours, hard } : null
}
/** The last planned workout within three days that was not found in the recording and that the rider has not answered for. */
export const askDid = (c: Coming): Unsure | null => c.unsure.filter(u => dayOf(u.date) >= c.today - 3).at(-1) ?? null
/** Retain the format and block count for a future export, too. */
export function rememberWorkout(k: Kept, c: Coming, d: AdaptedDay): boolean {
  if (d.kind !== 'hard' || !isInterval(d.session)) {
    if (!k.asked[isoOf(d.date)]) return false
    delete k.asked[isoOf(d.date)]
    return true
  }
  const w = workoutOn(d, c), now: Asked = { workout: d.session, watts: w.feel ? null : w.watts, blocks: d.blocks ?? BLOCKS[d.session], waits: c.set.includes(d.date) && !k.set.includes(isoOf(d.date)) && !c.back?.days.some(b => b.date === d.date), ...(d.date > c.today ? { ahead: true } : {}) }, date = isoOf(d.date)
  if (JSON.stringify(k.asked[date]) === JSON.stringify(now)) return false
  k.asked[date] = now; return true
}
/** The day a third hard workout would fit this week, when the rules leave that choice to the rider. */
export function extraOffer(k: Kept, c: Coming): Kept['extra'] {
  if (!c.limit.optional || c.extra !== null || c.back && !c.back.skipped || c.easier.state === 'accepted' || c.easier.state === 'suggested' || c.sickFrom !== null) return null
  const hard = c.plan.filter(d => d.kind === 'hard' || d.kind === 'race').map(d => d.date), monday = mondayBefore(c.today)
  if (new Set([...c.done.filter(d => d.hard && d.date >= monday).map(d => d.date), ...hard.filter(d => d < monday + 7)]).size !== HARD.usual) return null
  const typed = [...c.done.filter(d => d.date >= monday).map(d => d.type), ...c.plan.filter(d => d.date < monday + 7).map(d => d.session)]
  for (const d of c.plan) if (d.kind === 'easy' && d.date < monday + 7) {
    const extra = { date: isoOf(d.date), workout: typed.some(isSteady) ? stretchOf(d.date) : '3 x 15' as Interval }, then = comingWeek({ ...k, extra })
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
  const type = d.kind === 'hard' && isInterval(d.session) ? d.session : null, target = type ? targetOf(type, c) : null, feel = !!type && (LIBRARY[type].sprint || c.noPower || c.feel.includes(d.date)), blocks = type ? d.blocks ?? BLOCKS[type] : 0, guide = target ? target.goal.code === 'longGap' ? target.watts : target.goal.from?.watts ?? target.watts : NaN
  const steps = d.kind === 'hard' || d.kind === 'easy' ? workoutSteps(d.session, feel ? guide : target?.watts ?? NaN, d.hours, c.ftp * (c.rested?.share ?? 1), { blocks: blocks || undefined, feel, power: c.power }) : []
  return { day: d, title: type ? `${titleOf(type, blocks)}${feel ? ' by feel' : ''}` : d.session === 'Easy' ? 'Easy ride' : d.session, target, watts: feel ? NaN : target?.watts ?? NaN, guide, feel, blocks, hours: steps.length ? sum(steps.map(s => s.secs)) / 3600 : d.hours, steps }
}
/** The displayed target for hard starts and surges is a mean across the work. */
export function averagePower(steps: Step[]) {
  const first = steps.find(s => s.hard)
  return !!first && steps.some(s => s.hard && s.watts !== first.watts)
}
export { TAPER, type Priority }
