// Now.
import { intervalRide } from '../calc/interval-tags.ts'
import type { Result, RideSummary } from '../calc/evaluate.ts'
import { EFFORTS } from '../calc/facts.ts'
import { weekOf } from '../calc/answer.ts'
import { groupBy, sum } from '../calc/stats.ts'
import { workoutPower } from '../calc/workouts.ts'
import { day } from '../words.ts'
import { beatableRoads, beatCard, gainOf } from './beat.ts'
import { climbLink } from './climb-links.ts'
import { h } from './dom.ts'
import { DAYS, firstWeeks, kindCount, strip, time, trend, weekChart, weekSoFar, type WeekSoFar } from './draw-now.ts'
import { intervals } from './draw-work.ts'
import { bestShare, calendar, curve, powerCurve } from './draw-power.ts'
import { clock, daysBetween, span, watts } from './format.ts'
import { answerText, answerTitle, clearest, isNewRider, recentPair } from './now-summary.ts'
import { todayPanel } from './now-workout.ts'
import { titleOf } from './page-climbs.ts'
import { isMinor } from './page-rides.ts'
import type { Kid, Page } from './shared.ts'
import { figures, go, headed, note, noWait, pills, place, plural, rideCard, rideLine } from './shared.ts'
import type { Road } from './state.ts'
import { fastest, fastestOf, loaded, state } from './state.ts'

const RECENT = 42
type Link = [text: string, page: string]

const section = (title: string, links: Link[], ...kids: Kid[]) => h('section', {}, headed(title, { links }), ...kids)
const list = (x: string[]) => x.length < 3 ? x.join(' and ') : `${x.slice(0, -1).join(', ')}, and ${x.at(-1)}`

/** The answers come first: today, this week, fitness, one highlight, and the latest rides. The pictures behind them follow. */
export function nowPage(width: number): Page {
  const { rides, result, roads } = loaded(), today = state.source.today, week = weekSoFar(rides, today), half = width > 820, panel = half ? (width - 48) / 2 : width
  const found = highlights(rides, roads, today), [first, ...others] = found, cols = width > 700 ? Math.max(2, others.length) : 1, long = rides.filter(r => r.minutes >= 20), latest = (long.length ? long : rides).slice(0, 5), done = rides.filter(intervalRide).length
  const { top, feedback } = todayPanel(width, rides), old = result && !isNewRider(result)
  const lately = section('Latest rides', [['Rides and races', 'rides']], latest.length ? h('div', { class: 'line-rides' }, ...latest.map(rideLine)) : note('There are no rides to show yet.')), more: Link[] = [[`Workouts (${done})`, 'workouts'], [`Climbs (${roads.length})`, 'climbs']]
  return { hero: top, body: [feedback,
    h('div', { class: 'now-pair' },
      section('This week', [['Training replay', 'replay'], [`Rides (${rides.filter(r => !isMinor(r)).length.toLocaleString('en-US')})`, 'rides']], weekLead(week), h('p', { class: 'note' }, weekNote(week)), calendar(rides, today),
        h('ul', { class: 'key' }, h('li', {}, h('i', { class: 'dot easy' }), 'Ride'), h('li', {}, h('i', { class: 'dot workout' }), 'Workout (W)'), h('li', {}, h('i', { class: 'dot race' }), 'Race (R)'), h('li', {}, 'Bigger circles are longer days'))),
      progress(result, panel)),
    result && !old && soFar(rides, result, width),
    first ? h('div', { class: 'now-pair' }, section('Highlight', others.length ? [] : more, highlight(first, panel - 36)), lately) : lately,
    toBeat(cols),
    h('div', { class: 'now-pair now-review' }, section('Hours this week', [['Plan', 'plan']], weekFigures(week), weekChart(week, panel), week.earlier.length > 1 && note(`A usual week is the average of your last ${week.earlier.length}.`)), lastWorkout(rides, today, panel)),
    bestPower(rides, today, width),
    others.length > 0 && section('More highlights', more, h('div', { class: 'now-cards', style: `grid-template-columns: repeat(${cols}, minmax(0, 1fr))` }, ...others.map(f => highlight(f, (width - (cols - 1) * 18) / cols - 36))))] }
}

