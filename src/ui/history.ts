// A replay is a fresh application of the current planner to a past morning.
// No settings, written plans or feedback from the live browser enter this path.
import { intervalRide } from '../calc/interval-tags.ts'
import { withoutCopies, withoutSpikes } from '../calc/clean.ts'
import { enduranceRide } from '../calc/endurance.ts'
import { evaluate, type RideSummary } from '../calc/evaluate.ts'
import { HARD_SECS } from '../calc/facts.ts'
import { LIBRARY } from '../calc/library.ts'
import { dayOf, daysRidden, dowOf, isoOf, mondayBefore, perWorkout } from '../calc/plan.ts'
import { groupBy, median, sum } from '../calc/stats.ts'
import type { Focus } from '../calc/training.ts'
import { workoutId, workoutPower } from '../calc/workouts.ts'
import { comingWeek, defaultPlan, workoutOn } from './plan-choices.ts'
import { dayReason, dowName, list } from './plan-words.ts'

export interface Archive {
  rides: RideSummary[]
  today: string
  meterChanged?: string
  missingDates?: string[]
}
export type ReplayGoal = Exclude<Focus, 'sprint' | 'sit'>
const valid = (n: number | undefined): n is number => n !== undefined && n > 0 && Number.isFinite(n)
const latest = (a: RideSummary, b: RideSummary) => (b.start ?? b.date).localeCompare(a.start ?? a.date) || b.id.localeCompare(a.id)

// Apply the cutoff BEFORE deduplication, power checks, FTP and the usual week.
// Even another recording that overlaps midnight cannot rewrite yesterday.
export function beforeMorning(archive: Archive, date: string) {
  const past = archive.rides.filter(r => r.date < date).sort(latest)
  const rides = withoutSpikes(withoutCopies(past))
  const last = past.find(r => valid(r.ftpAfter) || valid(r.ftp))
  const ftp = last && (valid(last.ftpAfter) ? last.ftpAfter : last.ftp)
  const meterChanged = archive.meterChanged && archive.meterChanged < date ? archive.meterChanged : undefined
  return { date, rides, ftp, ftpDate: last?.date, meterChanged }
}

export function replayMorning(archive: Archive, date: string, focus: ReplayGoal = 'usual') {
  const { rides, ftp, ftpDate } = beforeMorning(archive, date)
  if (!rides.length || !valid(ftp)) return null
  const k = defaultPlan()
  k.training.focus = focus
  k.training.noSprints = true
  k.knows = true   // the replay assumes that the rider already does intervals
  const c = comingWeek(k, rides, { today: date, ftp }), d = c.plan[0]!
  const workout = workoutOn(d, c)
  const recent = c.done.filter(r => r.date >= c.today - 7)
  const lastHard = Math.max(...c.done.filter(r => r.hard).map(r => r.date))
  const counted = recent.filter(r => r.hard && r.date >= mondayBefore(c.today)).map(r => r.date).sort((a, b) => a - b)
  const atLimit = d.changed === 'limit' && counted.length >= c.limit.limit
  const reason = atLimit
    ? `Develo counted ${list(counted.map(dowName))} toward this week’s limit of ${c.limit.limit} hard ${c.limit.limit === 1 ? 'day' : 'days'}.`
    : d.why === 'none' && !c.used.hours[dowOf(d.date)]
    ? 'The schedule inferred from earlier rides leaves this day free.'
    : dayReason(d, c, k).replace(/^Easy: /, '').replace(/^./, v => v.toUpperCase()) + '.'
  // Compute the fixed-power alternatives before looking up anything ridden that day.
  const estimates = perWorkout(id => LIBRARY[id].increment ? c.goals[id].watts : null)
  // The calendar-week limit and the rolling seven-day ceiling can differ.
  return { date, ftp, ftpDate, workout, reason, estimates, weeks: c.suggested.weeks,
    allowance: c.limit.limit, rollingLimit: c.used.most,
    outlook: c.plan.map(p => p.kind),
    rideCount: rides.length, hours: sum(recent.map(r => r.hours)), hard: recent.filter(r => r.hard).length,
    lastHard: Number.isFinite(lastHard) ? isoOf(lastHard) : null,
    missing: archive.missingDates?.filter(v => v >= isoOf(c.today - 56) && v < date).length ?? 0 }
}
export type Morning = NonNullable<ReturnType<typeof replayMorning>>

