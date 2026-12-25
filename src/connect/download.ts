// One visit's download: reads the list of activities, compares it with the rides kept here, and fetches what is new or changed,
// newest first. Runs in a worker or in the page, and keeps no state of its own, so it can be stopped anywhere.
import type { RideSummary } from '../calc/evaluate.ts'
import type { Stream } from '../calc/windows.ts'
import { readFiles } from '../files/read.ts'
import type { Failed, Result, Why } from '../store/database.ts'
import { CALCULATIONS, type From, type NewRide, type Store, type SyncProgress } from '../store/rides.ts'
import { accountOf, edited, estimatesOf, inOrder, isCycling, originOf, outdated, streamOf, summaryOf, thresholds, type Activity, type Compared, type Origin, type Threshold } from './activity.ts'
import { DOWNLOAD, TIMES } from './limits.ts'
import { activityFor } from './match.ts'
import { pause, RequestFailed, requestsWith, type Fetch } from './requests.ts'

/** Where an intervals.icu ride came from. `origin` is kept with the ride although the type in ../store/rides.ts does not name it yet. */
export type KeptFrom = Extract<From, { kind: 'intervals' }> & { origin?: Origin }

/** The progress of the download, with what this folder adds to the type in ../store/rides.ts. */
export interface Kept extends SyncProgress {
  /** The whole list has been read once. */
  listed: boolean
  /** The date of the oldest ride still to fetch. The next visit reads the list from there. */
  oldest: string | null
  /** When a download last finished, as an ISO date and time. */
  checked: string | null
  /** The rider stopped it, so it does not start by itself. */
  stopped: boolean
  /** Dates of activities without any details: those from Strava, and others that are held back. */
  strava: string[]; heldBack: string[]
  /** Every ride after this date is here. An empty text means all of them, and null that it is not known. */
  completeAfter: string | null
  /** No request before this time. */
  rest: string | null
  /** Rides asked for one at a time on a day. */
  singles: { day: string; used: number }
  /** Some of the rides still to fetch are older than rides that were here before. */
  older: boolean
  /** The days of the first and the last failure since something last worked. */
  failing: { since: string; last: string } | null
  /** Rides that a list was missing although it should have most of them, and the time of that list. */
  doubt: { ids: string[]; at: string } | null
}
export const NOTHING: Kept = { toFetch: [], newest: null, unreadable: [], listed: false, oldest: null, checked: null, stopped: false, strava: [], heldBack: [], completeAfter: null, rest: null, singles: { day: '', used: 0 }, older: false, failing: null, doubt: null }
export const keptOf = (s: SyncProgress | null): Kept => ({ ...NOTHING, ...s })

export interface Counts {
  /** Rides of the account that are kept here, and those still to fetch or to read again. */
  here: number; toFetch: number
  /** Those of `toFetch` that are here already and can be used while they wait, and how many of them an older version of the
   *  calculations made. */
  again: number; old: number
  /** Some of the rides still to fetch are older than rides that were here before. */
  older: boolean
  /** Activities without details. Their kind is not known, so they may not be rides. */
  strava: number; heldBack: number
  /** Rides that could not be read. The reasons are in the store, under 'sync'. */
  unreadable: number
  /** Every ride after this date is here. An empty text means all of them, and null that it is not known. */
  completeAfter: string | null
}
export type Waiting = 'offline' | 'unreachable' | 'busy' | 'server'
export type Ending = Waiting | 'withdrawn' | 'tomorrow' | 'store' | 'broken'
export type Status = { counts: Counts; /** When a check last finished, as an ISO date and time. */ checked: string | null; /** The days of the first and the last failure since something last worked. */ failing?: Kept['failing'] } & (
  /** 'off' is not connected. 'ready' is connected with nothing going on. 'stopped' is by the rider. 'elsewhere' is in another tab. */
  | { at: 'off' | 'ready' | 'stopped' | 'starting' | 'listing' | 'downloading' | 'elsewhere' | 'done' }
  | { at: 'waiting'; why: Waiting; /** ISO date and time of the next try. */ until: string }
  | { at: 'failed'; why: Ending; /** The reason of the store, for 'store'. */ store?: Why })

