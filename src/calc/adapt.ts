// The rules that change the weekly plan from one week to the next: recovery, the next target, the number of hard days,
// easier weeks, and the last two weeks before a main race. Nothing is stored here, and no words for the page are made here.
// Every answer comes with a code and the numbers behind it. docs/adaptive-intervals.md has the evidence, the simulation, and
// example sentences. Days are YYYY-MM-DD when they come from the rider, and whole numbers (dayOf) in plans, as in plan.ts.
import type { RideSummary } from './evaluate.ts'
import { HARD_SECS } from './facts.ts'
import { blockSeconds, LIBRARY, startingPower, type Physiology } from './library.ts'
import { BLOCKS, DAYS, dayOf, daysRidden, dowOf, isoOf, mondayBefore, sessionsOf, perWorkout, turnOf, USED_TO_THREE, type Done, type Interval, type Mark, type PlanDay, type UsualWeek } from './plan.ts'
import type { ReturnDay } from './returning.ts'
import { finite, groupBy, mean, median, roundEven, sd, sum } from './stats.ts'
import { workoutPower } from './workouts.ts'

/** Where a rule comes from: tested in trials with people, reasoned from evidence, or common practice only. */
export type Basis = 'trials' | 'reasoned' | 'practice'
export const BASIS = {
  /** The cut-offs and the counting of signals are from one trial in runners, which used a 3-day HRV average. The 7-day average, and using answers alone, were not tested. */ readiness: 'reasoned', /** What to do when signals are missing. */ missingSignals: 'reasoned', readyQuestion: 'reasoned', tooTired: 'reasoned',
  targetFromHeldPower: 'reasoned', /** Checked in simulation only. */ byFeel: 'reasoned', feelLimits: 'practice', stepAndLimits: 'practice', longGap: 'practice', twoHardDays: 'reasoned', thirdHardDay: 'reasoned', usedToThree: 'practice', easierWeek: 'practice', waitAfterIgnoring: 'practice', taper: 'trials', taperShape: 'practice', smallTaper: 'reasoned', progression: 'practice', repeatedSets: 'reasoned', easierReturn: 'practice', lightTarget: 'practice',
} as const satisfies Record<string, Basis>

// ---- 1. recovery ----
/** What the rider answered on a day. Fatigue and soreness go from 1 to 7, and 4 is normal. `ready: false` is a plain "no".
    `anyway` is the rider's choice to ride the workout on a day when an easy ride is suggested. */
export interface Answer { date: string; fatigue?: number; soreness?: number; ready?: boolean; anyway?: boolean }
/** A press of "Too tired" on a hard day. `session` is the workout that was moved or dropped. */
export interface Press { date: string; session?: string }
/** One morning reading of heart rate variability, in milliseconds. */
export interface Hrv { date: string; ms: number }
export type Missing = 'noAnswer' | 'noRecentRide' | 'fewEarlierRides' | 'otherPower' | 'hotter' | 'fewReadings'
/** `off` is null when the signal is missing. */
export type Signal =
  | { id: 'feel'; off: boolean | null; missing?: Missing; fatigue?: number; soreness?: number; /** Day of a "Too tired" press in the last three days. */ pressed?: string }
  /** Both heart rates are at the same power. `change` is recent minus usual in bpm. */
  | { id: 'heartRate'; off: boolean | null; missing?: Missing; recent?: number; usual?: number; change?: number; watts?: number; indoor?: boolean; rides?: number; earlier?: number }
  | { id: 'hrv'; off: boolean | null; missing?: Missing; recent?: number; low?: number; high?: number }
export type State = 'normal' | 'hold' | 'easy' | 'unknown'
export interface Readiness {
  state: State; code: 'tooTired' | 'saidNo' | 'allNormal' | 'oneOff' | 'severalOff' | 'feelOff' | 'noData'
  /** The day the check was made. It stands for two more days unless the rider answers again. */ date: string; /** The rider gave an answer or pressed "Too tired" on that day. */ direct: boolean
  signals: Signal[]; off: number; known: number
  /** Share of the usual easy hours until `until`. */ easyHours: number; until: string
  /** The rider chose to ride the workout anyway. The plan then stays as it was, but the target does not go up. */ anyway: boolean
}
export const READY = {
  high: 6, both: 10, bpm: 4, recentDays: 3, baseDays: 14, minEarlier: 2, hrvSd: 0.5, hrvWeek: 4, hrvMonth: 14, easyHours: 0.75, stands: 2, pressDays: 3,
  /** Choices made here to compare like with like: steady windows up to this share of threshold, early in the ride, with at least this many in a ride, at power no further apart, and not much warmer outdoors. */
  maxShare: 0.85, kjPerWatt: 3, minWindows: 5, maxApart: 0.1, hotterC: 5, /** Beats per minute for a change in power as large as the threshold, when the rider's own number is not given. */ beatsPerFtp: 90 }
