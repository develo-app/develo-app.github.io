// The rider on screen, their climbs, and the small choices made on each page.
import { asRidden } from '../calc/planned.ts'
import { firstPartOf, sameRoad, type Climb } from '../calc/climbs.ts'
import { evaluate, summarize, type Comparison, type Result, type RideSummary } from '../calc/evaluate.ts'
import { withoutCopies, withoutSpikes } from '../calc/clean.ts'
import { countStep } from './count.ts'
import { allAttempts } from '../calc/attempts.ts'
import { timedClimb, timedMiss, worldOf } from '../calc/places.ts'
import { groupBy } from '../calc/stats.ts'
import { titlesOf } from './climb-names.ts'
import { height } from './format.ts'
import type { LocalRides } from './local.ts'
import { idsOf } from './same-ride.ts'
import { climbNames, meterOf, raceMarks, riderSettings, saveClimbNames, saveRace } from './settings.ts'
import { demoClimbName, demoWeeks, ftpNow, localDate, RIDERS, type Rider } from '../demo.ts'

/** One road, with every time it was ridden, newest first. */
export interface Road { id: string; climb: Climb; indoor: boolean; where: string; name: string; named: boolean; /** Named from the list of timed climbs. */ timed?: boolean; /** The first part of a named climb. */ part?: boolean; /** Links to climbs that turned out to be this one. */ also?: string[]; times: { readonly id: string; ride: RideSummary; climb: Climb }[] }
export interface Loaded { rides: RideSummary[]; result: Result | null; roads: Road[] }
/** `ftp` is the threshold power in use: the rider's own when they entered one, otherwise `estimate`. `meterFound` is the date of a new meter that came with the rides. */
export interface Source { id: string; label: string; about: string; /** Whether a ride came marked as a race, before the rider's own marks. */ asRecorded: (ride: string) => boolean; readonly ftp: number; estimate: number; today: string; own: boolean; /** Nothing in the rides gives an estimate, so `estimate` is only a number to begin with. */ guess?: boolean; meterFound?: string; archive?: Pick<LocalRides, 'rides' | 'missingDates' | 'meterScope' | 'rollingFtp'>; load: () => { rides: RideSummary[]; result: Result | null }; /** For a made-up rider, whose rides are worked out when they are first needed. */ demo?: Demo }
/** `more` reads one week and is false once all are read. `take` puts in rides that were worked out elsewhere. */
export interface Demo { ready: () => boolean; more: () => boolean; take: (rides: RideSummary[]) => void }
/** The rides with the rider's own race marks, which count more than what came with a ride. */
export function withRaces(rider: string, rides: RideSummary[]): RideSummary[] {
  const marks = raceMarks(rider); return Object.keys(marks).length ? rides.map(r => Object.hasOwn(marks, r.id) && marks[r.id] !== r.race ? { ...r, race: marks[r.id]! } : r) : rides
}
/** A rider whose settings are followed wherever their numbers are used. The rides are read once. */
export function makeSource(s: Omit<Source, 'ftp' | 'load' | 'asRecorded'>, read: () => RideSummary[]): Source {
  let rides: RideSummary[] | null = null
  const made: Source = { ...s, get ftp() { return riderSettings(made.id).threshold?.watts ?? made.estimate }, asRecorded: id => (rides ??= read()).find(r => r.id === id)?.race ?? false, load: () => { const all = withRaces(s.id, rides ??= read()).map(asRidden); return { rides: all, result: evaluate(all, s.today, { meterChanged: meterOf(s.id, s.meterFound) }) } } }
  return made
}
/**
 * Puts the rider's own rides first in the list, or takes them out of it. New rides go into the source that is there already, so
 * the filters and other choices made on the pages stay. With `show` the rider's own rides come on screen.
 */