/** Up to three climbs whose best time may fall now, the biggest gain first. */
function toBeat(cols: number) {
  const all = [...beatableRoads()].sort((a, b) => gainOf(b[1]) - gainOf(a[1])), some = all.slice(0, Math.max(2, cols)); if (!all.length) return null
  return section('Times you could beat now', [[all.length > some.length ? `All ${all.length}` : 'Climbs', 'climbs/beat']], h('div', { class: 'now-cards', style: `grid-template-columns: repeat(${cols}, minmax(0, 1fr))` }, ...some.map(([r, b]) => beatCard(r, b))))
}

/** The hours so far, next to what is usual by this day. */
function weekLead(w: WeekSoFar) {
  const by = DAYS[w.upTo], usual = by ? w.usual[w.upTo] : undefined, gap = usual === undefined ? 0 : Math.round(w.total) - Math.round(usual)
  const text = usual === undefined ? w.usual.length ? ` so far. A usual week is ${time(w.usual[6]!)}.` : ' so far' : `${Math.abs(gap) < 5 ? ' so far, about the same as usual' : `, ${time(Math.abs(gap))} ${gap > 0 ? 'more' : 'less'} than usual`} by ${by}`
  return h('p', { class: 'now-lead' }, h('b', {}, w.total ? time(w.total) : '0 min'), text)
}
function weekFigures(w: WeekSoFar) {
  const by = w.upTo >= 0 ? DAYS[w.upTo]! : ''
  return figures([w.total ? time(w.total) : '0 min', 'so far'], ...(w.usual.length ? [...(by && w.upTo < 6 ? [[time(w.usual[w.upTo]!), `usual by ${by}`] as [string, string]] : []), [time(w.usual[6]!), 'usual full week'] as [string, string]] : []))
}
function weekNote(w: WeekSoFar) {
  const r = w.rides.flat(), commutes = sum(r.filter(v => v.commute).map(v => v.minutes)), race = kindCount(r, 'race'), work = kindCount(r, 'workout'), hard = [race && plural(race, 'race'), work && plural(work, 'workout')].filter(v => typeof v === 'string')
  return `${r.length ? `${plural(r.length, 'ride')} since Monday${hard.length ? `, including ${hard.join(' and ')}` : ''}.` : 'No rides since Monday.'}${commutes ? ` Commutes are ${time(commutes)} of these hours. The plan does not count them.` : ''}`
}

/** What a new rider has done, week by week. */
function soFar(rides: RideSummary[], r: Result, width: number) {
  const first = rides.at(-1)!, now = weekOf(state.source.today), ok = new Set(r.weeks.filter(w => w.status === 'ok').map(w => w.week)), weeks = Array.from({ length: Math.max(1, now - first.week) }, (_, i) => first.week + i), done = rides.filter(intervalRide).length, races = rides.filter(v => v.race).length
  return section('Riding so far', [], figures([String(rides.length), rides.length === 1 ? 'ride' : 'rides'], [time(sum(rides.map(v => v.minutes))), `since ${day(first.date)}`], ...(done ? [[String(done), done === 1 ? 'workout' : 'workouts'] as [string, string]] : []), ...(races ? [[String(races), races === 1 ? 'race' : 'races'] as [string, string]] : [])),
    firstWeeks(weeks.map(week => ({ week, minutes: sum(rides.filter(v => v.week === week).map(v => v.minutes)), steady: ok.has(week) })), width))
}

function progress(result: Result | null, width: number) {
  const c = result && clearest(result), known = Number.isFinite(c?.answer.change ?? NaN)
  const all = section('Fitness', [['Fitness progress', 'better']],
    h('h3', { class: 'now-value' }, answerTitle(result)), h('p', {}, answerText(result, state.source.today)), !known && noWait(loaded().rides),
    c && result && trend(result, c, width, false))
  all.classList.add('now-fitness'); return all
}