export interface ReadinessOptions { presses?: readonly Press[]; hrv?: Hrv[]; /** For rides saved without a threshold. */ ftp?: number; /** The rider's own watts per beat, from evaluate().corrections.slope. */ wattsPerBeat?: number }

const scale = (v: number | undefined) => v !== undefined && v >= 1 && v <= 7 ? v : undefined
function feel(a: Answer | undefined, pressed: string | undefined): Signal {
  const fatigue = scale(a?.fatigue), soreness = scale(a?.soreness), high = (fatigue ?? 0) >= READY.high || (soreness ?? 0) >= READY.high
  if (pressed) return { id: 'feel', off: true, fatigue, soreness, pressed }
  if (!high && (fatigue === undefined || soreness === undefined)) return { id: 'feel', off: null, missing: 'noAnswer' }
  return { id: 'feel', off: high || fatigue! + soreness! >= READY.both, fatigue, soreness }
}

function heartRate(rides: readonly RideSummary[], t: number, o: ReadinessOptions): Signal {
  const none = (missing: Missing): Signal => ({ id: 'heartRate', off: null, missing })
  const easy = rides.flatMap(r => {
    const d = dayOf(r.date), ftp = r.ftp > 0 ? r.ftp : o.ftp ?? NaN
    if (d >= t || d < t - READY.recentDays - READY.baseDays || !(ftp > 0) || r.race || r.commute || r.intervalTag || r.facts?.workout || (r.facts?.above ?? 0) >= HARD_SECS) return []
    const v = r.windows.filter(w => w.w <= READY.maxShare * ftp && w.kj <= READY.kjPerWatt * ftp), temps = finite(v.map(w => w.temp))
    return v.length < READY.minWindows ? [] : [{ d, ftp, indoor: r.indoor, w: mean(v.map(x => x.w)), hr: mean(v.map(x => x.hr)), temp: temps.length ? mean(temps) : NaN }]
  }).sort((a, b) => b.d - a.d)
  const recent = easy.filter(r => r.d >= t - READY.recentDays); if (!recent.length) return none('noRecentRide')
  let why: Missing = 'fewEarlierRides'
  for (const indoor of new Set(recent.map(r => r.indoor))) {
    const now = recent.filter(r => r.indoor === indoor), was = easy.filter(r => r.indoor === indoor && r.d < t - READY.recentDays)
    if (was.length < READY.minEarlier) continue
    const ftp = now[0]!.ftp, watts = mean(was.map(r => r.w)), slope = o.wattsPerBeat && o.wattsPerBeat > 0 ? o.wattsPerBeat : ftp / READY.beatsPerFtp
    if (Math.abs(mean(now.map(r => r.w)) - watts) > READY.maxApart * ftp) { why = 'otherPower'; continue }
    if (!indoor && mean(now.map(r => r.temp)) - mean(was.map(r => r.temp)) > READY.hotterC) { why = 'hotter'; continue }
    const at = (x: typeof now) => mean(x.map(r => r.hr - (r.w - watts) / slope)), usual = at(was), change = at(now) - usual
    return { id: 'heartRate', off: change >= READY.bpm, recent: usual + change, usual, change, watts, indoor, rides: now.length, earlier: was.length }
  }
  return none(why)
}

function variability(all: Hrv[], t: number): Signal {
  const v = all.filter(x => x.ms > 0).map(x => ({ d: dayOf(x.date), v: Math.log(x.ms) })), week = v.filter(x => x.d <= t && x.d > t - 7).map(x => x.v), month = v.filter(x => x.d <= t && x.d > t - 28).map(x => x.v)
  if (week.length < READY.hrvWeek || month.length < READY.hrvMonth) return { id: 'hrv', off: null, missing: 'fewReadings' }
  const m = mean(month), s = READY.hrvSd * sd(month), now = mean(week)
  return { id: 'hrv', off: now < m - s || now > m + s, recent: Math.exp(now), low: Math.exp(m - s), high: Math.exp(m + s) }
}

/** Whether the rider looks ready for a hard workout. `today` is YYYY-MM-DD, and only rides before it are used. A press of "Too tired" counts
    on later days only until the rider gives a newer answer. On the same day, the press decides. */