// Keep observed outcomes separate. A missing recording is never proof of rest.
export function recordedDay(archive: Archive, date: string) {
  const rides = withoutCopies(archive.rides.filter(r => r.date === date)).sort(latest)
  const day = daysRidden(rides)[0]
  const intervals = rides.filter(intervalRide)
  const missing = archive.missingDates?.filter(d => d === date).length ?? 0
  const race = day?.type === 'race'
  const power = rides.some(r => r.facts && !r.commute)
  // If there was also a short spin, show the ride that accounts for the hard day.
  const above = rides.find(r => !r.commute && (r.facts?.above ?? 0) >= HARD_SECS)
  const main = rides.find(r => r.race && !r.commute) ?? intervals.find(r => r.facts?.workout) ?? intervals[0] ?? above ??
    rides.find(r => !r.commute && r.facts) ?? rides.find(r => !r.commute) ?? rides[0]
  const kind = race ? 'Race' : intervals.length ? 'Intervals' : day?.hard ? 'Hard ride'
    : day ? power ? 'Ride' : 'No power' : rides.length ? 'Commute' : missing ? 'Missing file' : 'No recording'
  return { rides, day, intervals, missing, race, power, kind, main }
}
export type RecordedDay = ReturnType<typeof recordedDay>

// The opening row is frozen on Monday morning. Each subsequent recommendation
// uses its own cutoff. In blind mode even later *plans* would reveal later rides.
export function replayWeek(archive: Archive, selected: number, show: boolean, morning: (date: string) => Morning | null) {
  const monday = mondayBefore(selected)
  const through = show ? Math.min(monday + 6, dayOf(archive.today) - 1) : selected
  const opening = morning(isoOf(monday))
  const days = Array.from({ length: 7 }, (_, i) => {
    const date = monday + i, key = isoOf(date)
    const plan = date <= through ? morning(key) : null
    const recorded = show && date <= through ? recordedDay(archive, key) : null
    return { date, opening: opening?.outlook[i], plan, recorded }
  })
  const counts = {
    opening: opening ? days.filter(d => d.opening === 'hard').length : null,
    daily: days.some(d => d.plan) ? days.filter(d => d.plan?.workout.day.kind === 'hard').length : null,
    recorded: show ? days.filter(d => d.recorded?.day?.hard).length : null,
  }
  return { days, counts, through }
}

export function compareWorkout(morning: Morning, actual: RecordedDay) {
  if (actual.intervals.length !== 1 || actual.race) return null
  const found = actual.intervals[0]!.facts?.workout
  if (!found) return null
  const id = workoutId(found)
  if (!id) return null
  const w = morning.workout, sameFormat = id === w.target?.type
  const blocks = sameFormat ? w.blocks : LIBRARY[id].blocks
  const complete = found.blocks.length === blocks && found.blocks.every((b, i) => {
    const phases = LIBRARY[id].sequence[i]?.phases ?? []
    const repeats = phases.filter(([, kind]) => kind === 'work' || kind === 'sprint').length
    return b.reps === Math.max(1, repeats)
  })
  const power = Math.round(workoutPower(found))
  const fixed = sameFormat && !w.feel && valid(w.watts) && w.steps.filter(s => s.hard).every(s => s.watts === w.watts)
  // Coverage gaps on other rides do not erase a recognized interval session.
  // Keep their flags visible and withhold watt comparisons on incomplete days.
  const target = actual.missing || !complete || !valid(power) ? null : fixed ? w.watts : morning.estimates[id]
  return { sameFormat, complete, power, target, prescribed: fixed,
    difference: target === null ? null : power - Math.round(target) }
}

export function morningFitness(archive: Archive, date: string) {
  const { rides, meterChanged } = beforeMorning(archive, date)
  return evaluate(rides, date, { meterChanged })
}

// A separate look ahead, always at the reference HR known on the morning.
// One observation per date, with at least three dates on either side.
export function followUp(archive: Archive, date: string, hr: number) {
  const d = dayOf(date), from = isoOf(d - 42), to = isoOf(d + 41)
  if (to >= archive.today) return { status: 'early' } as const
  if (archive.meterChanged && archive.meterChanged >= from && archive.meterChanged <= to) return { status: 'meter' } as const
  function read(first: string, last: string) {
    const rides = withoutCopies(archive.rides.filter(r => r.date >= first && r.date <= last)).filter(enduranceRide)
    const byDate = [...groupBy(rides, r => r.date).values()].flatMap(rows => {
      const values = rows.flatMap(r => r.windows.filter(v => Math.abs(v.hr - hr) <= 3 && valid(v.w)).map(v => v.w))
      return values.length ? [median(values)] : []
    })
    return { first, last, count: byDate.length, power: byDate.length >= 3 ? Math.round(median(byDate)) : null }
  }
  const before = read(from, isoOf(d - 1)), after = read(date, to)
  return { status: 'ready', before, after } as const
}
