// Why each day of the plan is what it is, naming the day or the limit behind it.
import type { AdaptedDay, EasierWeek, HardLimit } from '../calc/adapt.ts'
import { dayOf, isoOf, crowd, DAYS, dowOf, isInterval, mondayBefore, START, titleOf, type Done, type Dow, type Mark, type PlanDay, type Swap, type UsualWeek } from '../calc/plan.ts'
import type { Returning } from '../calc/returning.ts'
import { day } from '../words.ts'
import { planTime } from './draw-plan.ts'
import { watts } from './format.ts'
import type { Coming, Kept, Target } from './plan-choices.ts'

export const LONG: Record<Dow, string> = { Mon: 'Monday', Tue: 'Tuesday', Wed: 'Wednesday', Thu: 'Thursday', Fri: 'Friday', Sat: 'Saturday', Sun: 'Sunday' }
export const dowName = (d: number) => LONG[DAYS[dowOf(d)]!]
export const list = (x: string[]) => x.length < 2 ? x.join('') : `${x.slice(0, -1).join(', ')}${x.length > 2 ? ',' : ''} and ${x.at(-1)}`
/** `sickFrom` is the first day of being sick that the rider has not recovered from, `swaps` the workouts put off because they were too tired. */
export interface Around { today: number; week: UsualWeek; marks: Mark[]; done: Done[]; sickFrom: number | null; swaps: Swap[]; /** The week the rules worked with. */ used: UsualWeek; limit: HardLimit; easier: EasierWeek; /** The A or B race that makes this day lighter. */ race: { date: number; priority: 'A' | 'B' } | null; /** The day of a hard workout the rider added. */ extra: number | null; /** The rider chose how many hard days a week. */ chosen: boolean; /** Easier days after a break, being sick, or a main race. */ back?: Returning | null; /** Easy until the rider says whether they do intervals. */ askFirst?: boolean }

const workoutName = (s: string) => isInterval(s) ? titleOf(s).replace('Threshold, ', '') : 'workout'
/** What being too tired on a day leads to, in one line. */
export const swapLine = (s: Swap, week: UsualWeek) => `Easy on ${dowName(s.from)}. ${s.to === null ? 'No later day fits this week, so this workout is left out.' : `The ${workoutName(s.workout)} moves to ${dowName(s.to)}, ${week.hardDays.includes(DAYS[dowOf(s.to)]!) ? 'one of your usual hard days' : 'the next day that fits'}.`}`

// Now and Plan explain the same scheduling decision, even after a change.
export function dayReason(d: PlanDay, c: Coming, k: Kept) {
  const recommendation = c.options[d.date]
  if (recommendation?.reason === 'recover' && recommendation.advice) return recommendation.advice.replace(/\.$/, '')
  if (recommendation?.reason === 'recover') return 'Your last workout was difficult or incomplete. Take an easy day before trying it again'
  if (recommendation?.reason === 'unavailable') return Math.min(c.used.hours[dowOf(d.date)]!, c.used.longest) >= (c.used.minimumHard ?? 1) ? `The other rides leave too little of your ${planTime(c.week.total)} for a complete workout` : 'There is too little time for a complete workout with recovery'
  if (c.moved.includes(d.date)) return d.kind === 'rest' ? 'Rest after your calendar change' : 'You moved this ride'
  const { today, week, marks, done, sickFrom, swaps, used, limit, easier, back, askFirst } = c, ahead = c.taper.days.find(v => v.date === d.date)
  return reason(d, c.plan, { today, week, marks, done, sickFrom, swaps, used, limit, easier, back: back?.skipped ? null : back, askFirst,
    race: ahead ? { date: ahead.race, priority: ahead.priority } : null, extra: c.extra !== null && k.extra ? dayOf(k.extra.date) : null, chosen: k.most !== null })
}

