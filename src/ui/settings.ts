// Everything kept in this browser: reading it, checking it, saving it, and moving it to and from a file. Anything damaged
// counts as not there. The plan's own choices are read and checked in plan-choices.ts.
import { cleanCourses, COURSES } from './courses.ts'
import { cleanNumbers, NUMBERS } from './numbers.ts'
import { isWork } from '../calc/durability.ts'
import type { MeterScope } from '../calc/endurance-progress.ts'
import type { Climb } from '../calc/climbs.ts'
import { cleanReplays, REPLAYS } from './replay-settings.ts'
import { LINES, type Line } from '../calc/lines.ts'
import type { Look } from './streets.ts'
import { forCopies, idsOf } from './same-ride.ts'

export type Theme = 'system' | 'light' | 'dark'
/** The rider's own threshold power, used from one date on. Earlier rides keep the estimate from their time. */
export interface Threshold { watts: number; from: string }
/** `meter` is the date of a new power meter, 'none' when the rider says there was none, or null when nothing was said. */
export interface RiderSettings { threshold: Threshold | null; meter: string | null; meterScope?: MeterScope; /** Work in kJ after which an effort counts as late. */ late?: number; /** Body weight in kg, for rides that come without one. */ weight?: number }
export type Units = 'miles' | 'kilometers'
/** `units` is missing until the rider chooses. */
/** 3: the U.S. Geological Survey, Mapterhorn, and OpenFreeMap, also for the road names of short hills in the list. 2 was without those names. */
const SERVICES = 3
export interface Settings { theme: Theme; units?: Units; /** Whether climbs may load real maps. Missing until the rider answers. */ maps?: boolean; /** Whether the maps of rides may load towns and roads, and what those maps show. */ wide?: boolean; look?: Look; /** The map services that posters may load from, and for what. A new number asks the rider again. */ posters?: typeof SERVICES; riders: Record<string, RiderSettings> }
export interface Named { climb: Pick<Climb, 'meters' | 'gain' | 'shape'> & { detail: { from: [number, number] | null; to: [number, number] | null } }; name: string }

export const WATTS = [50, 600] as const, SINCE = '2000-01-01'
const ALL = 'develo.', SETTINGS = 'develo.settings', NAMES = 'develo.climbNames', VIEW = 'develo.ridesView', RIDE_LINES = 'develo.rideLines', DEMO = 'develo.demoRider', RACES = 'develo.races', PLAN = 'develo.plan.', TOUR = 'develo.tour'

// ---- checks ----
export const isDate = (v: unknown): v is string => typeof v === 'string' && /^\d{4}-\d\d-\d\d$/.test(v) && v >= SINCE && v < '2200' && Number.isFinite(Date.parse(v)) && new Date(v).toISOString().startsWith(v)
export const isWatts = (v: unknown): v is number => typeof v === 'number' && Number.isInteger(v) && v >= WATTS[0] && v <= WATTS[1]
const isRider = (id: string) => /^[a-z0-9-]{1,60}$/i.test(id) && id !== 'constructor', object = (v: unknown): Record<string, any> => v && typeof v === 'object' && !Array.isArray(v) ? v as Record<string, any> : {}, parse = (text: string | null): unknown => { try { return JSON.parse(text ?? 'null') } catch { return null } }