export function setOwn(s: Source | null, show = false) {
  const was = sources[0]!.own ? sources[0]! : null; cache.delete('own')
  if (s && was) { const { about, estimate, guess, today, meterFound, archive, asRecorded, load } = s; Object.assign(was, { about, estimate, guess, today, meterFound, archive, asRecorded, load }) }
  else if (s) sources.unshift(s)
  else if (was) { sources.shift(); if (state.source === was) choose(pickedRider() ?? sources[0]!) }
  if (s && show && !state.source.own) choose(sources[0]!)
}
/** The rides of a made-up rider, which end near the date on this device. ui/demo-read.ts reads them ahead of time. Anything that asks for them earlier gets them at once, but the page then waits. */
function demoSource(p: Rider): Source {
  const today = localDate(), weeks = demoWeeks(p, today); let read: RideSummary[] = [], ready = false
  const more = () => { if (ready) return false; const week = weeks.next(); if (week.done) ready = true; else read.push(...week.value.map(summarize)); return !ready }
  const take = (rides: RideSummary[]) => { if (!ready) { read = rides.sort((a, b) => a.date.localeCompare(b.date)); ready = true } }
  return makeSource({ id: p.id, label: p.label, about: p.about, estimate: ftpNow(p), today, own: false, demo: { ready: () => ready, more, take } }, () => { while (more()); return read })
}
export const sources: Source[] = RIDERS.map(demoSource)

export type Filter = 'all' | 'races' | 'workouts' | 'indoors' | 'outdoors'
export const state = { source: sources[0]!, against: 'year' as Comparison['id'], show: 'counted' as 'counted' | 'left' | 'all', week: null as number | null, limit: 12, noPower: false, filter: 'all' as Filter, small: false, rideLimit: 24, once: false }
export function choose(s: Source) { Object.assign(state, { source: s, against: 'year', show: 'counted', week: null, limit: 12, noPower: false, filter: 'all', small: false, rideLimit: 24, once: false }) }

const PICKED = 'develo.demoRider'
/** The made-up rider the visitor chose. Until there is one, the bare address opens the welcome page. */
export const pickedRider = () => { try { const id = localStorage.getItem(PICKED); return sources.find(s => s.id === id && !s.own) } catch { return undefined } }
export function pickRider(s: Source) {
  choose(s)
  if (!s.own) countStep('made-up rider')
  if (!s.own) try { localStorage.setItem(PICKED, s.id) } catch { /* the welcome page is shown again next time */ }
}

/** Marks a ride of the rider on screen as a race, or as none. The mark is dropped when it says the same as the recording. False when it cannot be kept. */
export function markRace(ride: string, race: boolean) {
  // A ride with a copy always gets a mark, because the copy can say something else.
  const ok = saveRace(state.source.id, ride, race === state.source.asRecorded(ride) && idsOf(ride).length < 2 ? null : race); if (ok) cache.delete(state.source.id); return ok
}
// Names the rider gave, kept in this browser.
export function nameClimb(road: Road, name: string) {
  const rest = climbNames().filter(n => !sameRoad(n.climb as Climb, road.climb)), d = road.climb.detail
  if (name.trim()) rest.push({ name: name.trim().slice(0, 60), climb: { meters: road.climb.meters, gain: road.climb.gain, shape: road.climb.shape, detail: { from: d?.from ?? null, to: d?.to ?? null } } })
  const ok = saveClimbNames(rest)
  labelAll(loaded().roads, state.source.own); for (const k of cache.keys()) if (k !== state.source.id) cache.delete(k)
  return ok
}
/** The names given to climbs of the rider on screen, and how many belong to other riders' climbs. */
export function givenNames() {
  const all = climbNames().map(n => ({ name: n.name, road: loaded().roads.find(r => sameRoad(n.climb as Climb, r.climb)) })), mine = all.flatMap(n => n.road ? [{ name: n.name, road: n.road }] : [])
  return { mine, others: all.length - mine.length }
}
/** Names every road, then those that are the first part of a named one. */
function labelAll(roads: Road[], own: boolean) {
  roads.forEach(r => label(r, own))
  // One timed climb can't be two roads: the name stays only with the road that fits it clearly best.
  for (const x of groupBy(roads.filter(r => r.timed), r => r.name).values()) if (x.length > 1) {
    x.sort((a, b) => timedMiss(a.climb) - timedMiss(b.climb)); const clear = timedMiss(x[0]!.climb) * 2 <= timedMiss(x[1]!.climb)
    for (const r of clear ? x.slice(1) : x) { r.named = r.timed = false; r.name = plainName(r) }
  }
  for (const r of roads) if (!r.named) { const whole = roads.find(v => v.named && v.indoor === r.indoor && firstPartOf(r.climb, v.climb)); if (whole) { r.name = `First part of ${whole.name}`; r.part = true } }
  for (const [r, title] of titlesOf(roads)) r.name = title
}
const plainName = (r: Road) => `${height(r.climb.gain)} climb`
function label(r: Road, mine: boolean) {
  const own = climbNames().find(n => sameRoad(n.climb as Climb, r.climb))?.name, ride = r.times.at(-1)!.ride, timed = !own && mine && r.indoor ? timedClimb(r.climb) : null
  const known = own ?? timed ?? (mine ? null : demoClimbName(ride.name, r.climb.gain))
  r.part = false; r.named = !!known; r.timed = !!timed; r.name = known ?? plainName(r)
  r.where = r.indoor ? worldOf(r.climb.detail?.from) ?? 'Indoors' : ride.name
}