export function readiness(rides: readonly RideSummary[], answers: readonly Answer[], today: string, o: ReadinessOptions = {}): Readiness {
  const t = dayOf(today), answer = answers.filter(a => dayOf(a.date) <= t && dayOf(a.date) >= t - READY.stands).reduce<Answer | undefined>((a, b) => !a || b.date >= a.date ? b : a, undefined)
  const press = (o.presses ?? []).map(p => dayOf(p.date)).filter(d => d <= t && d >= t - READY.pressDays).reduce((a, b) => Math.max(a, b), -Infinity), answered = answer ? dayOf(answer.date) : -Infinity, day = press > answered || !answer ? t : answered
  const signals = [feel(day === answered ? answer : undefined, press >= day - READY.pressDays && press >= answered ? isoOf(press) : undefined), heartRate(rides, day, o), variability(o.hrv ?? [], day)], known = signals.filter(s => s.off !== null).length, off = signals.filter(s => s.off).length, feelOff = signals[0]!.off === true
  const chose = day === answered && !!answer?.anyway
  const made = (state: State, code: Readiness['code']): Readiness => ({ state, code, date: isoOf(day), direct: day === answered || press === t, signals, off, known, easyHours: state === 'easy' && !chose ? READY.easyHours : 1, until: isoOf(day + READY.stands), anyway: state === 'easy' && chose })
  if (press === t) return { ...made('easy', 'tooTired'), easyHours: READY.easyHours, anyway: false }   // the rider's own word decides, whatever the signals are
  if (day === answered && answer?.ready === false) return made('easy', 'saidNo')
  if (!known) return made('unknown', 'noData')
  if (!off) return made('normal', 'allNormal')
  if (off >= 2) return made('easy', 'severalOff')
  return known === 1 && feelOff ? made('easy', 'feelOff') : made('hold', 'oneOff')
}

// ---- 2. the next target ----
export { BLOCKS }
export const GOAL = { step: 0.01, every: 7, held: 1, fell: 4, effort: 7, tooHard: 9, near: 0.02, gap: 42, /** An effort this low means the target is well below what the rider can do, so it goes up by more. */ light: 5, lightStep: 0.03 }
/** What the rider said after a workout. `effort` goes from 0 to 10. `why` is only asked when a workout was cut short. `target` is the
    power the plan asked for and `planned` the number of blocks, if the page kept them. */
export interface Note { /** Ridden by feel, without a target. */ feel?: boolean; /** The workout by feel was put off to the next one, because the rider was tired. */ waits?: boolean; effort?: number; why?: 'tooHard' | 'other'; target?: number; planned?: number }
export interface GoalSession extends Note { /** This workout may stop before the last effort. */ mayStop?: boolean; date: string; indoor?: boolean; planned: number; done: number; /** Average power of the blocks. */ watts: number; /** Fall from the first block to the last, in percent. */ fade: number }
export type GoalCode = 'first' | 'longGap' | 'held' | 'heldTwice' | 'fell' | 'veryHard' | 'cutTooHard' | 'cutTwice' | 'cutShort' | 'someFade' | 'hard' | 'tired' | 'raisedLately' | 'light' | 'repeat' | 'secondNeeded' | 'feelSet' | 'feelLimited' | 'feelCut' | 'feelFell' | 'step' | 'rested' | 'highHeart'
export interface Goal { watts: number; change: 'start' | 'up' | 'same' | 'down'; code: GoalCode; /** The workout it is based on. */ from: GoalSession | null; /** The target before this decision. */ before: number; lastRaise: string | null; /** The workout whose power was carried over, in a progression. */ step?: Interval; /** Days without a ride that lowered the target. */ rested?: number }

/** A set of 30/15s counts with 12 of its 13 repeats, and a longer interval with 95 percent of its time. */
function completeBlock(type: Interval, index: number, reps: number, seconds: number) {
  if (type === '30/15') return reps >= 12
  if ((type === 'down2' || type === 'down3') && reps > 1) return reps >= 8
  if (type === 'sprint' || type === 'embedded') return reps >= (type === 'sprint' ? 4 : 3)
  const expected = blockSeconds(type, Math.min(index, BLOCKS[type] - 1))
  // The centered filter can trim one second at either edge of a 30-second finish.
  if (type === 'down' && expected === 30) return seconds >= 28
  return seconds >= 0.95 * expected
}
/** The rider's workouts of one type in the past year, oldest first. `notes` are kept by ride id. */
export const goalHistory = (rides: RideSummary[], type: Interval, today: string, notes: Record<string, Note> = {}): GoalSession[] => sessionsOf(rides, type, today).map(({ ride, date, fade }) => {
  const w = ride.facts!.workout!, n = notes[ride.id] ?? {}
  return { ...n, ...(type === 'down' ? { mayStop: true } : {}), date, indoor: ride.indoor, planned: n.planned ?? BLOCKS[type], done: w.blocks.filter((b, i) => completeBlock(type, i, b.reps, b.secs)).length, watts: workoutPower(w), fade }
}).sort((a, b) => a.date.localeCompare(b.date))
/** Done as intended: every block, or a workout that may stop early. */
export const finished = (s: GoalSession) => s.done >= s.planned || !!s.mayStop
/** The first workout of each type in a three-week turn is ridden by feel, and its average is the next target. A result further from the last
    target than `far` is limited to it: pacing varies by about 1.5 percent and ability by about 2 percent from day to day, which together
    is 2.5 percent, so 6 percent leaves room for two such differences and a small change in fitness. Without a recent target the starting share of
    threshold stands in. It differs more between riders, so `start` is wider. */