export function cleanSettings(v: unknown): Settings {
  const o = object(v), riders: Settings['riders'] = {}
  for (const [id, r] of Object.entries(object(o.riders))) if (isRider(id)) {
    const t = object(object(r).threshold), m = object(r).meter, made: RiderSettings = { threshold: isWatts(t.watts) && isDate(t.from) ? { watts: t.watts, from: t.from } : null, meter: m === 'none' || isDate(m) ? m : null }
    const scope = object(r).meterScope
    if (isDate(made.meter) && (scope === 'indoor' || scope === 'outdoor' || scope === 'all')) made.meterScope = scope
    const late = object(r).late; if (isWork(late)) made.late = late
    const kg = object(r).weight; if (typeof kg === 'number' && kg >= 30 && kg <= 200) made.weight = kg
    if (made.threshold || made.meter || made.late || made.weight) riders[id] = made
  }
  return { theme: o.theme === 'light' || o.theme === 'dark' ? o.theme : 'system', ...(o.units === 'miles' || o.units === 'kilometers' ? { units: o.units } : {}), ...(typeof o.maps === 'boolean' ? { maps: o.maps } : {}), ...(typeof o.wide === 'boolean' ? { wide: o.wide } : {}), ...(o.look === 'rides' || o.look === 'dark' || o.look === 'street' ? { look: o.look } : {}), ...(o.posters === SERVICES ? { posters: SERVICES } : {}), riders }
}
export function cleanNames(v: unknown): Named[] {
  const n = (x: unknown): x is number => typeof x === 'number' && Number.isFinite(x), point = (p: any): [number, number] | null => Array.isArray(p) && p.length === 2 && p.every(n) ? [p[0], p[1]] : null
  return (Array.isArray(v) ? v : []).flatMap((x): Named[] => {
    const c = object(object(x).climb), name = typeof object(x).name === 'string' ? x.name.trim().slice(0, 60) : '', d = object(c.detail)
    return name && n(c.meters) && c.meters > 0 && n(c.gain) && c.gain > 0 && Array.isArray(c.shape) && c.shape.length === 3 && c.shape.every(n) ? [{ name, climb: { meters: c.meters, gain: c.gain, shape: [c.shape[0], c.shape[1], c.shape[2]], detail: { from: point(d.from), to: point(d.to) } } }] : []
  })
}
/** For each rider, the rides marked as a race or as no race, by their ids. */
export type RaceMarks = Record<string, Record<string, boolean>>
export function cleanRaces(v: unknown): RaceMarks {
  const out: RaceMarks = {}
  for (const [rider, marks] of Object.entries(object(v))) if (isRider(rider)) {
    const kept = Object.entries(object(marks)).filter((m): m is [string, boolean] => typeof m[1] === 'boolean' && /^[\w-]{1,80}$/.test(m[0]) && m[0] !== '__proto__')
    if (kept.length) out[rider] = Object.fromEntries(kept)
  }
  return out
}
/** The lines added to the ride chart. Cadence is on until the rider chooses; an empty list means none. */
export const cleanLines = (v: unknown): Line[] => Array.isArray(v) ? LINES.filter(k => v.includes(k)) : ['cadence']

// ---- this browser ----
const get = (key: string) => { try { return localStorage.getItem(key) } catch { return null } }
/** False when this browser does not allow anything to be kept, or has no room. */
const put = (key: string, v: string) => { try { localStorage.setItem(key, v); return true } catch { return false } }