/** The reason with what made the day shorter. */
export function reason(d: PlanDay & Partial<AdaptedDay>, P: PlanDay[], a: Around): string {
  const text = cause(d, P, a), shorter = d.usualHours !== undefined && d.hours < d.usualHours && d.hours > 0
  return shorter && d.changed === 'taper' ? `${text}. Shorter before your ${a.race ? `${a.race.priority} race on ${dowName(a.race.date)}${a.race.date - d.date > 6 ? `, ${day(isoOf(a.race.date))}` : ''}` : 'race'}` : shorter && d.changed === 'tired' ? `${text}. A quarter shorter while you recover` : shorter && d.changed === 'return' && !/^Easy (while|in the)/.test(text) ? `${text}. ${a.back?.cause === 'strain' ? 'Shorter while you recover' : 'Shorter in your first days back'}`
    : d.kind === 'easy' && !d.changed && d.usualHours !== undefined && !/^(The other|Easy: the hours)/.test(text) && d.hours <= 0.75 * Math.min(a.used.hours[dowOf(d.date)]!, a.week.longest) && (d.why === 'enough' || d.why === 'between' || d.why === 'before' || d.why === 'after' || d.why === 'kept') ? `${text}. Shorter, to fit your ${planTime(a.week.total)} week` : text
}
function cause(d: PlanDay & Partial<AdaptedDay>, P: PlanDay[], a: Around): string {
  const { week } = a, start = P[0]!.date, name = dowName(d.date), usual = (v: number) => week.hardDays.includes(DAYS[dowOf(v)]!), room = (v: number) => Math.min(a.used.hours[dowOf(v)]!, week.longest), minimum = a.used.minimumHard ?? 1, marked = (v: number) => a.marks.find(m => m.date === v)?.what
  const hard = new Map<number, string>()
  for (const v of a.done) if (v.hard && v.date < start) hard.set(v.date, `${v.date === a.today ? "today's" : v.date === a.today - 1 ? "yesterday's" : `last ${dowName(v.date)}'s`} ${v.type === 'race' ? 'race' : v.type ? 'workout' : 'hard ride'}`)
  for (const v of P) if (v.kind === 'race' || v.kind === 'hard') hard.set(v.date, `${dowName(v.date)}'s ${v.kind === 'race' ? 'race' : 'workout'}`)
  const sick = a.sickFrom !== null && d.date >= a.sickFrom, before = hard.get(d.date - 1), after = hard.get(d.date + 1)

  if (d.kind === 'race') return sick ? 'Marked as a race, but you have not recovered yet' : 'Marked as a race'
  if (d.why === 'ill') return 'Marked as sick or injured'
  if (d.why === 'off') return 'Marked as unavailable'
  if (room(d.date) <= 0) return `There is no riding time on ${name}s in your usual week`
  const put = a.swaps.find(s => s.from === d.date), here = a.swaps.find(s => s.to === d.date)
  if (d.kind === 'hard') {
    if (here) return `Moved from ${dowName(here.from)}, when you were too tired`
    if (a.extra === d.date) return 'The extra hard workout you added'
    if (!usual(d.date) && a.used.hardDays.includes(DAYS[dowOf(d.date)]!)) return `Added to reach ${a.limit.normal} hard days a week`
    if (usual(d.date)) return `${name} is one of your usual hard days`
    const w = mondayBefore(d.date), missed = week.hardDays.map(v => w + DAYS.indexOf(v)).filter(v => !hard.has(v) && v !== d.date && !a.swaps.some(s => s.from === v && s.from >= start)).sort((x, y) => x - y)[0]
    if (missed === undefined) return `No other hard day is too close to ${name}`
    const next = hard.get(missed - 1) ?? hard.get(missed + 1), mark = marked(missed)
    return missed < start ? `There’s no hard ride on file for ${dowName(missed)}. ${name} is the next day that fits` : `In place of ${dowName(missed)}, ${mark === 'off' ? 'which is marked as unavailable' : mark === 'limited' ? 'which has limited time' : mark === 'ill' ? 'which is marked as sick' : room(missed) < minimum ? 'which has too little time' : next && missed - 1 !== d.date && missed + 1 !== d.date ? `which is next to ${next}` : 'which would be too close to other hard days'}`
  }
  if (put) return put.to === null ? `Too tired for a hard day. No later day fits this week, so the ${workoutName(put.workout)} is left out` : `Too tired for a hard day, so the ${workoutName(put.workout)} moved to ${dowName(put.to)}`
  if (d.changed === 'easierWeek') return 'Easier week: one hard day, and easy rides a third shorter'
  if (d.kind === 'rest') return sick ? 'No time is left in the week, and you have not recovered yet' : `The other rides of the week use up your ${planTime(week.total)}`
  if (sick) return 'Easy until you have recovered'
  if (d.why === 'back') return 'Easy for two days after being sick or injured'
  if (d.why === 'limited') return 'You marked limited time, so it is easy and an hour at most'
  if (d.why === 'full') return 'Easy: the hours left in the week are too few for a hard workout'
  if (d.changed === 'taper' && a.race?.date === d.date + 1) return `Easy the day before your ${a.race.priority} race`
  if (a.back?.days.some(v => v.date === d.date && (v.noHard || d.changed === 'return' && d.kind === 'easy' && usual(d.date)))) return a.back.cause === 'race' ? 'Easy in the days after your race' : a.back.cause === 'sick' ? 'Easy in the first days after being sick' : a.back.cause === 'strain' ? 'Easy while your heart rate is high and you are tired' : 'Easy while you get back into riding'
  if (a.askFirst) return 'Easy until you say whether you already do interval workouts'
  const rule = usual(d.date) ? ', and hard days are never back to back' : ''
  if (before && after) return `Easy between ${before} and ${after}${rule}`
  if (before || after) return `Easy ${before ? 'after' : 'before'} ${before ?? after}${rule}`
  if (a.sickFrom === d.date + 1) return 'Easy: hard workouts lost to being sick do not move to another day'
  if (!Number.isFinite(minimum)) return 'Easy riding matches your training preferences'
  if (room(d.date) < minimum) return `The shortest interval workout needs ${Math.ceil(60 * minimum)} minutes`
  if (d.changed === 'limit') {
    const w = mondayBefore(d.date), x = [...hard.keys()].filter(v => v >= w && v < w + 7).sort((p, q) => p - q), races = x.length > a.limit.normal
    if (x.length) return `Easy: ${list(x.map(v => hard.get(v)!))} ${x.length === 1 ? 'is 1 hard day' : `make ${x.length} hard days`} in that week, ${races ? `more than the ${a.limit.normal}` : 'the most'} ${a.chosen ? 'you set' : 'in your plan'}`
  }
  if (week.hardDays.length && !usual(d.date)) return `Easy: ${name} is not one of your usual hard days`
  // The seven days around this one that already hold the most hard days, the latest such stretch.
  const dates = [...hard.keys()].filter(v => v !== d.date).sort((x, y) => x - y), fullest = [0, 1, 2, 3, 4, 5, 6].map(k => dates.filter(v => v >= d.date + k - 6 && v <= d.date + k)).reduce((x, y) => y.length >= x.length ? y : x)
  if (crowd([d.date], [...dates, d.date]) > a.used.most) return `Easy: ${list(fullest.map(v => hard.get(v)!))} ${fullest.length === 1 ? 'is 1 hard day' : `make ${fullest.length} hard days`}, ${fullest.length > a.used.most ? `more than the ${a.used.most}` : 'the most'} ${a.chosen ? 'you set' : 'in your plan'} for any seven days`
  const w = mondayBefore(d.date), same = dates.filter(v => v >= w && v < w + 7 && (P.some(p => p.date === v && p.kind === 'hard') || isInterval(a.done.find(x => x.date === v)?.type ?? '')))
  return same.length ? `Easy: ${list(same.map(v => hard.get(v)!))} ${same.length === 1 ? 'is' : 'are'} all the hard work planned for this week` : 'Easy: no hard workout is due'
}

const unitOf = (t: Target) => t.type === '30/15' ? 'set' : 'interval'
/** Where the next target comes from, in one or two sentences. */
export function goalText(t: Target, ftp: number): string {
  const { code, from: s, watts: w, before, change } = t.goal, share = Math.round(100 * START[t.type]), by = Math.abs(w - before), unit = unitOf(t), on = s ? `On ${day(s.date)}, ` : '', was = s ? watts(s.watts) : ''
  const then = change === 'up' ? `so the target goes up ${by} W` : change === 'down' ? `so the target goes down ${by} W` : 'so the target stays the same', fell = s ? `${on}your power fell ${s.fade.toFixed(1)}% by the last ${unit}` : '', did = s ? `${on}you finished ${s.done} of ${s.planned} ${unit}s` : ''
  switch (code) {
    case 'first': return `There is no matching ride in the past year. The target starts at ${share}% of your FTP of ${watts(ftp)}.`
    case 'rested': return `You had ${t.goal.rested} days without a ride, so the target starts ${Math.round(100 * (1 - w / before))}% lower. Your next workout sets it again.`
    case 'highHeart': return 'Your heart rate has been higher than usual at the same power, so the target stays the same.'
    case 'step': return `The power carries over from ${workoutName(t.goal.step!)} on ${day(s!.date)}, so only the time changes.`
    case 'longGap': return `Your last one was on ${day(s!.date, true)}, more than six weeks ago, ${change === 'down' ? 'so the target starts lower' : then}.`
    case 'held': return `${on}you finished every ${unit} at an effort of ${s!.effort} out of 10, ${then}.`
    case 'light': return `${on}you finished every ${unit} at an effort of only ${s!.effort} out of 10, ${then}.`
    case 'heldTwice': return `You held your power to the end in the last two, ${then}.`
    case 'repeat': return `Keep the target at ${watts(w)} until another full workout confirms it.`
    case 'secondNeeded': return `${on}you held your power to the end. One more like it raises the target.`
    case 'raisedLately': return 'The target went up less than a week ago, so it stays the same.'
    case 'someFade': case 'fell': return `${fell}, ${then}.`
    case 'hard': case 'veryHard': return `${on}you rated the effort ${s!.effort} out of 10, ${then}.`
    case 'tired': return 'You are tired, so the target stays the same.'
    case 'cutShort': return `${did}, ${then}.`
    case 'cutTooHard': return `${did} because it was too hard, ${then}.`
    case 'cutTwice': return `The last two were cut short, ${then}.`
    case 'feelSet': return `${on}you averaged ${was} by feel, and that is the target until the next turn.`
    case 'feelLimited': return `${on}you averaged ${was} by feel, far from the ${watts(before)} expected, so the target changes by only ${by} W.`
    case 'feelCut': return `${did} by feel, so the target stays at ${watts(w)}.`
    case 'feelFell': return `${fell} in the workout by feel, so its average is not used to raise the target.`
  }
}
export const FEEL_HOW: Record<string, string> = { '30/15': 'Ride the hard parts as hard as you can hold evenly to the end of the last set.', '4 x 8': 'Ride each one as hard as you can hold evenly to the end.', '3 x 15': 'Ride each one as hard as you can hold evenly to the end.' }
