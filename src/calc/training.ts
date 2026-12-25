// A goal can use several workouts and one workout can serve more than one goal.
// The weekly rules choose the days first. This step can remove intensity, never add it.
import { finished, GOAL, taperBlocks, type AdaptedDay, type GoalSession } from './adapt.ts'
import { daysSinceHard, heldAttempt, spacingText, workoutResponse } from './response.ts'
import type { RideSummary } from './evaluate.ts'
import { isDecreasing, LIBRARY, minSeconds, type Physiology } from './library.ts'
import { isSteady, progressOn, STARTS, STEADY, STEPS, type Ladder, type Progress, type Steady } from './progression.ts'
import { dayOf, INTERVALS, isInterval, isoOf, mondayBefore, type Done, type Interval, type Swap } from './plan.ts'

export const FOCUS = {
  usual: 'Usual rotation', aerobic: 'Aerobic power (VO₂max)', sustain: 'Sustained climbs',
  surge: 'Repeated surges', sprint: 'Sprint finish', sit: 'Sprint intervals (SIT)', distance: 'Longer easy rides'
}
export type Focus = keyof typeof FOCUS
export const FORMATS: Record<Focus, Interval[]> = {
  usual: ['4 x 8', '30/15', '3 x 15', 'twelve', 'four', 'two', 'three', 'long', 'sweet15', 'sweet20', 'sweet25', 'sweet60'],
  aerobic: ['4 x 8', 'five', 'four', '30/15', 'fast', 'even', 'vary', 'down', 'down2', 'down3'],
  sustain: ['twelve', '3 x 15', 'long', 'two', 'three', 'sweet15', 'sweet20', 'sweet25', 'sweet60'],
  surge: ['30/15', 'minute', 'vary', 'fixed', 'down', 'down2', 'down3'],
  sprint: ['sprint', 'ten', 'dense'], sit: ['thirty', 'twenty', 'embedded'], distance: []
}
export interface Training {
  focus: Focus
  experience: 'regular' | 'new' | 'racer'
  where: 'both' | 'in' | 'out'
  noSprints: boolean
  useHistory: boolean
  favorite: Interval | null
  /** How the longer intervals build up. */ steady: Steady
  /** Sets of the decreasing intervals, or null to follow the rider's workouts. */ sets: 1 | 2 | 3 | null
  avoid: Interval[]
  power: Physiology
}
export type History = Record<Interval, GoalSession[]>
export interface Recommendation {
  advice?: string
  options: Interval[]
  reason: 'chosen' | 'favorite' | 'consistent' | 'familiar' | 'time' | 'usual' | 'goal' | 'moved' | 'lighter' | 'longer' | 'different' | 'recover' | 'taper' | 'step' | 'unavailable'
  minutes: number
  /** The step of a workout that builds up. */ progress?: Progress
}
export const trainingDefaults = (): Training => ({ focus: 'usual', experience: 'regular', where: 'both', noSprints: false, useHistory: true, favorite: null, steady: 'threshold', sets: null, avoid: [], power: {} })
export function readTraining(x: Partial<Training> | null | undefined): Training {
  const t = trainingDefaults()
  if (typeof x?.focus === 'string' && Object.hasOwn(FOCUS, x.focus)) t.focus = x.focus
  if (x?.experience === 'new' || x?.experience === 'racer') t.experience = x.experience
  if (x?.where === 'in' || x?.where === 'out') t.where = x.where
  t.noSprints = x?.noSprints === true
  if (typeof x?.steady === 'string' && Object.hasOwn(STEADY, x.steady)) t.steady = x.steady
  if (x?.sets === 1 || x?.sets === 2 || x?.sets === 3) t.sets = x.sets
  t.useHistory = x?.useHistory !== false
  if (Array.isArray(x?.avoid)) t.avoid = INTERVALS.filter(id => x.avoid!.includes(id))
  if (isInterval(x?.favorite) && !t.avoid.includes(x.favorite) && FORMATS[t.focus].includes(x.favorite)) t.favorite = x.favorite
  const p = x?.power
  if (p) {
    for (const [key, low, high] of [['cp', 50, 600], ['reserve', 1, 60], ['map', 50, 1000]] as const) {
      const n = p[key]
      if (typeof n === 'number' && n >= low && n <= high) t.power[key] = n
    }
  }
  return t
}
export const inSetting = (r: RideSummary, t: Training) => t.where === 'both' || r.indoor === (t.where === 'in')
/** Use only actual records of the same length. Older summary files may not contain these. */
export function riderPower(rides: RideSummary[], t: Training, today: string): Physiology {
  const p = { ...t.power }
  for (const r of rides) {
    if (!inSetting(r, t) || r.date > today || dayOf(r.date) < dayOf(today) - 365) continue
    for (const e of r.facts?.sprintBests ?? []) {
      const k = e.secs === 6 ? 's6' : e.secs === 10 ? 's10' : e.secs === 20 ? 's20' : e.secs === 30 ? 's30' : null
      if (k && Number.isFinite(e.watts) && e.watts > (p[k] ?? 0)) p[k] = Math.round(e.watts)
    }
  }
  return p
}
/** Two full 3 x 12 min in a row, held to the end, open the workout with a fourth interval. */
export function readyForLonger(history: History) {
  const two = history.twelve.slice(-2); return two.length === 2 && two.every(s => s.planned === LIBRARY.twelve.blocks && heldAttempt('twelve', s))
}
/** The steps of one kind the rider has not left out. */
export const stepsOf = (t: Training, ladder: Ladder) => STEPS[ladder].filter(id => !t.avoid.includes(id))
/** The step for `day`. A number of sets the rider chose stands. */
export function stepOn(ladder: Ladder, t: Training, history: History, day: number, excluded?: ReadonlySet<string>): Progress | null {
  const steps = stepsOf(t, ladder), first = STEPS[ladder][STARTS[ladder][t.experience === 'racer' ? 'racer' : 'regular']]!, start = Math.max(0, steps.indexOf(first as never))
  const p = progressOn(ladder, steps, history, day, start, excluded)
  if (p && ladder === 'sets' && t.sets) { const at = steps.indexOf(STEPS.sets[t.sets - 1]! as never); if (at >= 0) return { ...p, at, due: at, code: 'chosen' } }
  return p
}
export function allowed(t: Training, history: History): Interval[] {
  if (t.experience === 'new') return []
  return FORMATS[t.focus].filter(id => {
    if (t.avoid.includes(id) || t.noSprints && LIBRARY[id].sprint) return false
    if (id === 'embedded' || id === 'long') {
      const last = history[id].at(-1)
      if (id === 'long' && (t.steady === 'threshold' || !last)) return t.steady === 'threshold' || readyForLonger(history)
      return (id !== 'embedded' || t.experience === 'racer') && !!last && last.planned === LIBRARY[id].blocks && finished(last)
    }
    return true
  })
}
export function minimumHours(ids: Interval[]): number {
  return Math.min(...ids.map(id => minSeconds(id))) / 3600
}
// A short record of comparable attempts. The calendar already filters races, commutes,
// ambiguous dates, mismatched prescriptions and rides outside the chosen setting.
export const RECORD_WEEKS = 12
export function workoutRecord(id: Interval, sessions: GoalSession[], today: number, excluded: Set<string>) {
  const format = LIBRARY[id], seen = new Set<string>(), repeated = new Set<string>()
  for (const s of sessions) { if (seen.has(s.date)) repeated.add(s.date); seen.add(s.date) }
  const attempts = sessions.filter(s => {
    const age = today - dayOf(s.date)
    return age >= 0 && age < 7 * RECORD_WEEKS && !excluded.has(s.date) && !repeated.has(s.date) && !s.waits &&
      s.planned === format.blocks && s.why !== 'other' && Number.isFinite(s.watts) && s.watts > 0
  }).sort((a, b) => b.date.localeCompare(a.date))
  const rides = attempts.slice(0, 3)
  let consecutive = 0, rated = 0
  for (const s of rides) {
    if (!heldAttempt(id, s)) break
    consecutive++
    if (s.effort !== undefined && !format.sprint) rated++
  }
  return { rides, attempts, consecutive, rated }
}
export type WorkoutRecords = Record<Interval, ReturnType<typeof workoutRecord>>