let raw: string | null | undefined, read = cleanSettings(null)
export function settings(): Settings { const now = get(SETTINGS); if (now !== raw) { raw = now; read = cleanSettings(parse(now)) } return read }
export const riderSettings = (id: string): RiderSettings => Object.hasOwn(settings().riders, id) ? settings().riders[id]! : { threshold: null, meter: null }
export const setRider = (id: string, change: Partial<RiderSettings>) => put(SETTINGS, JSON.stringify(cleanSettings({ ...settings(), riders: { ...settings().riders, [id]: { ...riderSettings(id), ...change } } })))
export const setTheme = (theme: Theme) => put(SETTINGS, JSON.stringify({ ...settings(), theme }))
/** Miles where roads are signed in miles, and kilometers everywhere else. */
export const usualUnits = (language: string | undefined): Units => ['en-us', 'en-gb', 'en-lr', 'my-mm'].includes((language ?? '').toLowerCase()) ? 'miles' : 'kilometers'
/** The rider's choice, or what is usual for the language of this browser. */
export const units = (): Units => settings().units ?? usualUnits(globalThis.navigator?.language)
export const setUnits = (units: Units) => put(SETTINGS, JSON.stringify({ ...settings(), units }))
export const postersAllowed = () => settings().posters === SERVICES, setPosters = (yes: boolean) => { const { posters: _, ...rest } = settings(); return put(SETTINGS, JSON.stringify(yes ? { ...rest, posters: SERVICES } : rest)) }
export const setMaps = (maps: boolean) => put(SETTINGS, JSON.stringify({ ...settings(), maps }))
export const wideAllowed = () => settings().wide === true, setLook = (look: Look) => put(SETTINGS, JSON.stringify({ ...settings(), look }))
/** Turning towns and roads on also ends an earlier choice to see the rides only. */
export const setWide = (wide: boolean) => { const { look, ...rest } = settings(); return put(SETTINGS, JSON.stringify({ ...rest, wide, ...(look && look !== 'rides' ? { look } : {}) })) }
/** What the maps of rides show. Without the permission, or for a made-up rider, nothing is loaded. */
export const mapLook = (own: boolean): Look => own && wideAllowed() ? settings().look ?? 'dark' : 'rides'
export const rideLines = () => cleanLines(parse(get(RIDE_LINES)))
export const saveRideLines = (v: Line[]) => put(RIDE_LINES, JSON.stringify(cleanLines(v)))
export const raceMarks = (rider: string): Record<string, boolean> => { const all = cleanRaces(parse(get(RACES))); return Object.hasOwn(all, rider) ? forCopies(all[rider]!) : {} }
/** Null takes the mark away. Every copy of the ride gets the same mark. */
export function saveRace(rider: string, ride: string, race: boolean | null) {
  const all = cleanRaces(parse(get(RACES))), ids = idsOf(ride), rest = Object.entries(Object.hasOwn(all, rider) ? all[rider]! : {}).filter(([id]) => !ids.includes(id))
  return put(RACES, JSON.stringify(cleanRaces({ ...all, [rider]: Object.fromEntries([...rest, ...(race === null ? [] : ids.map(id => [id, race]))]) })))
}
/** Writes race marks, ratings of workouts and climb comparisons to every copy of a ride, so that they outlast the copy they were made on. */
export function shareWithCopies() {
  const own = 'own', races = cleanRaces(parse(get(RACES))), plan = object(parse(get(PLAN + own))), replays = parse(get(REPLAYS + own))
  const save = (key: string, was: unknown, is: unknown) => { if (JSON.stringify(was) !== JSON.stringify(is)) put(key, JSON.stringify(is)) }
  if (races[own]) save(RACES, races, { ...races, [own]: forCopies(races[own]) })
  if (plan.said) save(PLAN + own, plan, { ...plan, said: forCopies(object(plan.said), (s, date) => ({ ...object(s), date })) })
  // The id of a climb is the id of its ride and the second it starts. One comparison is kept for each road, so it moves to the copy on the pages.
  const now = (id: string) => id.replace(/^(.*)(?=-\d+$)/, ride => idsOf(ride)[0]!)
  if (Array.isArray(replays)) { const clean = cleanReplays(replays); save(REPLAYS + own, clean, clean.map(r => ({ ...r, road: now(r.road), a: now(r.a), b: now(r.b) }))) }
}
/** Whether the tour was offered here ('open') and answered ('done'). This is about the browser, so it is not in the settings file. */
export const tourMark = () => { const v = get(TOUR); return v === 'open' || v === 'done' ? v : null }
export const keepTour = (v: 'open' | 'done') => put(TOUR, v)
export const climbNames = () => cleanNames(parse(get(NAMES)))
export const saveClimbNames = (v: Named[]) => put(NAMES, JSON.stringify(v))

/** The date of a new power meter. `found` is the one that came with the rides, if any. */
export const meterOf = (id: string, found?: string) => { const m = riderSettings(id).meter; return m === 'none' ? undefined : m ?? found }