function lastWorkout(rides: RideSummary[], today: string, width: number) {
  const workout = rides.find(r => r.date <= today && intervalRide(r))
  if (workout && !workout.facts?.workout) return section('Last workout', [['Workouts', 'workouts']], rideCard(workout),
    note('You tagged this ride as intervals on Intervals.icu. Develo needs measured repeats to compare power.'))
  const pair = recentPair(rides, today)
  if (!pair) {
    return section('Last workout', [['Workouts', 'workouts']], note('When a ride includes a recognizable set of intervals, you’ll see it here.'))
  }
  const { latest, before } = pair, w = latest.facts!.workout!
  const change = before ? Math.round(workoutPower(w) - workoutPower(before.facts!.workout!)) : 0
  const link = (r: RideSummary) => h('a', { href: go('ride/' + r.id) }, day(r.date, r.date.slice(0, 4) !== today.slice(0, 4)))
  const powers = (r: RideSummary) => r.facts!.workout!.blocks.map(b => b.w)
  const sets = w.blocks.some(b => b.reps > 1)
  const peak = (r: RideSummary) => Math.round(Math.max(...r.facts!.workout!.blocks.map(b => b.hr).filter(Number.isFinite)))
  const hr = peak(latest), same = before && Number.isFinite(hr) && hr === peak(before)
  return section('Last workout', [['Workouts', 'workouts']],
    h('h3', { class: 'now-value' }, w.label.replace(/(\d) x (\d)/, '$1 × $2'), ' · ', watts(workoutPower(w))),
    h('p', {}, link(latest), ` ${place(latest)}. `, before && (change === 0 ? 'You held the same power as on ' : `You averaged ${Math.abs(change)} W ${change > 0 ? 'more' : 'less'} than on `), before && link(before), before && '.', same && ` Peak heart rate during the intervals was ${hr} bpm both times.`),
    intervals([...(before ? [{ name: day(before.date), css: 'earlier' as const, end: day(before.date), y: powers(before) }] : []),
      { name: day(latest.date), css: 'easy', end: day(latest.date), y: powers(latest) }], width, sets ? 'set' : 'interval'))
}

type Where = 'in' | 'out' | 'both'
let where: Where = 'both', whereFor = ''
/** Indoor and outdoor bests are kept apart, as on the progress page, unless the rider asks for both. */
function bestPower(rides: RideSummary[], today: string, width: number): HTMLElement {
  const power = rides.filter(r => r.facts), isLate = (r: RideSummary) => daysBetween(r.date, today) < RECENT, late = power.filter(isLate), count = (x: RideSummary[]) => x.filter(r => r.indoor).length, base = late.length ? late : power, two = count(power) > 0 && count(power) < power.length
  if (whereFor !== state.source.id) { whereFor = state.source.id; where = 2 * count(base) >= base.length ? 'in' : 'out' }
  const pick = power.filter(r => where === 'both' || r.indoor === (where === 'in')), name = where === 'both' ? '' : where === 'in' ? ' indoors' : ' outdoors', all = curve(`Your best ever${name}`, 'gold', pick), now = curve(`Last six weeks${name}`, 'easy', pick.filter(isLate)), fresh = all.points.filter(b => now.points.some(r => r.secs === b.secs && r.watts === b.watts)).map(b => b.secs), every = fresh.length > 0 && fresh.length === all.points.length
  const el = section('Best power', [['Fitness profile', 'better/profile']], two && pills('Where you rode', where, [['in', 'Indoors'], ['out', 'Outdoors'], ['both', 'Both']], k => { where = k; const made = bestPower(rides, today, width); el.replaceWith(made); made.querySelector<HTMLElement>('[aria-pressed=true]')?.focus({ preventScroll: true }) }),
    h('p', {}, bestText(all.points, now.points, fresh, name)), every ? powerCurve([all], width, !name) : bestShare(all, now, width, name), !name && note('Indoor and outdoor power can come from different meters, so the two are not always comparable.'))
  el.classList.add('now-best'); return el
}
function bestText(all: { secs: number; watts: number }[], late: { secs: number; watts: number }[], fresh: number[], name: string) {
  if (!late.length) return `There are no rides with power${name} in the last six weeks.`
  if (fresh.length === all.length) return `All of your best power${name} is from the last six weeks.`
  const mins = fresh.filter(v => v >= 60).map(v => String(v / 60)), short = fresh.filter(v => v < 60).map(String), names = [...(short.length ? [`${list(short)} seconds`] : []), ...(mins.length ? [`${list(mins)} ${mins.length === 1 && mins[0] === '1' ? 'minute' : 'minutes'}`] : [])]
  if (fresh.length) return `Your best power ever${name} for ${names.join(' and for ')} is from the last six weeks.`
  const near = all.flatMap(b => { const r = late.find(v => v.secs === b.secs); return r ? [{ secs: b.secs, share: r.watts / b.watts }] : [] }).sort((a, b) => b.share - a.share)[0]!
  return `The last six weeks came closest to your best${name} at ${span(near.secs)}, with ${Math.floor(100 * near.share)}% of the power.`
}