function latest(history: History, id: Interval, date: number) {
  return history[id].findLast(x => dayOf(x.date) < date && dayOf(x.date) >= date - GOAL.gap)
}
function difficult(s: GoalSession | undefined, id: Interval, date: number) {
  // A hard sprint is expected, and so is riding decreasing intervals until the power drops. Do not treat the effort rating alone as a failure.
  if (!s || s.why === 'other' || date - dayOf(s.date) > GOAL.every) return false
  return s.why === 'tooHard' || !finished(s) || !LIBRARY[id].sprint && id !== 'down' && !s.feel && (s.effort ?? 0) >= GOAL.tooHard
}
// Only substitute a shorter effort of a similar kind after an unsuccessful
// ride. An unfamiliar format with more work is a poor recovery choice.
const shorter: Partial<Record<Interval, Interval[]>> = {
  long: ['twelve', 'two'], twelve: ['two'], '3 x 15': ['two'], '4 x 8': ['two'],
  five: ['four'], vary: ['five', 'four'], fixed: ['five', 'four'],
  embedded: ['thirty', 'twenty'], thirty: ['twenty']
}
// A second day can work toward the same goal with fewer minutes of effort.
const alternate: Partial<Record<Interval, Interval>> = {
  '4 x 8': '30/15', '30/15': 'minute', twelve: 'two', sprint: 'ten', thirty: 'twenty'
}
/** Work in seconds. Race times and completed rides take precedence over workouts. */
export function selectWorkouts(days: AdaptedDay[], t: Training, picks: Record<string, Interval>, history: History,
  done: Done[], swaps: Swap[], weeklyHours: number, records: WorkoutRecords, excluded: ReadonlySet<string> = new Set()): Record<number, Recommendation> {
  const result: Record<number, Recommendation> = {}, formats = allowed(t, history)
  const room = new Map<number, number>()
  const spend = (day: number, hours: number) => {
    const w = mondayBefore(day)
    room.set(w, (room.get(w) ?? Math.floor(weeklyHours * 3600)) - Math.round(hours * 3600))
  }
  for (const d of done) spend(d.date, d.hours)
  for (const d of days) if (d.kind === 'race') spend(d.date, d.hours)
  for (const d of days) {
    if (d.kind !== 'hard') continue
    const seconds = Math.max(0, Math.min(Math.floor(d.hours * 3600 + 1e-7), room.get(mondayBefore(d.date)) ?? Math.floor(weeklyHours * 3600)))
    const race = d.before ?? (d.blocks !== null ? 'A' : null), taper = race !== null, blocksOf = (id: Interval) => race ? taperBlocks(id, race) : undefined
    const options = formats.filter(id => {
      if (taper && (isDecreasing(id) || id === 'embedded' || race === 'A' && LIBRARY[id].blocks <= 2)) return false
      return minSeconds(id, blocksOf(id)) <= seconds
    })
    const from = swaps.find(s => s.to === d.date)
    const moved = from && (picks[isoOf(from.from)] ?? from.workout)
    const selected = picks[isoOf(d.date)]
    const fits = (v: unknown): v is Interval => isInterval(v) && options.includes(v)
    const prior = (id: Interval) => latest(history, id, d.date)
    const struggled = (id: Interval) => difficult(prior(id), id, d.date)
    const original = d.session
    const usual = t.focus === 'usual'
    const first = usual && isInterval(original) && formats.includes(original) ? original : formats[0]
    const preferred = t.favorite && formats.includes(t.favorite) ? t.favorite : first
    const second = first === '30/15' && t.focus === 'aerobic' ? 'four' : first && alternate[first]
    const used = (id: Interval) => days.some(v => v.date < d.date && v.kind === 'hard' && v.session === id)
      || t.useHistory && records[id].rides.some(s => dayOf(s.date) > d.date - 7 && dayOf(s.date) < d.date && finished(s))
    // Let repeated completions outweigh a single recent ride. Compare the number of
    // comparable sessions, never raw watts from workouts with different demands.
    const candidates = !t.useHistory || usual || taper ? [] : options.filter(id => {
      const record = records[id]
      return record.consecutive && d.date - dayOf(record.rides[0]!.date) <= GOAL.gap && !struggled(id)
    })
    const familiar = candidates.sort((a, b) => {
      const x = records[a], y = records[b]
      return Number(used(a)) - Number(used(b)) || y.consecutive - x.consecutive ||
        y.rated - x.rated || y.rides[0]!.date.localeCompare(x.rides[0]!.date)
    })[0]
    let choice: Interval | undefined, reason: Recommendation['reason'] = 'goal', progress: Progress | undefined
    /** The step due on this day, or the longest one below it that fits. */
    const climb = (ladder: Ladder): Interval | undefined => {
      const p = stepOn(ladder, t, history, d.date, excluded); if (!p) return
      let at = p.due; while (at >= 0 && !fits(p.steps[at])) at--
      if (at < 0) return
      progress = { ...p, at }; return p.steps[at]
    }
    // Before a race the steps wait, because shorter workouts say little about the next one.
    const builds = t.steady !== 'same' && !taper && (moved && isInterval(moved) ? isSteady(moved) && !picks[isoOf(from!.from)] : t.favorite ? false : usual ? original === '3 x 15' : t.focus === 'sustain')
    const step = builds && !fits(selected) ? climb(t.steady as Ladder) : undefined
    if (fits(selected)) { choice = selected; reason = 'chosen' }
    else if (step) { choice = step; reason = from ? 'moved' : 'step' }
    else if (fits(moved)) { choice = moved; reason = 'moved' }
    else if (preferred && struggled(preferred)) {
      choice = shorter[preferred]?.find(id => fits(id) && !struggled(id))
      reason = choice ? 'lighter' : 'recover'
    } else if (fits(t.favorite)) { choice = t.favorite; reason = 'favorite' }
    else if (usual && fits(original)) { choice = original; reason = 'usual' }
    else if (t.focus === 'sustain' && t.useHistory && !taper && fits('long') && !records.long.attempts.length && d.why !== 'moved' && !from && daysSinceHard(done, d.date) > 2) { choice = 'long'; reason = 'longer' }
    else if (!usual && first && (!familiar || familiar === first) && used(first) && fits(second) && !used(second) && !struggled(second)) {
      choice = second; reason = 'different'
    } else if (familiar) { choice = familiar; reason = records[familiar].consecutive >= 2 ? 'consistent' : 'familiar' }
    else {
      const normal = options.filter(id => !struggled(id))
      if (usual && original === '3 x 15') choice = normal.find(id => id === 'twelve' || id === 'two')
      choice ??= normal[0]
      if (!choice && options.length) reason = 'recover'
      else if (preferred && !fits(preferred)) reason = 'time'
    }
    // The decreasing intervals grow by whole sets.
    if (choice && isDecreasing(choice) && reason !== 'chosen' && (choice === 'down' || t.favorite !== choice)) { const sets = climb('sets'); if (sets) choice = sets }
    // Only adjust automatic choices after an actual hard ride. A rider's own
    // selection, a move, a recovery decision and race preparation take priority.
    let advice: string | undefined
    if (choice && t.useHistory && !usual && !taper && d.why !== 'moved' && !from &&
        reason !== 'chosen' && reason !== 'favorite' && reason !== 'lighter' && daysSinceHard(done, d.date) === 2) {
      // In a progression the pattern belongs to the step ridden last. One step below it has less hard riding.
      const steps = progress && progress.ladder !== 'sets' && progress.lastStep >= 0 ? progress : undefined, ridden = steps ? steps.steps[steps.lastStep]! : choice
      const last = records[ridden].attempts[0]
      const pattern = last && dayOf(last.date) < d.date && d.date - dayOf(last.date) < GOAL.gap && workoutResponse(ridden, { records, done }).spacing
      if (pattern) {
        const name = LIBRARY[ridden].title, below = steps?.steps[steps.lastStep - 1]
        choice = steps ? fits(below) ? below : undefined : shorter[choice]?.find(id => fits(id) && !struggled(id) && candidates.includes(id) &&
          !workoutResponse(id, { records, done }).spacing)
        reason = choice ? 'lighter' : 'recover'
        progress = undefined
        advice = (choice ? `This has less hard riding than ${name}.` : `The plan leaves out ${name} this time.`) + ' ' + spacingText(pattern)
      }
    }
    if (!choice) {
      d.kind = seconds >= 1800 ? 'easy' : 'rest'
      d.hours = d.kind === 'easy' ? seconds / 3600 : 0
      d.session = d.kind === 'easy' ? 'Easy' : 'Rest'
      d.blocks = null
      d.why = 'full'
      if (reason !== 'recover') reason = 'unavailable'
    } else {
      d.session = choice
      d.hours = seconds / 3600
      const n = blocksOf(choice); d.blocks = n !== undefined && n < LIBRARY[choice].blocks ? n : null
      if (from) from.workout = choice
      if (taper) reason = 'taper'
      spend(d.date, d.hours)
    }
    result[d.date] = { reason, options, minutes: seconds / 60, ...(advice && { advice }), ...(choice && progress && { progress }) }
  }
  // A whole week can already be used up by the time a later ride is added.
  for (const d of days) if (d.kind === 'easy') {
    const seconds = Math.min(Math.floor(d.hours * 3600 + 1e-7), room.get(mondayBefore(d.date)) ?? Math.floor(weeklyHours * 3600))
    if (seconds < 1800) { d.kind = 'rest'; d.hours = 0; d.session = 'Rest'; d.why = 'full' }
    else { d.hours = seconds / 3600; spend(d.date, d.hours) }
  }
  return result
}