export const FEEL = { far: 0.06, start: 0.10, /** Two results this close to each other are used as they are. */ agree: 0.03 }
/** Whether the workout of one type on `day` is the one to ride by feel. A workout put off as too tired does not use up the turn. */
export const feelDue = (history: readonly GoalSession[], day: number, presses: readonly Press[] = []) => !history.some(s => !s.waits && dayOf(s.date) < day && turnOf(dayOf(s.date)) === turnOf(day) && !presses.some(p => p.date.slice(0, 10) === s.date.slice(0, 10)))
const rating = (s: GoalSession) => s.effort !== undefined && s.effort >= 0 && s.effort <= 10 ? s.effort : undefined
const heldWell = (s: GoalSession) => finished(s) && s.fade >= -GOAL.fell && s.fade <= GOAL.held &&
  (!s.target || s.watts >= s.target * (1 - GOAL.near)) && (rating(s) ?? 0) <= GOAL.effort

/** The next target for one type of workout. `ftp` is today's threshold. `history` holds only that type.
    A workout that was moved or dropped as too tired is not a failed one, so nothing ridden on that day counts, for better or worse. */
export function nextGoal(type: Interval, history: readonly GoalSession[], ready: Readiness, today: string, ftp: number, presses: readonly Press[] = [], power?: Physiology): Goal {
  const H = history.filter(s => !presses.some(p => p.date.slice(0, 10) === s.date.slice(0, 10)) && s.date <= today && Number.isFinite(s.watts) && s.watts > 0).sort((a, b) => a.date.localeCompare(b.date)), start = startingPower(type, ftp, power), s = H.at(-1)
  // Sprint records are references only. Changing the shape of a variable interval based on a single average would change its intended pacing.
  if (!s || !LIBRARY[type].increment) return { watts: start, change: 'start', code: 'first', from: null, before: start, lastRaise: null }
  // A finished workout ridden within 2 percent of its target stands for that target, so small pacing errors do not add up.
  const ridden = (x: GoalSession) => x.target && (finished(x) ? Math.abs(x.watts / x.target - 1) <= GOAL.near : true) ? x.target : x.watts
  const regular = (x: GoalSession) => x.planned === BLOCKS[type] && !x.waits && x.why !== 'other'
  const previous = H.filter(x => regular(x) && x.indoor === s.indoor && x.date < s.date && dayOf(s.date) - dayOf(x.date) < GOAL.gap)
  const whole = previous.findLast(finished), reference = s.target ?? (whole ? ridden(whole) : start)
  // A short or interrupted ride can have a higher average than a whole workout.
  const level = s.why === 'other' ? reference : !regular(s) || !finished(s) ? Math.min(reference, ridden(s)) : ridden(s)
  const lastRaise = H.findLast((x, i) => i > 0 && ridden(x) > ridden(H[i - 1]!) * 1.004)?.date ?? null
  const before = roundEven(level), goal = (change: Goal['change'], code: GoalCode): Goal => ({ watts: change === 'up' ? Math.max(before + 1, roundEven(level * (1 + (code === 'light' ? GOAL.lightStep : GOAL.step)))) : change === 'down' ? Math.min(before - 1, roundEven(level * (1 - GOAL.step))) : before, change, code, from: s, before, lastRaise })
  if (dayOf(today) - dayOf(s.date) >= GOAL.gap) { const watts = ftp > 0 ? Math.min(before, start) : before; return { ...goal('same', 'longGap'), watts, change: watts < before ? 'down' : 'same' } }
  if (s.why === 'other') return goal('same', finished(s) ? 'repeat' : 'cutShort')
  if (s.feel && regular(s)) {
    const was = nextGoal(type, H.slice(0, -1), ready, s.date, ftp), known = was.code !== 'first' && was.code !== 'longGap', far = known ? FEEL.far : FEEL.start, near = Math.min(was.watts * (1 + far), Math.max(was.watts * (1 - far), s.watts))
    const set = (w: number, code: GoalCode): Goal => { const watts = roundEven(w); return { watts, change: watts > was.watts ? 'up' : watts < was.watts ? 'down' : 'same', code, from: s, before: was.watts, lastRaise: watts > was.watts ? s.date : was.lastRaise } }
    if (!finished(s)) return set(was.watts, 'feelCut')
    if (near > was.watts && (ready.state === 'hold' || ready.state === 'easy')) return set(was.watts, 'tired')
    if (s.fade > GOAL.fell) return set(Math.min(was.watts, near), 'feelFell')
    // Two results by feel that agree are better evidence than the target they are both far from.
    const twin = previous.findLast(x => x.feel && finished(x) && x.fade <= GOAL.fell)
    if (near !== s.watts && twin && Math.abs(s.watts / twin.watts - 1) <= FEEL.agree) return set(Math.min(s.watts, twin.watts), 'feelSet')
    // The rider was asked to go as hard as possible, so a high effort is expected and says nothing against a higher target.
    return set(near, near === s.watts ? 'feelSet' : 'feelLimited')
  }
  const effort = rating(s)
  if (s.fade > GOAL.fell) return goal('down', 'fell')
  if (effort !== undefined && effort >= GOAL.tooHard) return goal('down', 'veryHard')
  if (!finished(s)) {
    if (s.why === 'tooHard') return goal('down', 'cutTooHard')
    // Added after the first simulation: without this, a target that is too high stays there for riders who answer nothing.
    const p = H.at(-2); return p && !finished(p) && p.why !== 'other' ? goal('down', 'cutTwice') : goal('same', 'cutShort')
  }
  if (s.fade > GOAL.held) return goal('same', 'someFade')
  if (effort !== undefined && effort > GOAL.effort) return goal('same', 'hard')
  if (ready.state === 'hold' || ready.state === 'easy') return goal('same', 'tired')
  if (lastRaise && dayOf(today) - dayOf(lastRaise) < GOAL.every) return goal('same', 'raisedLately')
  // A shortened prescription, an interruption or an override after a fatigue
  // warning cannot establish a higher target for the full workout.
  if (!regular(s) || !Number.isFinite(s.fade) || s.fade < -GOAL.fell || s.target && s.watts < s.target * (1 - GOAL.near))
    return goal('same', 'repeat')
  const p = previous.at(-1)
  // Give the rider a second try at this level after trouble on the same workout.
  if (p && (p.why === 'tooHard' || p.fade > GOAL.fell || !p.feel && (rating(p) ?? 0) >= GOAL.tooHard)) return goal('same', 'repeat')
  if (effort !== undefined && effort <= GOAL.light && s.target) return goal('up', 'light')
  if (effort !== undefined && ready.state === 'normal') return goal('up', 'held')
  // Without a rating or a recovery check, two held workouts at this target are needed.
  return p && p === H.at(-2) && heldWell(p) && (!lastRaise || p.date >= lastRaise) ? goal('up', 'heldTwice') : goal('same', 'secondNeeded')
}