/** Legacy dates with no equipment information protect both settings. */
export function meterScopeOf(id: string, found?: string, imported?: MeterScope): MeterScope {
  const { meter, meterScope } = riderSettings(id)
  if (meterScope) return meterScope
  if ((!meter || meter === found) && (imported === 'indoor' || imported === 'outdoor')) return imported
  return 'all'
}

/** Everything kept, as it is stored. */
export type Kept = Record<string, string>
export function snapshot(): Kept {
  const out: Kept = {}
  try { for (let i = 0; i < localStorage.length; i++) { const k = localStorage.key(i)!; if (k.startsWith(ALL)) out[k] = localStorage.getItem(k)! } } catch { /* nothing can be kept, so nothing is */ }
  return out
}
/** Makes what is kept exactly `v`. If that fails part way, what was there before is put back. */
export function restore(v: Kept): boolean {
  const before = snapshot(), set = (x: Kept) => { for (const k of Object.keys(snapshot())) if (!Object.hasOwn(x, k)) localStorage.removeItem(k); for (const [k, t] of Object.entries(x)) localStorage.setItem(k, t) }
  try { set(v); shareWithCopies(); return true } catch { try { set(before) } catch { /* nothing more can be done */ } return false }
}
export const eraseAll = () => restore({})

/** What is kept, in the rider's words. `label` gives a rider's name. */
export function contents(v: Kept, label: (id: string) => string | undefined): string[] {
  const s = cleanSettings(parse(v[SETTINGS] ?? null)), who = (ids: string[]) => { const known = ids.map(label).filter(x => x !== undefined), other = ids.length - known.length; return [...known, ...(other ? [`${other} other ${other === 1 ? 'rider' : 'riders'}`] : [])].join(', ') }, names = cleanNames(parse(v[NAMES] ?? null)).length, races = Object.values(cleanRaces(parse(v[RACES] ?? null))).reduce((n, m) => n + new Set(Object.keys(m).map(id => idsOf(id)[0])).size, 0)
  const power = Object.keys(s.riders).filter(k => s.riders[k]!.threshold), meter = Object.keys(s.riders).filter(k => s.riders[k]!.meter), plans = Object.keys(v).filter(k => k.startsWith(PLAN)).map(k => k.slice(PLAN.length))
  return [power.length > 0 && `Your own FTP (${who(power)})`, meter.length > 0 && `The date of a new power meter (${who(meter)})`, plans.length > 0 && `Plan choices: your usual week, hard days, days you marked, including as sick, and the FTP saved in Zwift (${who(plans)})`, Object.keys(v).some(k => k.startsWith(REPLAYS)) && 'Climb comparisons and replay positions', races > 0 && `Your race marks on ${races} ${races === 1 ? 'ride' : 'rides'}`, cleanCourses(parse(v[COURSES] ?? null)).own.length > 0 && 'Your own routes under Any climb', cleanNumbers(parse(v[NUMBERS] ?? null)) !== null && 'The FTP and weight you entered for a climb time', names > 0 && `${names} climb ${names === 1 ? 'name' : 'names'}`, v[VIEW] !== undefined && 'The picture you chose on Rides and races', v[DEMO] !== undefined && 'The made-up rider you chose, who is shown when Develo opens', v[RIDE_LINES] !== undefined && 'The lines you chose for the ride chart', v[TOUR] !== undefined && 'That the tour was offered', APPEARANCE && s.theme !== 'system' && `The ${s.theme} appearance`, s.units !== undefined && `Your choice of ${s.units === 'miles' ? 'miles and feet' : 'kilometers and meters'}`].filter(x => x !== false)
}