const cache = new Map<string, Loaded>()
/** Works everything out again after a setting has changed. */
export const refresh = () => cache.clear()
export function loaded(s = state.source): Loaded {
  let v = cache.get(s.id)
  if (!v) {
    const got = s.load(), result = got.result, mine = riderSettings(s.id).threshold, rides = withoutSpikes(withoutCopies(got.rides))
      // Attempts are cut to the same stretch of road below, so the climbs are copied and the rides stay as they were read.
      .map(r => ({ ...r, ...(mine && r.date >= mine.from ? { ftp: mine.watts } : {}), climbs: r.climbs.map(c => ({ ...c })) })), roads: Road[] = []; rides.sort((a, b) => (b.start ?? b.date).localeCompare(a.start ?? a.date))   // newest first
    // Laps of the same climb in one ride count from the last one back, as rides do.
    for (const ride of rides) for (const climb of [...ride.climbs].sort((a, b) => b.start - a.start)) {
      if (!climb.detail) continue
      const r = roads.find(x => x.indoor === ride.indoor && sameRoad(climb, x.climb))
      // Save the original start before shareGates moves it. No coordinates or rider-given names go into links.
      const time = { id: `${ride.id}-${climb.start}`, ride, climb }
      if (r) r.times.push(time)
      else roads.push({ id: time.id, climb, indoor: ride.indoor, where: '', name: '', named: false, times: [time] })
    }
    const names = climbNames(), every = allAttempts(roads, rides, c => names.some(n => sameRoad(n.climb as Climb, c)))
    for (const r of every) r.id = r.times.at(-1)!.id  // A new ride leaves the oldest attempt's link intact.
    labelAll(every, s.own); v = { rides, result, roads: every }; cache.set(s.id, v)
  }
  return v
}
/**
 * The part of a climb link that names one attempt, in its present form. The start of a made-up ride's climb can move by some
 * seconds as the weeks pass, so the nearest climb of the same ride is used. The same helps when another copy of an own ride has
 * taken the place of the one in the link.
 */
export function presentTime(id: string): string {
  const [, was, start] = /^(.*)-(\d+)$/.exec(id) ?? []; if (!was) return id
  const ride = idsOf(was)[0]!, found = loaded().roads.flatMap(r => r.times).filter(t => t.ride.id === ride), off = (t: { climb: Climb; id: string }) => Math.abs(Number(t.id.slice(ride.length + 1)) - Number(start))
  return found.filter(t => off(t) <= 120).sort((a, b) => off(a) - off(b))[0]?.id ?? id
}
export const roadOf = (c: Climb) => loaded().roads.find(r => r.times.some(t => t.climb === c))
export const fastestOf = (times: Road['times']) => times.reduce<Road['times'][number] | undefined>((a, t) => !a || t.climb.secs < a.climb.secs ? t : a, undefined)
export const fastest = (r: Road) => fastestOf(r.times)!