// ---- 3. hard days ----
export const HARD = { /** With no two in a row and at most three workouts a week, a fourth never fits. Races can add more. */ most: 3, usual: 2, extra: 3, weeks: 8, lookBack: 14 }
export interface UsedToThree { yes: boolean; /** Weeks with at least three hard days. */ threes: number; /** Weeks with any riding. */ weeks: number }
/** A rider is used to three hard days when at least five of the last eight full weeks had three or more, races included. */
export function usedToThree(days: readonly Done[], today: string): UsedToThree {
  const monday = mondayBefore(dayOf(today)), w = [...groupBy(days.filter(d => d.date >= monday - 7 * HARD.weeks && d.date < monday), d => mondayBefore(d.date)).values()], threes = w.filter(x => x.filter(d => d.hard).length >= 3).length
  return { yes: w.length >= USED_TO_THREE.weeks && threes >= USED_TO_THREE.threes, threes, weeks: w.length }
}
/** `chosen` is false when the number is only the suggestion; `days` is then not used. */
export interface OwnLimit { days: number; chosen: boolean }
export interface HardLimit {
  /** Most hard days in this week from Monday to Sunday, races included. */ limit: number
  /** The same without an easier week. */ normal: number; chosen: boolean
  code: 'chosen' | 'easierWeek' | 'usedToThree' | 'extraEarned' | 'extraOffered' | 'extraTired' | 'extraUnfinished' | 'two'
  /** A third day the rider may add, although the plan does not. */ optional: boolean; used: UsedToThree }
/** The last two hard days within two weeks, and whether both were finished. Races and other workouts count as finished. */
function lastTwoDone(days: readonly Done[], sessions: Partial<Record<Interval, GoalSession[]>>, t: number) {
  const x = days.filter(d => d.hard && d.date < t && d.date >= t - HARD.lookBack).sort((a, b) => b.date - a.date).slice(0, 2), all = Object.values(sessions).flat()
  return { n: x.length, ok: x.length === 2 && x.every(d => all.filter(s => dayOf(s.date) === d.date).every(finished)) }
}
export function hardDayLimit(days: readonly Done[], own: OwnLimit, ready: Readiness, today: string, easier: boolean, sessions: Partial<Record<Interval, GoalSession[]>> = {}): HardLimit {
  const used = usedToThree(days, today), two = lastTwoDone(days, sessions, dayOf(today)), tired = ready.state === 'easy' && !ready.anyway
  const [normal, code, optional]: [number, HardLimit['code'], boolean] = own.chosen ? [Math.min(HARD.most, Math.max(0, Math.round(own.days))), 'chosen', false]
    : used.yes ? tired ? [HARD.usual, 'extraTired', false] : [HARD.extra, 'usedToThree', false]
    : ready.state === 'hold' || ready.state === 'easy' ? [HARD.usual, 'extraTired', false]
    : two.n === 2 && !two.ok ? [HARD.usual, 'extraUnfinished', false] : two.n < 2 ? [HARD.usual, 'two', false]
    : ready.state === 'normal' ? [HARD.extra, 'extraEarned', false] : [HARD.usual, 'extraOffered', true]
  return easier ? { limit: 1, normal, chosen: own.chosen, code: 'easierWeek', optional: false, used } : { limit: normal, normal, chosen: own.chosen, code, optional, used }
}