const WATTS = [5, 10, 20, 50, 100, 200, 500]
interface Highlight { kind: 'climb' | 'workout' | 'easy'; type: string; date: string; title: string; text: string; href: string; best: string | null; caption: string; points: { date: string; y: number; title: string; mark?: boolean }[]; unit: string; steps: number[] }

const highlight = (f: Highlight, width: number) => h('a', { class: `now-card now-${f.kind}`, href: f.href }, h('span', { class: 'now-type' }, h('span', {}, `${f.type}, ${day(f.date)}`), f.best && h('span', { class: 'mark' }, f.best)), h('b', {}, f.title), h('span', { class: 'now-text' }, f.text), strip(f.points, f.kind, width, `${f.caption} ${f.text}`, !!f.best, f.unit, f.steps), h('span', { class: 'now-caption' }, f.caption))

/** Up to three things from the last six weeks: new bests first, then how the latest climb and workout compare. */
function highlights(rides: RideSummary[], roads: Road[], today: string): Highlight[] {
  const isNew = (date: string) => daysBetween(date, today) < RECENT, x = [climbOf(roads, isNew), powerOf(rides, isNew, today), workoutOf(rides, isNew), longOf(rides, isNew, today)].filter(v => v !== null)
  return [...x.filter(v => v.best), ...x.filter(v => !v.best)].slice(0, 3)
}

const lapse = (secs: number) => secs < 60 ? `${plural(Math.round(secs), 'second')}` : clock(secs)
function climbOf(roads: Road[], isNew: (date: string) => boolean): Highlight | null {
  const seen = roads.filter(r => r.times.length > 1 && isNew(r.times[0]!.ride.date)).map(r => {
    const best = fastest(r), before = fastestOf(r.times.filter(t => t.ride.date < best.ride.date))
    return { r, best, before: before && isNew(best.ride.date) && Math.round(before.climb.secs - best.climb.secs) >= 1 ? before : undefined }
  }).sort((a, b) => Number(!!b.before) - Number(!!a.before) || Number(b.r.named) - Number(a.r.named) || b.r.times.length - a.r.times.length)[0]
  if (!seen) return null
  const { r, best, before } = seen, it = before ? best : r.times[0]!, gap = Math.round(it.climb.secs - best.climb.secs), name = titleOf(r)
  return { kind: 'climb', type: 'Climb', date: it.ride.date, title: `${name}: ${clock(it.climb.secs)}`, best: before ? 'Best time' : null, href: climbLink(r, it, before ?? best), unit: 'Minutes', steps: [0.5, 1, 2, 5, 10, 20],
    text: before ? `${lapse(before.climb.secs - best.climb.secs)} faster than your best before that, ${clock(before.climb.secs)}.` : gap ? `${lapse(gap)} slower than your best, ${clock(best.climb.secs)}.` : `Level with your best of ${r.times.length} times.`,
    caption: `Each dot is one of ${r.times.length} times, and lower is faster.`, points: r.times.map(t => ({ date: t.ride.date, y: t.climb.secs / 60, title: `${clock(t.climb.secs)}, ${day(t.ride.date, true)}`, mark: t === it })) }
}

function powerOf(rides: RideSummary[], isNew: (date: string) => boolean, today: string): Highlight | null {
  const found = EFFORTS.flatMap(secs => [true, false].flatMap(indoor => {
    const v = rides.filter(r => r.indoor === indoor).flatMap(r => { const w = r.facts?.efforts.find(e => e.secs === secs)?.watts; return w && w > 0 ? [{ r, w }] : [] }), top = v.reduce<typeof v[number] | null>((a, b) => !a || b.w > a.w ? b : a, null); if (!top || !isNew(top.r.date)) return []
    const before = v.filter(p => p.r.date < top.r.date); if (before.length < 5) return []
    const old = before.reduce((a, b) => b.w > a.w ? b : a); return Math.round(top.w) > Math.round(old.w) ? [{ secs, v, top, old }] : []
  })).sort((a, b) => Number(b.secs >= 300) - Number(a.secs >= 300) || b.top.w / b.old.w - a.top.w / a.old.w)[0]
  if (!found) return null
  const { secs, v, top, old } = found, year = v.filter(p => daysBetween(p.r.date, today) < 365), long = daysBetween(year.at(-1)!.r.date, today) > 120, groups = [...groupBy(year, p => long ? p.r.date.slice(0, 7) : String(p.r.week)).values()].map(g => g.reduce((a, b) => b.w > a.w ? b : a))
  return { kind: 'easy', type: 'Power', date: top.r.date, title: `${watts(top.w)} for ${span(secs)}`, best: `Best ${place(top.r)}`, unit: 'Watts', steps: WATTS, href: go(`ride/${top.r.id}`), text: `${Math.max(1, Math.round(top.w - old.w))} W more than your best ${place(top.r)} before that, from ${day(old.r.date, true)}.`,
    caption: `Each dot is your best ${place(top.r)} for ${span(secs)} in one ${long ? 'month' : 'week'}.`, points: groups.map(p => ({ date: p.r.date, y: p.w, title: `${watts(p.w)}, ${day(p.r.date, true)}`, mark: p === top })) }
}

