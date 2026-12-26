// Puts the plan on the rider's intervals.icu calendar and keeps it up to date. It needs a permission of its own, which is asked for only when the
// rider turns this on. Each entry carries an external id that names Develo and the day, and only entries with such an id that this app
// made are ever changed. An entry the rider moved, edited or deleted there is theirs from then on. Past days are never touched.
import { BASE, CLIENT_ID, TIMES } from './limits.ts'
import { ask, RequestFailed, type Fetch } from './requests.ts'

export const CALENDAR = 'CALENDAR:WRITE'
export const mayWrite = (scopes: readonly string[]) => scopes.includes(CALENDAR)
export type Category = 'WORKOUT' | 'RACE_A' | 'RACE_B' | 'RACE_C'
export interface Entry { date: string; category: Category; name: string; text: string; secs: number }
/** What was last written, by external id: a print of what was sent and one of what intervals.icu made of it, since it may tidy the text. `gone` marks
    an entry the rider deleted, and `theirs` one they changed. */
export type Written = Record<string, string>
export interface Outcome { ok: true; added: number; changed: number; removed: number; /** Days the rider changed on intervals.icu. */ theirs: string[]; written: Written; /** Bike races on the calendar that Develo did not write. */ races: FoundRace[] }
export interface FoundRace { date: string; name: string; priority: 'A' | 'B' | 'C'; /** Planned length in hours, when it is known. */ hours: number | null }
export type CalendarProblem = 'notConnected' | 'noPermission' | 'unreachable' | 'busy' | 'server'

export const idOf = (e: Pick<Entry, 'date' | 'category'>) => `develo-${e.category === 'WORKOUT' ? 'ride' : 'race'}-${e.date}`
/** Runs and swims have races too. An entry without a sport is offered, since the rider decides. */
const isRide = (type: unknown) => !type || /ride|cycl|velomobile/i.test(String(type))
const dayIn = (ext: string) => /^develo-(ride|race)-(\d{4}-\d\d-\d\d)$/.exec(ext)?.[2]
const plain = (s: unknown) => String(s ?? '').replace(/\s+/g, ' ').trim()
export function printOf(e: Pick<Entry, 'name' | 'text' | 'category'>): string { let v = 5381; for (const c of `${e.category}|${plain(e.name)}|${plain(e.text)}`) v = (v * 33 ^ c.codePointAt(0)!) >>> 0; return v.toString(36) }
const made = (e: Event) => printOf({ category: e.category as Category, name: e.name ?? '', text: e.description ?? '' })
interface Event { type?: string | null; moving_time?: number | null; id?: number | string; external_id?: string | null; category?: string; start_date_local?: string; name?: string; description?: string | null; oauth_client_id?: number | string | null }

/** `from` is the first day that may change. `want` is everything that should be there from then until `to`. */
export async function syncCalendar(o: { token: string; from: string; to: string; want: readonly Entry[]; written: Written; fetch?: Fetch; base?: string; clientId?: string }): Promise<Outcome | { ok: false; why: CalendarProblem }> {
  const fetch = o.fetch ?? ((a, h) => globalThis.fetch(a, h)), events = `${o.base ?? BASE}/api/v1/athlete/0/events`, headers = { Authorization: `Bearer ${o.token}` }, json = { ...headers, 'Content-Type': 'application/json' }, client = o.clientId ?? CLIENT_ID
  const send = <T>(address: string, how: RequestInit) => ask<T | null>(fetch, address, how, TIMES.longest.one, async r => { const text = await r.text(); return text.trim() ? JSON.parse(text) as T : null })
  try {
    const list = await send<unknown>(`${events}?oldest=${o.from}&newest=${o.to}`, { headers }); if (!Array.isArray(list)) return { ok: false, why: 'server' }
    const all = list as Event[], mine = all.filter(e => typeof e.external_id === 'string' && dayIn(e.external_id) && String(e.oauth_client_id ?? '') === client && e.id !== undefined), here = new Map(mine.map(e => [e.external_id!, e]))
    const written: Written = Object.fromEntries(Object.entries(o.written).filter(([ext]) => (dayIn(ext) ?? '') >= o.from)), day = (e: Event) => (e.start_date_local ?? '').slice(0, 10)
    // Entries that are gone were deleted by the rider. When every one of several is gone at once, the calendar was cleared, and they are written again.
    const before = Object.keys(written).filter(ext => written[ext] !== 'gone' && dayIn(ext)! <= o.to), gone = before.filter(ext => !here.has(ext))
    if (gone.length >= 3 && gone.length === before.length) for (const ext of gone) delete written[ext]; else for (const ext of gone) written[ext] = 'gone'
    for (const [ext, e] of here) {
      const was = written[ext], print = made(e)
      if (day(e) !== dayIn(ext) || was === 'theirs' || was !== undefined && was !== 'gone' && was.split('.')[1] !== print) written[ext] = 'theirs'
      // Written from another browser, or back after it was deleted. What was sent then is not known here.
      else if (was === undefined || was === 'gone') written[ext] = `${print}.${print}`
    }
    const found = all.filter(e => /^RACE_[ABC]$/.test(e.category ?? '') && !mine.includes(e) && isRide(e.type) && day(e) >= o.from).map((e): FoundRace => ({ date: day(e), name: plain(e.name).slice(0, 100), priority: e.category!.slice(-1) as FoundRace['priority'], hours: Number(e.moving_time) >= 900 && Number(e.moving_time) <= 86400 ? Number(e.moving_time) / 3600 : null })).sort((a, b) => a.date.localeCompare(b.date))
    const free = (ext: string) => written[ext] !== 'theirs' && written[ext] !== 'gone'
    // A race the rider already has on that day of the calendar is not added a second time.
    const races = new Set(all.filter(e => e.category?.startsWith('RACE_') && !mine.includes(e)).map(day)), want = o.want.filter(e => e.date >= o.from && e.date <= o.to && !(e.category !== 'WORKOUT' && races.has(e.date))), ids = new Set(want.map(idOf))
    const put = want.filter(e => free(idOf(e)) && written[idOf(e)]?.split('.')[0] !== printOf(e)), drop = [...here].filter(([ext]) => !ids.has(ext) && free(ext))
    const back = put.length ? await send<Event[]>(`${events}/bulk?upsert=true`, { method: 'POST', headers: json, body: JSON.stringify(put.map(e => ({ category: e.category, type: 'Ride', start_date_local: `${e.date}T00:00:00`, name: e.name, description: e.text, moving_time: e.secs, external_id: idOf(e) }))) }) : null
    const added = put.filter(e => !here.has(idOf(e))).length; for (const [i, e] of put.entries()) { const got = Array.isArray(back) ? back.find(v => v?.external_id === idOf(e)) ?? back[i] : null; written[idOf(e)] = `${printOf(e)}.${got ? made(got) : printOf(e)}` }
    if (drop.length) await send<unknown>(`${events}/bulk-delete`, { method: 'PUT', headers: json, body: JSON.stringify(drop.map(([, e]) => ({ id: e.id }))) })
    for (const [ext] of drop) delete written[ext]
    return { ok: true, added, changed: put.length - added, removed: drop.length, theirs: Object.keys(written).filter(ext => !free(ext) && ids.has(ext)).map(ext => dayIn(ext)!).sort(), written, races: found }
  } catch (e) {
    const why = e instanceof RequestFailed ? e.why : 'server'
    return { ok: false, why: why === 'refused' ? 'noPermission' : why === 'denied' ? 'notConnected' : why === 'unreachable' || why === 'slow' ? 'unreachable' : why === 'busy' ? 'busy' : 'server' }
  }
}