/** The limit the Plan page uses. A number the rider chose stands. Otherwise the plan never goes above `suggested`, the number from their own
    riding, and a third day is offered instead of added, because the number then stays steadier from week to week. */
export function steadyLimit(l: HardLimit, suggested: number): HardLimit {
  if (l.chosen) return l
  const earned = l.code === 'extraEarned', normal = Math.min(earned ? HARD.usual : l.normal, suggested)
  return { ...l, normal, limit: Math.min(l.limit, normal), optional: (earned || l.optional) && normal === HARD.usual }
}

// ---- 4. easier weeks ----
export const EASIER = { after: 3, wait: 3, hours: 2 / 3, minHours: 5, short: 0.75, daysLost: 3, lastDay: 2, /** "Too tired" this often within this many days brings the suggestion early, up to Friday. */ presses: 2, pressDays: 14, lastPressDay: 4 }
/** `week` is any day of the week that was asked about. Leaving a suggestion unanswered changes nothing and is not the same as ignoring it. */
export interface EasierAnswer { week: string; answer: 'accepted' | 'ignored' }
export interface EasierWeek { state: 'none' | 'suggested' | 'accepted' | 'ignored'; code: 'threeWeeks' | 'tooTired' | 'accepted' | 'ignored' | 'waiting' | 'tooSoon' | 'lowHours' | 'taper' | 'late'; /** Monday of this week. */ week: number; /** Full weeks in a row before this one. */ normalWeeks: number; /** "Too tired" presses in the last 14 days, since the last easier week. */ presses: number; /** The first Monday a new suggestion can come. */ nextAsk: number | null }
/** Whether to suggest an easier week, from Monday to Wednesday, after three normal weeks, or earlier after two presses of "Too tired". `usualHours` is the rider's usual week. */
export function easierWeek(days: readonly Done[], marks: readonly Mark[], answers: readonly EasierAnswer[], today: string, usualHours: number, o: { tapering?: boolean; ready?: Readiness; presses?: readonly Press[] } = {}): EasierWeek {
  const t = dayOf(today), week = mondayBefore(t), said = new Map(answers.map(a => [mondayBefore(dayOf(a.week)), a.answer])), now = said.get(week), ignored = Math.max(-Infinity, ...[...said].filter(([w, a]) => a === 'ignored' && w <= week).map(([w]) => w)), nextAsk = Number.isFinite(ignored) ? ignored + 7 * EASIER.wait : null
  const normal = (w: number) => {
    const x = days.filter(d => d.date >= w && d.date < w + 7), m = marks.filter(v => v.date >= w && v.date < w + 7), lost = new Set(m.filter(v => v.what === 'off' || v.what === 'limited').map(v => v.date)).size
    return x.length > 0 && said.get(w) !== 'accepted' && !m.some(v => v.what === 'ill') && lost < EASIER.daysLost && !(sum(x.map(d => d.hours)) <= EASIER.short * usualHours && x.filter(d => d.hard).length <= 1)
  }
  let normalWeeks = 0; while (normalWeeks < 12 && normal(week - 7 * (normalWeeks + 1))) normalWeeks++
  const eased = Math.max(-Infinity, ...[...said].filter(([w, a]) => a === 'accepted' && w < week).map(([w]) => w + 6)), presses = new Set((o.presses ?? []).map(p => dayOf(p.date)).filter(d => d <= t && d > t - EASIER.pressDays && d > eased)).size, early = presses >= EASIER.presses
  const made = (state: EasierWeek['state'], code: EasierWeek['code']): EasierWeek => ({ state, code, week, normalWeeks, presses, nextAsk })
  if (now) return made(now, now)
  if (o.tapering) return made('none', 'taper')
  if (!early && normalWeeks < EASIER.after) return made('none', 'tooSoon')
  if (nextAsk !== null && week < nextAsk) return made('none', 'waiting')
  if (!early && usualHours < EASIER.minHours && o.ready?.state !== 'easy') return made('none', 'lowHours')
  if (dowOf(t) > (early ? EASIER.lastPressDay : EASIER.lastDay) || days.filter(d => d.hard && d.date >= week && d.date <= t).length > 1) return made('none', 'late')
  return made('suggested', early ? 'tooTired' : 'threeWeeks')
}