function workoutOf(rides: RideSummary[], isNew: (date: string) => boolean): Highlight | null {
  const power = (r: RideSummary) => workoutPower(r.facts!.workout!), kinds = [...groupBy(rides.filter(r => r.facts?.workout && !r.race && !r.commute), r => `${r.facts!.workout!.kind} ${r.indoor}`).values()].filter(v => v.length > 1 && isNew(v[0]!.date)).map(v => {
    const top = v.reduce((a, r) => power(r) > power(a) ? r : a), before = v.filter(r => r.date < top.date); return { v, top, isBest: before.length > 1 && isNew(top.date) }
  }).sort((a, b) => Number(b.isBest) - Number(a.isBest) || b.v[0]!.date.localeCompare(a.v[0]!.date))[0]
  if (!kinds) return null
  const { v, top, isBest } = kinds, it = isBest ? top : v[0]!, w = it.facts!.workout!, gap = Math.round(power(top) - power(it)), old = v.filter(r => r.date < it.date), prior = old.length ? Math.max(...old.map(power)) : NaN, kind = w.kind === '30/15' ? '30/15 workouts' : `workouts like this one`
  return { kind: 'workout', type: 'Workout', date: it.date, title: `${w.label} at ${watts(power(it))}`, best: isBest ? `Highest ${place(it)}` : null, unit: 'Watts', steps: WATTS, href: go(`ride/${it.id}`),
    text: isBest ? `${Math.round(power(it) - prior)} W more than any earlier one of this kind ${place(it)}.` : it === top ? old.length ? `${Math.round(power(it) - prior)} W more than the only earlier one ${place(it)}, from ${day(old[0]!.date, true)}.` : `The highest of ${v.length}.` : gap ? `${gap} W below your highest ${place(it)}, from ${day(top.date, true)}.` : `The same power as your highest ${place(it)}, from ${day(top.date, true)}.`, caption: `Each dot is one of ${v.length} ${it.indoor ? 'indoor' : 'outdoor'} ${kind}.`, points: v.map(r => ({ date: r.date, y: power(r), title: `${watts(power(r))}, ${day(r.date, true)}`, mark: r === it })) }
}

function longOf(rides: RideSummary[], isNew: (date: string) => boolean, today: string): Highlight | null {
  const top = rides.filter(r => isNew(r.date)).reduce<RideSummary | null>((a, r) => !a || r.minutes > a.minutes ? r : a, null), first = rides.at(-1); if (!top || !first || top.minutes < 90 || daysBetween(first.date, top.date) < 90) return null
  const as = rides.find(r => r.date < top.date && Math.round(r.minutes) >= Math.round(top.minutes)); if (as && daysBetween(as.date, top.date) < 90) return null
  const weeks = [...groupBy(rides.filter(r => daysBetween(r.date, today) < 183), r => String(r.week)).values()].map(g => g.reduce((a, b) => b.minutes > a.minutes ? b : a))
  return { kind: 'easy', type: 'Long ride', date: top.date, title: `${time(top.minutes)} in one ride`, best: as ? 'Longest in months' : 'Longest ever', unit: 'Hours', steps: [0.5, 1, 2, 5, 10], href: go(`ride/${top.id}`), text: as ? `Your longest ride since ${day(as.date, true)}.` : 'Longer than any earlier ride.', caption: 'Each dot is the longest ride of one week.', points: weeks.map(r => ({ date: r.date, y: r.minutes / 60, title: `${time(r.minutes)}, ${day(r.date, true)}`, mark: r === top })) }
}
