// The kinds of fitness on the progress page: what each is called, and its numbers, indoors and outdoors apart.
import { PROFILE, profileOf, type Dimension, type Key, type Mark } from '../calc/profile.ts'
import { day } from '../words.ts'
import { loaded, state } from './state.ts'

export type { Key } from '../calc/profile.ts'
export type Value = Mark
/** Six weeks starting on `from`. `v` is null when there was no real test. */
export interface Span { from: string; v: Value | null }
/** One kind of fitness in one setting. */
export interface Side { key: Key; now: Value; best: Value; current: boolean; yearAgo: Value | null; spans: Span[] }
/** One kind of fitness, the setting with the most recent test first. Empty without any ride behind it. */
export interface Kind { key: Key; sides: Side[] }

export const ORDER: Key[] = ['sprint', 'oneMinute', 'fiveMinutes', 'threshold', 'easy', 'late']
export const NAME: Record<Key, string> = { sprint: 'Sprint', oneMinute: 'One-minute power', fiveMinutes: 'Five-minute power', threshold: '20-minute power', easy: 'Steady-ride power', late: 'Late-ride power' }
/** For the buttons on a phone. */
export const SHORT_NAME: Record<Key, string> = { sprint: 'Sprint', oneMinute: '1 minute', fiveMinutes: '5 minutes', threshold: '20 minutes', easy: 'Steady', late: 'Late' }
export const WHAT: Record<Key, string> = {
  sprint: 'Best 5 seconds. It matters in finishes and when closing a gap.',
  oneMinute: 'Best minute. It matters on short hills and in attacks.',
  fiveMinutes: 'Best 5 minutes. It matters on climbs of a few minutes.',
  threshold: 'Best 20 minutes. It matters on long climbs and in time trials.',
  easy: 'Power at the same heart rate in steady riding. It matters on every long ride.',
  late: 'Best 5 minutes after a lot of work. It matters at the end of long races.',
}

// Kept for as long as the loaded rides stay the same, so a changed setting is seen at once.
const cache = new WeakMap<object, Kind[]>()
function sideOf(d: Dimension | undefined): Side[] {
  return d?.now && d.best ? [{ key: d.key, now: d.now, best: d.best, current: d.current, yearAgo: d.yearAgo, spans: d.history.map(p => ({ from: new Date(Date.parse(p.end) - (PROFILE.days - 1) * 864e5).toISOString().slice(0, 10), v: p.tested ? p.mark : null })) }] : []
}
export function kinds(): Kind[] {
  const k = loaded(), had = cache.get(k); if (had) return had
  const { rides, result } = loaded(), today = state.source.today, all = profileOf(rides, result, today), apart = [true, false].map(indoor => profileOf(rides.filter(r => r.indoor === indoor), null, today))
  const made = ORDER.map((key): Kind => ({ key, sides: key === 'easy' ? sideOf(all.find(d => d.key === key)) : apart.flatMap(x => sideOf(x.find(d => d.key === key))).sort((a, b) => b.now.date.localeCompare(a.now.date)) }))
  cache.set(k, made); return made
}

export const low = (d: Side) => Math.min(d.now.value, ...d.spans.flatMap(s => s.v ? [s.v.value] : []))
export const round = (v: Value) => Math.round(v.value)
export const setting = (v: Value) => v.indoor ? 'indoors' : 'outdoors'
/** Watts below the best in the same setting, rounded once. */
export const below = (d: Side) => Math.round(d.best.value - d.now.value)
/** Whether there is at least a year of tests, so that a best means something. */
export const settled = (d: Side, today: string) => { const first = d.spans.find(p => p.v); return !!first && Date.parse(today) - Date.parse(first.from) > 365 * 864e5 }

/** The latest value against the best in the same setting, as a fact and never a verdict. */
export function standing(d: Side, today: string): string {
  const gap = below(d)
  return gap > 0 ? `${gap} W below that best` : settled(d, today) ? d.now.date === d.best.date ? 'This is your best' : 'Level with your best' : 'Highest so far'
}
export const monthOf = (date: string) => new Date(date).toLocaleDateString('en-US', { month: 'short', year: 'numeric', timeZone: 'UTC' })
export const since = (date: string, today: string) => new Date(date).toLocaleDateString('en-US', { month: 'long', timeZone: 'UTC', ...(Date.parse(today) - Date.parse(date) > 300 * 864e5 ? { year: 'numeric' } : {}) })
/** When it was last really tested. Old tests say so, in place of a number that looks like a drop. */
export function tested(d: Side, today: string): string {
  if (d.key === 'easy') return d.current ? 'Last six weeks' : `Not enough steady riding since ${since(d.now.date, today)}`
  return d.current ? `Tested ${day(d.now.date)}` : `Not tested since ${since(d.now.date, today)}`
}
export function yearChange(d: Side): string {
  if (!d.current) return 'No recent test to compare'
  if (!d.yearAgo) return 'No test a year ago'
  const c = Math.round(d.now.value - d.yearAgo.value)
  return c === 0 ? 'Same as a year ago' : `${c > 0 ? '+' : '−'}${Math.abs(c)} W from a year ago`
}

/** One short status for a whole kind of fitness. `mark` picks the symbol and color, so color is never the only cue. */
export interface Status { mark: 'best' | 'tested' | 'old' | 'none'; text: string; short: string }
export function statusOf(k: Kind, today: string): Status {
  const fresh = k.sides.filter(d => d.current).sort((a, b) => b.now.value / b.best.value - a.now.value / a.best.value)[0], last = k.sides[0]
  if (!last) return { mark: 'none', text: 'Not tested yet', short: 'Not tested yet' }
  if (!fresh) return { mark: 'old', text: `Not tested since ${since(last.now.date, today)}`, short: `Old, ${monthOf(last.now.date)}` }
  const gap = below(fresh), where = setting(fresh.now)
  if (gap > 0) return { mark: 'tested', text: `${gap} W below your best ${where}`, short: `${gap} W below best` }
  return settled(fresh, today) ? { mark: 'best', text: `At your best ${where}`, short: 'At your best' } : { mark: 'tested', text: 'Highest so far', short: 'Highest so far' }
}

/** What a rider wants to know first: what is at its best, and what has not been tested lately. */
export function headlines(all: Kind[], today: string): [string, string][] {
  const efforts = all.filter(k => k.key !== 'easy'), fresh = efforts.flatMap(k => k.sides.filter(d => d.current && settled(d, today))), top = fresh.filter(d => below(d) <= 0), near = [...fresh].sort((a, b) => a.now.value / a.best.value - b.now.value / b.best.value).at(-1)
  const old = efforts.filter(k => !k.sides.some(d => d.current)), name = (d: Side) => `${NAME[d.key]} ${setting(d.now)}`, tried = efforts.length - efforts.filter(k => !k.sides.length).length
  return [top.length ? ['At your best now', top.map(name).join(', ')] : near ? ['Closest to your best', `${name(near)}, ${below(near)} W below`] : ['Tested so far', `${tried} of ${efforts.length} kinds of hard efforts`],
    ['Not tested lately', old.length ? old.map(k => k.sides.length ? `${NAME[k.key]}, since ${since(k.sides[0]!.now.date, today)}` : `${NAME[k.key]}, no test yet`).join('. ') : 'Nothing. Every kind has a recent test']]
}