// ---- 5. before a race ----
/** How much a race matters to the rider. A is a main race, B an important one, and C a race ridden as training. */
export type Priority = 'A' | 'B' | 'C'
export const PRIORITIES = ['A', 'B', 'C'] as const satisfies readonly Priority[]
/** Before an A race, half the usual time is in the middle of the 41 to 60 percent cut that was tested. An even share every day is a choice made here.
    Before a B race the cut is smaller and shorter. Tapers of a week or less helped in the same review, and a cut of 21 to 40 percent had a smaller and
    less certain effect, so B is a compromise that keeps more training. A C race has no taper: it takes the place of a workout. */
export const TAPER = { days: 14, short: 7, within: 28, share: 0.5, few: 3, /** Sets or intervals kept in a workout. Power stays the same. */ blocks: perWorkout(id => Math.max(2, Math.floor(LIBRARY[id].blocks / 2))),
  B: { days: 7, share: 0.7, /** One set or interval fewer. */ blocks: perWorkout(id => Math.max(Math.min(2, LIBRARY[id].blocks), LIBRARY[id].blocks - 1)) } }
/** Sets or intervals of a workout on a day before a race. */
export const taperBlocks = (id: Interval, race: 'A' | 'B') => (race === 'A' ? TAPER : TAPER.B).blocks[id]
export interface TaperDay { priority: 'A' | 'B'; date: number; /** Share of the usual hours. */ share: number; /** The race the day leads up to. */ race: number; daysToRace: number; /** No hard workout the day before the race. */ noHard: boolean }
/** The days from `today` that fall before an A or B race. An A race within four weeks of the last one gets a week instead of two. When a day falls before both,
    the larger cut counts. */
export function taper(mainRaces: readonly string[], today: string, n = 7, important: readonly string[] = []): { days: TaperDay[]; code: 'taper' | 'shortTaper' | 'none'; /** More than three main races within a year. */ many: boolean; /** The next two main races, when they are so close that the easier days run into each other. */ close: [number, number] | null } {
  const races = [...new Set(mainRaces.map(dayOf))].sort((a, b) => a - b), lesser = [...new Set(important.map(dayOf))].filter(d => !races.includes(d)).sort((a, b) => a - b), start = dayOf(today), days: TaperDay[] = [], near = races.findIndex((r, i) => r >= start && i + 1 < races.length && races[i + 1]! - r <= TAPER.days); let short = false
  for (let d = start; d < start + n; d++) {
    const next = lesser.find(r => r >= d), small = next !== undefined && next > d && next - d <= TAPER.B.days ? next : null
    if (races.includes(d) || lesser.includes(d)) continue
    const minor = () => { if (small !== null) days.push({ priority: 'B', date: d, share: TAPER.B.share, race: small, daysToRace: small - d, noHard: small - d === 1 }) }
    const i = races.findIndex(r => r >= d); if (i < 0) { minor(); continue }
    const race = races[i]!, close = i > 0 && race - races[i - 1]! <= TAPER.within
    if (race - d <= (close ? TAPER.short : TAPER.days)) { if (!days.length) short = close; days.push({ priority: 'A', date: d, share: TAPER.share, race, daysToRace: race - d, noHard: race - d === 1 || small === d + 1 }) } else minor()
  }
  return { days, code: !days.length ? 'none' : short ? 'shortTaper' : 'taper', many: races.some(r => races.filter(v => v >= r && v < r + 365).length > TAPER.few), close: near >= 0 ? [races[near]!, races[near + 1]!] : null }
}

// ---- putting them into a plan ----
/** The usual week to give planWeek() or planWithCare(), with a place for an extra day when the rider has too few usual ones. `most` counts any
    seven days, so it stays at three for a suggested limit. Otherwise an extra day late in one week would cancel the first workout of the next.
    adjustPlan() then keeps each week from Monday to Sunday within the limit. */
export function weekFor(S: UsualWeek, limit: HardLimit): UsualWeek {
  const days = S.hardDays.map(d => DAYS.indexOf(d))
  if (days.length) for (const k of [0, 1, 2, 3, 4, 5, 6].filter(k => Math.min(S.hours[k]!, S.longest) >= (S.minimumHard ?? 1)).sort((a, b) => S.hours[b]! - S.hours[a]! || a - b)) if (days.length < limit.normal && !days.some(d => [0, 1, 6].includes(Math.abs(d - k)))) days.push(k)
  return { ...S, most: limit.chosen ? limit.normal : HARD.extra, hardDays: DAYS.filter((_, k) => days.includes(k)) }
}
/** Days to keep easy, for planWeek(): the day of the check, and the day after when the rider answered or pressed, so a workout moves by at least two days. */
export const easyDays = (r: Readiness) => r.state === 'easy' && !r.anyway ? r.direct ? [dayOf(r.date), dayOf(r.date) + 1] : [dayOf(r.date)] : []