export type Unread = 'gone' | 'empty' | 'damaged' | 'refused' | 'server'
/** The reasons in `unreadable`. */
export const UNREAD_WHY: Record<Unread, string> = {
  gone: 'Intervals.icu no longer has a recording for this ride.',
  empty: 'This ride has no recording.',
  damaged: 'The recording of this ride could not be read.',
  refused: 'Intervals.icu does not pass on the recording of this ride.',
  server: 'Intervals.icu had a problem with this ride several times.',
}

export interface Options {
  store: Store; fetch: Fetch; base?: string; signal: AbortSignal; tell: (s: Status) => void
  /** Reads the whole list again. */
  all?: boolean
  /** Tries the unreadable rides again. */
  again?: boolean
  /** Started by the rider and not by the page. */
  asked?: boolean
}

class Ended extends Error { status: Pick<Status, 'at'> & { why?: Ending; store?: Why }; constructor(status: Ended['status']) { super(status.at); this.status = status } }
const localDay = (d = new Date()) => new Date(d.getTime() - d.getTimezoneOffset() * 6e4).toISOString().slice(0, 10)
const daysBefore = (day: string, n: number) => new Date(Date.parse(`${day}T00:00:00Z`) - n * 864e5).toISOString().slice(0, 10)
const least = (...x: (string | null)[]) => x.filter(v => v !== null).sort()[0]!
const FIRST = '1970-01-01'

type Meta = Compared & { id: string; old: boolean; analyzed?: string }
const metaOf = (r: RideSummary, version: number, origin?: Origin): Meta => ({ id: r.id, start: r.start, name: r.name, indoor: r.indoor, minutes: r.minutes, race: r.race, commute: r.commute, ftp: r.ftp, ftpAfter: r.ftpAfter, weightKg: r.weightKg, intervalTag: r.intervalTag, planned: r.planned, old: version < CALCULATIONS, analyzed: origin?.analyzed })

/** The dates before `from` stay as they were, and the later ones come from the new list. */
const joined = (old: readonly string[] | undefined, from: string, now: readonly string[]) => [...(old ?? []).filter(d => d < from), ...now]

/** Where things stand while nothing is going on, from what is kept. */
export const standing = async (store: Store): Promise<Result<Status>> => {
  const c = await store.connection(); if (!c.ok) return c
  const s = await store.get('sync'); if (!s.ok) return s
  const f = await store.savedFrom(); if (!f.ok) return f
  const o = await store.outOfDate(); if (!o.ok) return o
  const e = await store.ended(); if (!e.ok) return e
  const k = keptOf(s.value), fetch = new Set(k.toFetch), ids = f.value.flatMap(f => f.kind === 'intervals' ? [f.id] : []), again = ids.filter(id => fetch.has(id)).length, old = o.value.filter(f => f.kind === 'intervals' && fetch.has(f.id)).length
  const at = c.value ? { at: k.stopped ? 'stopped' as const : k.checked && !k.toFetch.length ? 'done' as const : 'ready' as const } : e.value ? { at: 'failed' as const, why: 'withdrawn' as const } : { at: 'off' as const }
  return { ok: true, value: { ...at, checked: k.checked, failing: k.failing, counts: { here: ids.length - again, toFetch: k.toFetch.length, again, old, older: k.older, strava: k.strava.length, heldBack: k.heldBack.length, unreadable: k.unreadable.length, completeAfter: k.completeAfter } } }
}

