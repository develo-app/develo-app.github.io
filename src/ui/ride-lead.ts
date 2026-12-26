// What a ride came to, in a sentence or two at the top of its page. Everything is compared with the rides before it, so an old ride keeps its words.
import type { RideSummary } from '../calc/evaluate.ts'
import { beforeRide, steadyHeart } from '../calc/ride-review.ts'
import { workoutPower } from '../calc/workouts.ts'
import { day } from '../words.ts'
import { zoneShares } from './draw-ride.ts'
import { kindOf } from './draw.ts'
import { bpm, clock, daysBetween, distance, hours, span, watts } from './format.ts'
import { place, plural } from './shared.ts'

const nth = (n: number) => `${n}${n % 100 > 10 && n % 100 < 14 ? 'th' : ['th', 'st', 'nd', 'rd'][n % 10] ?? 'th'}`

/** One climb of the ride, with the times of the attempts before it. */
export interface Climbed { name: string; secs: number; earlier: readonly number[] }
export interface Lead { /** The most important sentence. */ lead: string; rest: string[] }

const HEART = 5, LONG = { least: 90, days: 90 }, NEAR = { days: 90, rides: 5 }, RACE = { near: 0.25, least: 2 }

/** The roads of the ride: earlier times on the same route, and meters on roads that were new. */
export interface Roads { route: { meters: number; earlier: readonly number[]; secs: number } | null; fresh: number; share: number }

export function rideLead(r: RideSummary, rides: readonly RideSummary[], climbs: readonly Climbed[], roads: Roads | null = null): Lead | null {
  const earlier = rides.filter(v => v !== r && beforeRide(v, r)), same = earlier.filter(v => v.indoor === r.indoor), kind = kindOf(r)
  const own = [kind === 'race' && race(r, same), kind === 'workout' && workout(r, same), climb(climbs), route(roads), best(r, same), longest(r, earlier)].filter(v => typeof v === 'string'), what = [effort(r), explored(roads), heart(r, same)].filter(v => typeof v === 'string')
  const all = [...own.slice(0, 3), ...what]; if (!all.length) return null
  return { lead: all[0]!, rest: all.slice(1) }
}

/** The climb with the most earlier attempts among those ridden faster than ever before. */
function climb(climbs: readonly Climbed[]) {
  const won = climbs.flatMap(c => { const before = c.earlier.length ? Math.min(...c.earlier) : NaN, by = Math.round(before) - Math.round(c.secs); return by >= 1 ? [{ ...c, by }] : [] }).sort((a, b) => b.earlier.length - a.earlier.length)[0]
  return won ? `${clock(won.secs)} on ${won.name}, ${won.by < 60 ? plural(won.by, 'second') : clock(won.by)} faster than ${won.earlier.length === 1 ? 'the time before' : 'any earlier time'}.` : null
}

/** The fastest time on a route that was ridden at least twice before. */
function route(x: Roads | null) {
  if (!x?.route || x.route.earlier.length < 2) return null
  const by = Math.round(Math.min(...x.route.earlier) - x.route.secs); return by >= 5 ? `${clock(x.route.secs)} for this ${distance(x.route.meters, 0)} route, ${by < 60 ? plural(by, 'second') : clock(by)} faster than any of the ${x.route.earlier.length} times before.` : null
}
const explored = (x: Roads | null) => x && x.fresh >= 1500 && x.share >= 0.05 ? `${distance(x.fresh)} of it were on roads you had never ridden.` : null