export interface AdaptedDay extends PlanDay { changed: 'easierWeek' | 'limit' | 'tired' | 'taper' | 'return' | null; /** Hours before the change. */ usualHours: number; /** Sets or intervals, when fewer than usual. */ blocks: number | null; /** The race this day leads up to, when it makes the day lighter. */ before?: 'A' | 'B' | null }
/** Makes the changes planWeek() does not know about. `total` is the hours of a usual week. It only takes hard workouts and hours away. Races and workouts the rider moved stay as they are. */
export function adjustPlan(P: readonly PlanDay[], marks: readonly Mark[], done: readonly Done[], total: number, a: { ready: Readiness; limit: HardLimit; easier: EasierWeek; taper: TaperDay[]; /** Monday of a week in which the rider added one hard day. */ extra?: number | null; /** Easier days after a break, being sick, or a main race. */ back?: readonly ReturnDay[] }): AdaptedDay[] {
  const start = P[0]!.date, week = a.easier.state === 'accepted' ? a.easier.week : NaN, inWeek = (d: number) => d >= week && d < week + 7, pinned = (d: number) => marks.some(m => m.date === d && (m.what === 'hardHere' || m.what === 'easyHere'))
  const room = new Map([...new Set(P.map(d => mondayBefore(d.date)))].map(w => [w, (w === week ? 1 : a.limit.normal) + (w === a.extra ? 1 : 0) - new Set([...done.filter(d => d.hard && d.date < start && d.date >= w), ...P.filter(d => d.date >= w && d.date < w + 7 && (d.kind === 'race' || d.kind === 'hard' && pinned(d.date)))].map(d => d.date)).size]))
  const left = (d: number) => { const w = mondayBefore(d), n = room.get(w)!; room.set(w, n - 1); return n > 0 }
  const tired = a.ready.state === 'easy' && !a.ready.anyway, quarter = (h: number) => Math.max(0.5, Math.round(4 * h) / 4)
  let backHard = 0
  const A = P.map((d): AdaptedDay => {
    const same: AdaptedDay = { ...d, changed: null, usualHours: d.hours, blocks: null }
    if (d.kind === 'race' || d.kind === 'rest' || pinned(d.date)) return same
    const t = a.taper.find(v => v.date === d.date), b = a.back?.find(v => v.date === d.date)
    let x = same
    if (d.kind === 'hard' && b && (b.noHard || b.one && backHard++ > 0)) x = { ...x, kind: 'easy', session: 'Easy', why: 'enough', changed: 'return' }
    else if (d.kind === 'hard' && (t?.noHard || !left(d.date))) x = { ...x, kind: 'easy', session: 'Easy', why: 'enough', changed: t?.noHard ? 'taper' : inWeek(d.date) ? 'easierWeek' : 'limit' }
    const cuts: [number, AdaptedDay['changed']][] = []
    if (t) cuts.push([t.share, 'taper'])
    if (b && x.kind === 'easy') cuts.push([b.share, 'return'])
    if (x.kind === 'easy' && inWeek(d.date)) cuts.push([EASIER.hours, 'easierWeek'])
    if (x.kind === 'easy' && tired && d.date >= dayOf(a.ready.date) && d.date <= dayOf(a.ready.until)) cuts.push([a.ready.easyHours, 'tired'])
    // When several apply, only the largest cut counts.
    const cut = cuts.sort((u, v) => u[0] - v[0])[0]; if (!cut) return x
    const kept = t && x.kind === 'hard' && d.session in TAPER.blocks ? taperBlocks(d.session as Interval, t.priority) : null, blocks = kept !== null && kept < LIBRARY[d.session as Interval].blocks ? kept : null
    return { ...x, hours: Math.min(d.hours, quarter(d.hours * cut[0])), changed: x.changed ?? cut[1], blocks, before: t && x.kind === 'hard' ? t.priority : null }
  })
  // A hard day that became easy gives its hours back when the week is already full.
  for (const w of room.keys()) {
    const inside = A.filter(d => mondayBefore(d.date) === w); let over = sum(done.filter(d => d.date >= w && d.date < start).map(d => d.hours)) + sum(inside.map(d => d.hours)) - total
    for (const d of inside.filter(v => v.kind === 'easy' && !pinned(v.date)).reverse()) if (over > 1e-9) { const h = Math.floor(4 * (d.hours - over) + 1e-6) / 4, hours = h < 0.5 ? 0 : h; over -= d.hours - hours; d.hours = hours; if (!hours) { d.kind = 'rest'; d.session = 'Rest'; d.why = 'full' } }
  }
  return A
}

/** Hard days, hours, and sessions of the rider, in the form the functions above need. */
export const ridden = daysRidden
/** The middle weekly hours of the last eight full weeks with riding, for a rider who has not set a usual week. */
export function usualHours(days: readonly Done[], today: string) { const m = mondayBefore(dayOf(today)), w = [...groupBy(days.filter(d => d.date >= m - 56 && d.date < m), d => mondayBefore(d.date)).values()]; return w.length ? median(w.map(x => sum(x.map(d => d.hours)))) : 0 }
