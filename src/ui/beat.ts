// "You could beat this now": on Now, on Climbs, and on the page of a climb.
import { beatable, type Beatable } from '../calc/beatable.ts'
import type { Equipment } from '../calc/fitness-profile.ts'
import { day } from '../words.ts'
import { h } from './dom.ts'
import { clock, span, watts } from './format.ts'
import { meterOf, meterScopeOf } from './settings.ts'
import { go, place } from './shared.ts'
import { loaded, state, type Loaded, type Road } from './state.ts'

/** The rider's power meter, as every comparison of power over time needs it. */
export const riderMeter = (): Equipment => { const { id, meterFound, archive } = state.source; return { date: meterOf(id, meterFound), scope: meterScopeOf(id, meterFound, archive?.meterScope) } }

const kept = new WeakMap<Loaded, Map<Road, Beatable>>()
/** Every climb that could be beaten now. It is worked out once for the rides on screen. */
export function beatableRoads(): ReadonlyMap<Road, Beatable> {
  const all = loaded(); let v = kept.get(all)
  if (!v) { const meter = riderMeter(); kept.set(all, v = new Map(all.roads.flatMap(r => { const b = beatable(r, all.rides, state.source.today, meter); return b ? [[r, b] as const] : [] }))) }
  return v
}
/** The part of the best time that could be gained. */
export const gainOf = (b: Beatable) => 1 - b.secs / b.best.climb.secs

/** The page of the climb with "Try pacing" open at this power. */
export const beatLink = (r: Road) => go(`climb/${encodeURIComponent(r.id)}/beat`)
export const beatWhy = (b: Beatable) => `You averaged ${watts(b.best.climb.watts)} for your best time, on ${day(b.best.ride.date, true)}. On ${day(b.held.ride.date)} you held ${watts(b.held.watts)} for ${span(b.held.secs)} ${place(b.held.ride)}.`
export const beatTime = (b: Beatable) => `about ${clock(b.secs)} with ${b.more} W more`

export function beatCard(r: Road, b: Beatable) {
  return h('a', { class: 'now-card now-climb now-beat', href: beatLink(r) }, h('span', { class: 'now-type' }, h('span', {}, `Best time ${clock(b.best.climb.secs)}`), h('span', { class: 'mark' }, 'Could be beaten')),
    h('b', {}, `${r.name}: ${beatTime(b)}`), h('span', { class: 'now-text' }, beatWhy(b)), h('span', { class: 'now-caption' }, 'Wind, drafting, and a long ride before the climb can change this estimate.'))
}