function workout(r: RideSummary, same: readonly RideSummary[]) {
  const w = r.facts?.workout; if (!w || r.commute) return null
  const power = Math.round(workoutPower(w)), title = `${w.label} at ${watts(power)}`
  const before = same.flatMap(v => { const o = v.facts?.workout; return o && o.kind === w.kind && !v.race && !v.commute ? [{ v, power: Math.round(workoutPower(o)) }] : [] })
  if (!before.length) return `${title}, your first workout of this kind ${place(r)}.`
  const top = before.reduce((a, b) => b.power > a.power ? b : a), gap = power - top.power
  if (gap > 0) return `${title}, ${gap} W more than ${before.length === 1 ? `the only earlier workout of this kind ${place(r)}` : `any earlier workout of this kind ${place(r)}`}.`
  return gap ? `${title}, ${-gap} W below your highest for this kind of workout ${place(r)}, from ${day(top.v.date, true)}.` : `${title}, the same as your highest for this kind of workout ${place(r)}.`
}

/** Races are compared with others of about the same length, because power falls as a race gets longer. */
function race(r: RideSummary, same: readonly RideSummary[]) {
  const np = r.facts?.np; if (!(np && np > 0)) return null
  const like = same.filter(v => v.race && v.facts && Math.abs(v.minutes / r.minutes - 1) <= RACE.near); if (like.length < RACE.least) return null
  const rank = 1 + like.filter(v => Math.round(v.facts!.np) > Math.round(np)).length
  return `${watts(np)} normalized power, your ${rank === 1 ? '' : `${nth(rank)} `}highest in ${like.length + 1} races of about this length ${place(r)}.`
}

/** The longest effort of a minute or more that beat every ride of the 90 days before. */
function best(r: RideSummary, same: readonly RideSummary[]) {
  const near = same.filter(v => v.facts && daysBetween(v.date, r.date) <= NEAR.days); if (!r.facts || near.length < NEAR.rides) return null
  const won = r.facts.efforts.filter(e => e.secs >= 60).flatMap(e => { const top = Math.max(-Infinity, ...near.flatMap(v => v.facts!.efforts.filter(o => o.secs === e.secs).map(o => o.watts))); return Number.isFinite(top) && Math.round(e.watts) > Math.round(top) ? [e] : [] }).at(-1)
  return won ? `${watts(won.watts)} for ${span(won.secs)}, your best ${place(r)} in ${NEAR.days} days.` : null
}

function longest(r: RideSummary, earlier: readonly RideSummary[]) {
  if (r.minutes < LONG.least || !earlier.some(v => daysBetween(v.date, r.date) >= LONG.days)) return null
  const as = earlier.filter(v => Math.round(v.minutes) >= Math.round(r.minutes)).reduce<RideSummary | null>((a, v) => !a || v.date > a.date ? v : a, null)
  return !as ? `${hours(r.minutes)}, longer than any earlier ride.` : daysBetween(as.date, r.date) >= LONG.days ? `Your longest ride since ${day(as.date, true)}.` : null
}

/** How hard an ordinary ride was. Workouts and races say that themselves. */
function effort(r: RideSummary) {
  const f = r.facts; if (!f || !(r.ftp > 0) || kindOf(r) !== 'easy') return null
  const z = zoneShares(f, r.ftp), total = z.reduce((a, b) => a + b, 0); if (!(total > 0)) return null
  const share = (from: number, to?: number) => z.slice(from, to).reduce((a, b) => a + b, 0) / total, hard = share(3) * f.secs / 60, easy = Math.round(100 * share(0, 2)), line = watts(0.75 * r.ftp)
  if (hard >= 10) return `${hours(hard)} of it were near your FTP or above.`
  return easy >= 80 ? `An easy ride. ${easy === 100 ? 'All' : `${easy}%`} of it was below ${line}.` : `A moderate ride. ${100 - easy}% of it was at ${line} or more.`
}

/** Only a clear difference is worth a sentence, since heat, coffee, and sleep move heart rate by a few beats. */
function heart(r: RideSummary, same: readonly RideSummary[]) {
  const h = steadyHeart(r, same.filter(v => v.facts)), gap = h ? h.hr - h.typical : 0
  return h && Math.abs(gap) >= HEART ? `At ${watts(h.watts)} your heart rate was ${bpm(h.hr)}, ${Math.abs(gap)} bpm ${gap < 0 ? 'lower' : 'higher'} than usual for that power.` : null
}