/** Gives the state it ended in. Never rejects. */
export async function download(o: Options): Promise<Status> {
  const { store, signal } = o, today = localDay()
  let kept: Kept = NOTHING, token = '', bad = 0, wins = 0, checked: string | null = null
  /** `queue` is what is left to ask for, newest first. `unsaved` has been worked out since the last save. */
  const here = new Map<string, Meta>(), queue = new Map<string, Activity>(), unsaved = new Map<string, Activity>(), unreadable = new Map<string, SyncProgress['unreadable'][number]>()
  const pending = () => [...queue.values(), ...unsaved.values()], dayOf = (a: Activity) => a.start_date_local.slice(0, 10)
  /** The newest ride that was here before anything was fetched. Anything older that is missing now leaves a gap in the past. */
  let had = ''
  const older = () => pending().some(a => !here.has(a.id) && (!had || dayOf(a) < had))
  const completeAfter = () => pending().reduce((d, a) => !here.has(a.id) && dayOf(a) > d ? dayOf(a) : d, '')
  /** The numbers from the last visit, until the list has been read. */
  let before: Counts | null = null
  const counts = (): Counts => {
    if (before) return before
    const again = pending().filter(a => here.has(a.id)); return { here: here.size - again.length, toFetch: queue.size + unsaved.size, again: again.length, old: again.filter(a => here.get(a.id)!.old).length, older: older(), strava: kept.strava.length, heldBack: kept.heldBack.length, unreadable: unreadable.size, completeAfter: completeAfter() }
  }
  const tell = (s: { at: Status['at']; why?: Ending; until?: string; store?: Why }) => { const all = { ...s, counts: counts(), checked, failing: kept.failing } as Status; o.tell(all); return all }

  const is = <T>(r: Result<T>): T => { if (r.ok) return r.value; throw new Ended({ at: 'failed', why: 'store', store: (r as Failed).why }) }
  const change = async (f: (k: Kept) => Partial<Kept>) => { kept = keptOf(is(await store.change('sync', old => { const k = keptOf(old); return { ...k, ...f(k) } }))) }
  const isOffline = () => globalThis.navigator?.onLine === false
  const halt = () => { if (signal.aborted) throw new RequestFailed('stopped') }

  // The token is read again before each request, because the rider can disconnect in another tab.
  const requests = requestsWith({ fetch: o.fetch, base: o.base, signal, token: async () => { const c = is(await store.connection()); if (!c) throw await gone(); return token = c.token } })
  /** Without a token: the rider disconnected, or intervals.icu no longer accepts it, here or in another tab. */
  const gone = async () => new Ended(is(await store.ended()) ? { at: 'failed', why: 'withdrawn' } : { at: 'off' })
  const lost = async () => {
    // Another tab may have connected again in the meantime. That connection stays.
    const c = is(await store.connection()); if (!c) throw await gone(); if (c.token !== token) return
    is(await store.disconnect(true)); throw await gone()
  }
  const failed = () => change(k => ({ failing: { since: k.failing?.since ?? today, last: today } }))
  /** Waits after a failure that can pass, longer each time. Ends the download when it has gone on for too long. */
  async function wait(e: unknown): Promise<void> {
    if (!(e instanceof RequestFailed) || e.why === 'stopped') throw e
    if (e.why === 'denied') return lost()
    const offline = e.why === 'unreachable' && isOffline()
    const why: Waiting = offline ? 'offline' : e.why === 'unreachable' || e.why === 'busy' ? e.why : 'server', times = TIMES.waits[why === 'offline' ? 'unreachable' : why], usual = times[bad]
    if (!offline) { bad++; await failed() }
    // While offline the next try costs nothing, so there is no limit. A very long wait is kept for the next visit.
    if (!offline && (usual === undefined || why === 'busy' && (e.wait ?? 0) > TIMES.rest)) {
      if (why === 'busy') { const later = new Date(Date.now() + Math.max(e.wait ?? 0, TIMES.rest)).toISOString(); await change(() => ({ rest: later })) }
      throw new Ended({ at: 'failed', why })
    }
    // Spread out, so that riders who were turned away together do not come back together.
    const ms = offline ? TIMES.waits.unreachable[2]! : Math.max(e.wait ?? 0, usual!) * (1 + 0.3 * Math.random())
    await rest(why, ms)
  }
  async function rest(why: Waiting, ms: number) {
    await save(); halt()
    tell({ at: 'waiting', why, until: new Date(Date.now() + ms).toISOString() })
    // Looked at every two seconds, because Chrome may not tell a worker that the connection is back.
    for (const end = Date.now() + ms; Date.now() < end && !(why === 'offline' && navigator.onLine);) await pause(Math.max(0, Math.min(2000, end - Date.now())), signal)
  }
  const won = () => { bad = 0; wins++ }
  async function listed(from: string, sure: boolean): Promise<Activity[]> {
    const all = new Map<string, Activity>(), get = async (oldest: string, newest?: string) => {
      for (let refused = false; ;) try {
        const got = await requests.list(oldest, newest), before = all.size; won(); for (const a of got) if (!all.has(a.id)) all.set(a.id, a)
        return all.size > before
      } catch (e) {
        if (!(e instanceof RequestFailed && e.why === 'refused')) await wait(e)
        else if (refused) await lost()
        // One refusal can come from something on the way, and connecting again is work for the rider.
        else { refused = true; await pause(TIMES.refused, signal) }
      }
    }
    if (!sure) { await get(from); return [...all.values()] }
    // It is not known whether a long answer is cut off, so the list has ended only when an answer brings nothing new.
    await get(daysBefore(today, 365 * DOWNLOAD.recentYears + 1))
    for (let more = true; more;) { const last = [...all.values()].map(a => a.start_date_local).sort()[0]; more = await get(FIRST, last) }
    return [...all.values()]
  }

  /** What each kept or expected ride should be, from the list alone. */
  let cycling: Activity[] = [], start = 0, from = FIRST, allListed = false, stubs: Activity[] = []
  const noRecording = (a: Activity) => allListed && !a.stream_types?.length
  const has = (a: Activity) => here.has(a.id) || !noRecording(a) && !unreadable.has(a.id)
  let limits = new Map<string, Threshold>()
  /** A ride that is held back by now still passes on the estimate it had, or the ride after it would change. */
  const reckon = () => thresholds(inOrder([...cycling, ...stubs.filter(a => here.has(a.id)).map(a => ({ ...a, icu_rolling_ftp: here.get(a.id)!.ftpAfter }))]), has, start)

  /** The queue as it has to be kept, for a visit that ends early. */
  const progress = (): Partial<Kept> => {
    const left = pending()
    return { toFetch: left.map(a => a.id), oldest: left.length ? least(...left.map(dayOf)) : null, unreadable: [...unreadable.values()], completeAfter: completeAfter(), older: older() }
  }
  let rides: NewRide[] = [], since = Date.now()
  async function save() {
    since = Date.now(); if (!rides.length) return
    const now = rides; rides = []; unsaved.clear()
    for (const { ride, from } of now) here.set(ride.id, metaOf(ride, CALCULATIONS, (from as KeptFrom).origin))
    const p = { ...progress(), failing: null }; is(await store.addRides(now, old => ({ ...keptOf(old), ...p } as Kept))); kept = { ...kept, ...p }
    tell({ at: 'downloading' })
  }
  /** `single` holds the rides a zip could not give. `partial` holds those of them that were kept from a damaged file. */
  const single = new Set<string>(), partial = new Set<string>(), tries = new Map<string, number>()
  let breath = Date.now()
  /** False when the recording cannot be worked out. With `more`, the ride stays in the queue and is asked for by itself. */
  async function keep(a: Activity, stream: Stream, more = false): Promise<boolean> {
    const from: KeptFrom = { kind: 'intervals', id: a.id, origin: originOf(a) }
    try { rides.push({ from, ride: summaryOf(a, stream, limits.get(a.id) ?? { before: 0, after: 0 }) }) } catch { return false }
    if (more) { partial.add(a.id); single.add(a.id) } else { queue.delete(a.id); unsaved.set(a.id, a); partial.delete(a.id); single.delete(a.id) }
    if (rides.length >= DOWNLOAD.saveEvery || Date.now() - since > 3000) await save()
    // Lets the page draw, and lets a request to stop come through.
    if (Date.now() - breath > 30) { await new Promise(done => setTimeout(done)); breath = Date.now() }
    halt(); return true
  }
  async function giveUp(a: Activity, why: Unread) {
    queue.delete(a.id); single.delete(a.id)
    // What the zip gave is better than nothing, and is not asked for again.
    if (!partial.delete(a.id)) unreadable.set(a.id, { id: a.id, date: dayOf(a), why })
    await change(() => progress())
  }

  async function compare() {
    tell({ at: 'listing' })
    const first = !kept.listed || !!o.all, old = is(await store.outOfDate()).some(f => f.kind === 'intervals' && (o.again || !unreadable.has(f.id)))
    if (o.again) unreadable.clear()
    from = first || old ? FIRST : least(daysBefore(today, DOWNLOAD.recheckDays), kept.newest && daysBefore(kept.newest, 7), kept.oldest, ...(o.again ? kept.unreadable.map(u => u.date) : []))
    const list = await listed(from, first)
    stubs = list.filter(a => !a.type || a.source === 'STRAVA'); cycling = inOrder(list.filter(a => isCycling(a) && !stubs.includes(a))); allListed = cycling.some(a => a.stream_types?.length)
    const byId = new Map(cycling.map(a => [a.id, a])), stubIds = new Set(stubs.map(a => a.id)), wanted = new Set(kept.toFetch)

    const all = is(await store.allRides()).filter(r => r.from.kind === 'intervals')
    for (const r of all) here.set(r.ride.id, metaOf(r.ride, r.version, (r.from as KeptFrom).origin))
    // Deleted on intervals.icu, or no longer a bike ride. An answer without most of many rides looks like a mistake, and is
    // believed only when another one says the same a day later.
    const inside = all.filter(r => (r.ride.start ?? r.ride.date) >= from), missing = inside.filter(r => !byId.has(r.ride.id) && !stubIds.has(r.ride.id))
    const odd = inside.length > DOWNLOAD.few && missing.length > inside.length / 2, earlier = kept.doubt, sure = !!earlier && Date.now() - Date.parse(earlier.at) >= DOWNLOAD.doubtHours * 36e5
    const deleted = odd ? missing.filter(r => sure && earlier.ids.includes(r.ride.id)) : missing, doubted = odd ? missing.filter(r => !deleted.includes(r)).map(r => r.ride.id) : []
    if (deleted.length) { is(await store.removeRides(deleted.map(r => r.from))); for (const r of deleted) here.delete(r.ride.id) }
    if (doubted.length || earlier) await change(() => ({ doubt: doubted.length ? { ids: doubted, at: earlier && !sure ? earlier.at : new Date().toISOString() } : null }))
    had = [...here.values()].reduce((d, r) => r.start && r.start.slice(0, 10) > d ? r.start.slice(0, 10) : d, '')
    start = first || from === FIRST ? 0 : [...here.values()].filter(r => r.start! < from).sort((a, b) => a.start!.localeCompare(b.start!)).at(-1)?.ftpAfter ?? 0
    limits = reckon()

    const patches: NewRide[] = []
    const recent = daysBefore(today, DOWNLOAD.recheckDays), kepts = new Map(all.map(r => [r.ride.id, r]))
    for (const a of cycling.toReversed()) {
      if (!has(a) || unreadable.has(a.id)) continue
      const r = kepts.get(a.id), meta = here.get(a.id), t = limits.get(a.id)!
      // A recording that is held back later cannot be read again, so the ride stays as it is.
      if (r && noRecording(a) && meta?.old) continue
      const again = !r || !meta || !noRecording(a) && (meta.old || outdated(meta, a, t) || a.start_date_local >= recent && meta.analyzed !== a.analyzed)
      if (again || wanted.has(a.id)) { queue.set(a.id, a); if (!again) { single.add(a.id); partial.add(a.id) } continue }
      const now = edited(r.ride, a, t); if (now) patches.push({ from: { kind: 'intervals', id: a.id, origin: originOf(a) } as KeptFrom, ride: now })
    }
    // Older calculations stay with these, and they do not make every visit read the whole list.
    for (const r of all) if (r.version < CALCULATIONS && here.has(r.ride.id) && !queue.has(r.ride.id)) unreadable.set(r.ride.id, { id: r.ride.id, date: r.ride.date, why: 'refused' satisfies Unread })
    before = null
    const newest = list.reduce<string | null>((d, a) => d === null || a.start_date_local.slice(0, 10) > d ? a.start_date_local.slice(0, 10) : d, kept.newest)
    const days = (x: Activity[]) => x.map(a => a.start_date_local.slice(0, 10)).sort(), isStrava = (a: Activity) => a.source === undefined || a.source === 'STRAVA'
    const p = { ...progress(), newest, listed: true, strava: joined(kept.strava, from, days(stubs.filter(isStrava))), heldBack: joined(kept.heldBack, from, days(stubs.filter(a => !isStrava(a)))) }
    if (patches.length) { is(await store.addRides(patches, k => ({ ...keptOf(k), ...p } as Kept))); for (const { ride, from } of patches) here.set(ride.id, metaOf(ride, CALCULATIONS, (from as KeptFrom).origin)) }
    await change(() => p); await account()
  }
  async function account() {
    is(await store.change('account', old => {
      const a = accountOf(cycling, has, today, old); return { ...old, ...a, missingDates: joined(old?.missingDates, from, a.missingDates!) }
    }))
    const now = estimatesOf(cycling); is(await store.change('rollingFtp', old => [...(old ?? []).filter(e => e.date < from), ...now]))
  }

  // ---- the two ways to fetch ----
  let size = DOWNLOAD.batch, zipFailures = 0
  /** Asks something small, to tell a problem with one ride from a problem with the token, the connection or the website. */
  async function works(): Promise<boolean> {
    for (let refused = false; ;) try { const yes = await requests.works(); if (yes || refused) { won(); return yes } refused = true; await pause(TIMES.refused, signal) } catch (e) { await wait(e) }
  }

  async function byZip(ids: string[]) {
    await save(); tell({ at: 'downloading' })
    const wanted = ids.map(id => queue.get(id)!), left = new Set(ids); let blob: Blob
    const failed = () => {
      zipFailures++; size = Math.max(DOWNLOAD.smallest, Math.floor(ids.length / 5))
      if (ids.length <= DOWNLOAD.smallest) for (const id of left) single.add(id)
    }
    try { blob = await requests.zip(ids) } catch (e) {
      const why = e instanceof RequestFailed ? e.why : 'stopped'
      if (why === 'refused' || why === 'gone' || why === 'tooMuch') return why === 'refused' && !await works() ? lost() : failed()
      if (why === 'server' || why === 'slow' || why === 'unreadable') failed()
      const lostLine = isOffline(); await wait(e)
      if (why === 'unreachable' && !lostLine && await works()) failed()
      return
    }
    for await (const r of readFiles([{ name: 'rides.zip', bytes: blob }])) {
      halt(); if (!('ride' in r)) continue
      const a = activityFor(r.file.slice(r.file.indexOf('/') + 1), r.ride, wanted); if (!a || !left.has(a.id) || !r.ride.stream) continue
      if (await keep(a, r.ride.stream, !!r.note)) left.delete(a.id)
    }
    await save()
    // Damaged, or cut off after the first few rides.
    if (left.size > ids.length / 2) return failed()
    won(); zipFailures = 0; size = Math.min(DOWNLOAD.batch, size * 5)
    for (const id of left) single.add(id)
  }
  async function byStreams(a: Activity) {
    tell({ at: 'downloading' })
    const day = localDay(); await change(k => ({ singles: { day, used: (k.singles.day === day ? k.singles.used : 0) + 1 } }))
    let all
    try { all = await requests.streams(a.id) } catch (e) {
      const why = e instanceof RequestFailed ? e.why : 'stopped'
      if (why === 'refused' && !await works()) return lost()
      if (why === 'refused' || why === 'gone' || why === 'tooMuch') return giveUp(a, why === 'refused' ? 'refused' : 'gone')
      if (why === 'busy' || why === 'denied' || why === 'stopped' || why === 'unreachable' && isOffline()) return wait(e)
      // Other rides go first. After a second failure it is this ride's own problem if anything else has worked in the meantime.
      const then = tries.get(a.id); if (then !== undefined && (wins > then || await works())) return giveUp(a, 'server')
      tries.set(a.id, wins); queue.delete(a.id); queue.set(a.id, a); single.add(a.id)
      return wait(e)
    }
    won()
    if (!all.some(s => Array.isArray(s.data) && s.data.length)) return giveUp(a, 'empty')
    let stream: Stream; try { stream = streamOf(all) } catch { return giveUp(a, 'damaged') }
    if (!await keep(a, stream)) await giveUp(a, 'damaged')
  }
  const singlesLeft = () => DOWNLOAD.singlesADay - (kept.singles.day === localDay() ? kept.singles.used : 0)

  async function fetchAll() {
    while (queue.size) {
      halt()
      const some = [...queue.values()], zips = DOWNLOAD.by === 'zip' && zipFailures < DOWNLOAD.zipFailures ? some.filter(a => !single.has(a.id)) : [], left = singlesLeft()
      if (zips.length) await byZip(zips.slice(0, here.size ? size : Math.min(size, DOWNLOAD.first)).map(a => a.id))
      else if (left > 0) await byStreams(some[0]!)
      else throw new Ended({ at: 'failed', why: 'tomorrow' })
    }
    await save()
  }

  try {
    const last = is(await standing(store)); before = last.counts; checked = last.checked
    if (last.at === 'off' || last.at === 'failed') throw await gone()
    kept = keptOf(is(await store.get('sync'))); tell({ at: 'starting' }); for (const u of kept.unreadable) unreadable.set(u.id, u)
    if (o.asked && kept.stopped) await change(() => ({ stopped: false }))
    if (kept.stopped) throw new Ended({ at: 'stopped' })
    const fresh = !kept.toFetch.length && checked !== null && Date.now() - Date.parse(checked) < DOWNLOAD.recheckMinutes * 6e4 && Date.now() >= Date.parse(checked)
    if (fresh && !o.asked && !o.all && !o.again) throw new Ended({ at: 'done' })
    const until = Date.parse(kept.rest ?? '') - Date.now(); if (until > 0) await rest('busy', Math.min(until, 864e5))
    await compare()
    for (const redone = new Set<string>();;) {
      await fetchAll()
      // A ride that turned out to have no recording no longer passes its estimate on, so the next one can need another start.
      limits = reckon()
      for (const a of cycling) { const r = here.get(a.id), t = limits.get(a.id); if (r && t && !noRecording(a) && !unreadable.has(a.id) && !redone.has(a.id) && (outdated(r, a, t) || r.ftpAfter !== (t.after || undefined))) { redone.add(a.id); single.delete(a.id); queue.set(a.id, a) } }
      if (!queue.size) break
      await change(() => progress())
    }
    await account(); checked = new Date().toISOString(); await change(() => ({ ...progress(), checked, rest: null, failing: null }))
    return tell({ at: 'done' })
  } catch (e) {
    // What has been worked out already is not thrown away.
    if (!(e instanceof Ended && e.status.why === 'store')) try { await save() } catch { /* the first reason counts */ }
    if (e instanceof Ended) return tell(e.status)
    if (e instanceof RequestFailed && e.why === 'stopped') return tell({ at: 'stopped' })
    try { await failed() } catch { /* the first reason counts */ }
    return tell({ at: 'failed', why: 'broken' })
  }
}