// ---- the file ----
const MOST = 1e6
export const settingsFile = (today: string) => { const v = snapshot(); return { name: `develo-settings-${today}.json`, text: JSON.stringify({ app: 'develo', kind: 'settings', version: 1, saved: today, kept: Object.fromEntries(Object.entries(v).filter(([k]) => k !== TOUR).map(([k, t]) => [k.slice(ALL.length), k === VIEW || k === DEMO ? t : parse(t)])) }, null, 1) } }

export type Checked = { kept: Kept; saved: string; /** Some of the file could not be used. */ partly: boolean } | { error: string }
/** Reads a settings file. Only the parts that are known and make sense are taken, and each is written again from scratch. */
export function checkFile(text: string, cleanPlan: (v: unknown) => object): Checked {
  if (text.length > MOST) return { error: 'This file is too large to be a settings file.' }
  const o = object(parse(text)); if (o.app !== 'develo' || o.kind !== 'settings' || !o.kept) return { error: 'This is not a settings file from Develo, or it is damaged. Nothing was changed.' }
  if (o.version !== 1) return { error: 'This file was made by a different version of Develo and cannot be read. Nothing was changed.' }
  const kept: Kept = {}; let partly = false
  // The same text means nothing was left out. The order of the parts in a file does not matter.
  const same = (a: unknown, b: unknown): boolean => a === b || !!a && !!b && typeof a === 'object' && typeof b === 'object' && Object.keys(a).length === Object.keys(b).length && Object.entries(a).every(([k, v]) => Object.hasOwn(b, k) && same(v, (b as any)[k]))
  const take = (key: string, was: unknown, is: unknown) => { kept[ALL + key] = JSON.stringify(is); if (!same(was, is)) partly = true }
  for (const [k, v] of Object.entries(object(o.kept))) {
    if (k === 'settings') take(k, v, cleanSettings(v))
    else if (k === 'climbNames') take(k, v, cleanNames(v))
    else if (k === 'races') take(k, v, cleanRaces(v))
    else if (k === 'courses') take(k, v, cleanCourses(v))
    else if (k === 'numbers' && cleanNumbers(v)) take(k, v, cleanNumbers(v))
    else if (k === 'rideLines' && Array.isArray(v)) take(k, v, cleanLines(v))
    else if (k === 'ridesView' && (v === 'length' || v === 'intensity')) kept[VIEW] = v
    else if (k === 'demoRider' && typeof v === 'string' && isRider(v)) kept[DEMO] = v
    else if (k.startsWith('replays.') && isRider(k.slice(8)) && Array.isArray(v)) take(k, v, cleanReplays(v))
    else if (k.startsWith('plan.') && isRider(k.slice(5)) && Object.keys(object(v)).length) take(k, v, cleanPlan(v))
    else partly = true
  }
  return Object.keys(kept).length || !Object.keys(object(o.kept)).length ? { kept, saved: isDate(o.saved) ? o.saved : '', partly } : { error: 'Nothing in this file could be read. Nothing was changed.' }
}

// ---- appearance ----
/** Whether the appearance can be chosen. When it is off, every page follows the device. */
export const APPEARANCE: boolean = true
const theme = (): Theme => APPEARANCE ? settings().theme : 'system'
/** Puts the chosen appearance on the page. style.css follows `data-theme`. */
export function applyTheme() { const t = theme(); if (t === 'system') delete document.documentElement.dataset.theme; else document.documentElement.dataset.theme = t; heard.forEach(f => f()) }
const heard = new Set<() => void>(), wish = typeof matchMedia === 'undefined' ? null : matchMedia('(prefers-color-scheme: dark)')
wish?.addEventListener('change', () => heard.forEach(f => f()))
/** For drawings that can't use CSS variables. Use it in place of matchMedia('(prefers-color-scheme: dark)'). */
export const dark = { get matches() { const t = theme(); return t === 'system' ? !!wish?.matches : t === 'dark' }, addEventListener: (_: 'change', f: () => void) => { heard.add(f) }, removeEventListener: (_: 'change', f: () => void) => { heard.delete(f) } }
