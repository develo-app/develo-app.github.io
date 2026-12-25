// The rider's own rides and what is needed to fetch more of them, kept in this browser between visits. Settings are kept
// separately, in ../ui/settings.ts.
//   const opened = await openStore()
//   if (!opened.ok) explain(WHY[opened.why])
//   else { const got = await opened.value.allRides(); ... }
import type { RideSummary } from '../calc/evaluate.ts'
import type { LocalRides } from '../ui/local.ts'
import { deleteDatabase, openDatabase, result, SCHEMA, transact, Trouble, type Inside, type Result } from './database.ts'
import { CALCULATIONS } from './version.ts'
export { WHY, type Failed, type Result, type Why } from './database.ts'
export { CALCULATIONS } from './version.ts'

/** Where a ride came from. `fingerprint` is from fingerprintOf(). `origin` is what intervals.icu said about the service and device it got the ride from. */
export type From = { kind: 'intervals'; id: string; origin?: { source?: string; device?: string; analyzed?: string } } | { kind: 'file'; fingerprint: string }
export interface NewRide { from: From; ride: RideSummary }
/** `version` is the version of the calculations the summary was made with. */
export interface StoredRide extends NewRide { version: number }

/** Permission to read an intervals.icu account. `connectedAt` is an ISO date and time. */
export interface Connection { token: string; athleteId: string; athleteName: string; scopes: string[]; connectedAt: string }
/** Where a download stopped. `newest` is the latest activity date seen in the account's list. */
export interface SyncProgress { toFetch: string[]; newest: string | null; /** Activities that will not be tried again by themselves. */ unreadable: { id: string; date: string; why: string }[] }
/** The rolling threshold estimate reported on a date. */
export interface RollingFtp { date: string; watts: number }
/** What the pages need from an account besides its rides, as check/import_local.ts writes it. `today` is left out because it is the day of the visit. */
export type Account = Omit<LocalRides, 'rides' | 'today'>
/** The small records that can be read and changed. */
export interface Small { sync: SyncProgress; rollingFtp: RollingFtp[]; account: Account }
export type Changed = 'rides' | 'connection' | 'erased' | keyof Small

export interface Added { added: number; replaced: number; /** Files that were already here. */ unchanged: number }
/** Bytes are for the whole website and are the browser's estimate. They are null when the browser gives none. */
export interface Usage { rides: number; bytes: number | null; quota: number | null }

export interface Store {
  /** Saves all of these rides or none of them. A ride from the same activity is replaced. A file that is already here is left as
   *  it is, unless it was made with older calculations. `sync` changes the progress of a download in the same step, so the
   *  progress can never claim a ride that was not saved. It must give the same result when it runs twice. */
  addRides(rides: readonly NewRide[], sync?: (old: SyncProgress | null) => SyncProgress): Promise<Result<Added>>
  /** Every ride, in no particular order. The same ride can be here twice, once from a file and once from intervals.icu. */
  allRides(): Promise<Result<StoredRide[]>>
  /** Where the kept rides came from, without reading the rides. */
  savedFrom(): Promise<Result<From[]>>
  /** The rides made with older calculations. They can still be shown, and should be read from their source again. */
  outOfDate(): Promise<Result<From[]>>
  /** Gives the number of rides removed. */
  removeRides(from: readonly From[]): Promise<Result<number>>
  get<K extends keyof Small>(key: K): Promise<Result<Small[K] | null>>
  set<K extends keyof Small>(key: K, value: Small[K]): Promise<Result<void>>
  /** Reads and saves in one step, so that two tabs cannot undo each other's change. `f` must give the same result when it runs twice. */
  change<K extends keyof Small>(key: K, f: (old: Small[K] | null) => Small[K]): Promise<Result<Small[K]>>
  connection(): Promise<Result<Connection | null>>
  /** Fails with 'otherAthlete' while rides from a different account are kept, so two people's rides are never mixed. */
  connect(c: Connection): Promise<Result<void>>
  /** Forgets the token. The rides and the progress of the download stay, for when the same account connects again. With `ended`
   *  it was intervals.icu that no longer accepts the token. That is remembered until the rider connects or disconnects. */
  disconnect(ended?: boolean): Promise<Result<void>>
  /** When intervals.icu stopped accepting the token, as an ISO date and time. Null when it did not. */
  ended(): Promise<Result<string | null>>
  usage(): Promise<Result<Usage>>
  /** Calls `f` when another tab, or another open store in this one, changes something. Gives a function that stops it. Never
   *  called in a browser without BroadcastChannel. */
  onChange(f: (what: Changed) => void): () => void
  close(): void
}

// ---- the parts ----
const RIDES = 'rides', SMALL = 'small', BY_VERSION = 'version'
/** Names in the store of small records that only this file uses. `mark` is a new random number after every erase. */
const MARK = 'mark', CONNECTION = 'connection', ATHLETE = 'athlete', ENDED = 'ended'
const PAGE = 500

const keyOf = (f: From) => f.kind === 'intervals' ? `intervals:${f.id}` : `file:${f.fingerprint}`
function fromOf(key: IDBValidKey): From {
  const text = String(key), id = text.slice(text.indexOf(':') + 1)
  return text.startsWith('file:') ? { kind: 'file', fingerprint: id } : { kind: 'intervals', id }
}
const FROM_INTERVALS = () => IDBKeyRange.bound('intervals:', 'intervals;', false, true)   // ";" follows ":"

function upgrade(r: IDBOpenDBRequest, from: number) {
  if (from < 1) {
    r.result.createObjectStore(RIDES).createIndex(BY_VERSION, 'version')
    r.result.createObjectStore(SMALL).put(Math.random(), MARK)
  }
}

const CHANNEL = 'develo.rides'
const channel = () => { try { return new BroadcastChannel(CHANNEL) } catch { return null } }

// ---- the store ----
/** Opens the kept rides, and makes an empty place for them on the first visit. After an erase, open it again. */
export const openStore = (): Promise<Result<Store>> => result(async () => {
  let open: Promise<IDBDatabase> | null = null, mark: unknown
  const said = channel(), heard = new Set<(what: Changed) => void>()
  if (said) said.onmessage = e => heard.forEach(f => f(e.data as Changed))
  const tell = (what: Changed) => { try { said?.postMessage(what) } catch { /* closed */ } }

  const database = () => open ??= openDatabase(SCHEMA, upgrade).then(db => {
    // Another tab wants to erase or upgrade. Anything being saved here is finished first.
    const gone = () => { open = null }
    db.onversionchange = () => { db.close(); gone() }
    db.onclose = gone
    return db
  }, e => { open = null; throw e })

  async function run<T>(mode: IDBTransactionMode, body: (t: Inside) => Promise<T>): Promise<T> {
    for (let again = false; ; again = true) {
      try {
        const db = await database()
        return await transact(db, mode, async t => {
          // A download still running in this tab must not bring back rides that were erased in another one.
          if (await t.ask(t.store(SMALL).get(MARK)) !== mark) throw new Trouble('erased')
          return body(t)
        })
      } catch (e) {
        // Safari can drop the connection of a page that was in the background. One new connection is tried.
        const name = (e as DOMException | null)?.name
        if (again || e instanceof Trouble || name !== 'InvalidStateError' && name !== 'UnknownError' && name !== 'AbortError') throw e
        const old = open; open = null; void old?.then(db => db.close(), () => undefined)
      }
    }
  }
  const small = <T>(t: Inside, key: string) => t.ask(t.store(SMALL).get(key)).then(v => (v ?? null) as T | null)
  const change = <K extends keyof Small>(key: K, f: (old: Small[K] | null) => Small[K]) => result(async () => {
    const v = await run('readwrite', async t => { const v = f(await small<Small[K]>(t, key)); t.send(t.store(SMALL).put(v, key)); return v })
    tell(key); return v
  })

  try { mark = await transact(await database(), 'readonly', t => t.ask(t.store(SMALL).get(MARK))) } catch (e) { said?.close(); throw e }

  return {
    addRides: (rides, sync) => result(async () => {
      const last = new Map(rides.map(r => [keyOf(r.from), r])), out = await run('readwrite', async t => {
        const store = t.store(RIDES), out: Added = { added: 0, replaced: 0, unchanged: 0 }
        const old = await Promise.all([...last].map(([key, r]) => r.from.kind === 'file' ? t.ask(store.get(key)) : t.ask(store.getKey(key))));
        [...last].forEach(([key, { from, ride }], i) => {
          if (from.kind === 'file' && old[i] && (old[i] as StoredRide).version >= CALCULATIONS) { out.unchanged++; return }
          t.send(store.put({ from, version: CALCULATIONS, ride } satisfies StoredRide, key)); if (old[i] === undefined) out.added++; else out.replaced++
        })
        if (sync) t.send(t.store(SMALL).put(sync(await small<SyncProgress>(t, 'sync')), 'sync'))
        return out
      })
      if (out.added || out.replaced) tell('rides')
      if (sync) tell('sync')
      return out
    }),
    allRides: () => result(() => run('readonly', async t => {
      const out: StoredRide[] = []; let after: string | null = null
      // In parts, because a browser can refuse to hand over a very large answer at once.
      for (;;) {
        const range: IDBKeyRange | null = after === null ? null : IDBKeyRange.lowerBound(after, true), part: StoredRide[] = await t.ask(t.store(RIDES).getAll(range, PAGE))
        for (const r of part) out.push(r)
        if (part.length < PAGE) return out
        after = keyOf(part.at(-1)!.from)
      }
    })),
    savedFrom: () => result(() => run('readonly', async t => (await t.ask(t.store(RIDES).getAllKeys())).map(fromOf))),
    outOfDate: () => result(() => run('readonly', async t => (await t.ask(t.store(RIDES).index(BY_VERSION).getAllKeys(IDBKeyRange.upperBound(CALCULATIONS, true)))).map(fromOf))),
    removeRides: from => result(async () => {
      const n = await run('readwrite', async t => {
        const store = t.store(RIDES), keys = [...new Set(from.map(keyOf))], here = (await Promise.all(keys.map(k => t.ask(store.getKey(k))))).filter(k => k !== undefined)
        for (const k of here) t.send(store.delete(k))
        return here.length
      })
      if (n) tell('rides')
      return n
    }),
    get: <K extends keyof Small>(key: K) => result(() => run('readonly', t => small<Small[K]>(t, key))),
    set: async (key, value) => { const r = await change(key, () => value); return r.ok ? { ok: true, value: undefined } : r },
    change,
    connection: () => result(() => run('readonly', t => small<Connection>(t, CONNECTION))),
    connect: c => result(async () => {
      await run('readwrite', async t => {
        const before = await small<string>(t, ATHLETE), store = t.store(SMALL)
        if (before !== null && before !== c.athleteId) {
          if (await t.ask(t.store(RIDES).count(FROM_INTERVALS()))) throw new Trouble('otherAthlete')
          for (const key of ['sync', 'rollingFtp', 'account'] satisfies (keyof Small)[]) t.send(store.delete(key))
        }
        t.send(store.put(c, CONNECTION)); t.send(store.put(c.athleteId, ATHLETE)); t.send(store.delete(ENDED))
      })
      tell('connection')
    }),
    disconnect: (ended = false) => result(async () => {
      const now = new Date().toISOString()
      await run('readwrite', async t => { const store = t.store(SMALL); t.send(store.delete(CONNECTION)); t.send(ended ? store.put(now, ENDED) : store.delete(ENDED)) }); tell('connection')
    }),
    ended: () => result(() => run('readonly', t => small<string>(t, ENDED))),
    usage: () => result(async () => {
      const rides = await run('readonly', t => t.ask(t.store(RIDES).count())), e = await Promise.resolve(globalThis.navigator?.storage?.estimate?.()).catch(() => undefined)
      return { rides, bytes: e?.usage ?? null, quota: e?.quota ?? null }
    }),
    onChange: f => { heard.add(f); return () => { heard.delete(f) } },
    close: () => { said?.close(); heard.clear(); const old = open; open = null; void old?.then(db => db.close(), () => undefined) },
  }
})

// ---- without an open store ----
/** Removes every ride, the connection with its token, and every small record. Needs no open store, so it also works on a
 *  damaged database, one from a newer version, and one that is open in other tabs. Stores that were open give 'erased' from then
 *  on, in every tab. Settings are not touched. */
export const eraseRides = (): Promise<Result<void>> => result(async () => {
  let emptied = false
  try {
    const db = await openDatabase(undefined, r => r.transaction!.abort())
    db.onversionchange = () => db.close()
    try {
      await transact(db, 'readwrite', async t => {
        for (const name of db.objectStoreNames) t.send(t.store(name).clear())
        t.send(t.store(SMALL).put(Math.random(), MARK))
      })
      emptied = true
    } finally { db.close() }
  } catch (e) { if (e instanceof Trouble && e.why === 'unavailable') throw e }
  // Emptying works while other tabs are open. Deleting also gives the space back, and is all there is for a damaged database.
  try { await deleteDatabase() } catch (e) { if (!emptied) throw e }
  const c = channel(); c?.postMessage('erased' satisfies Changed); c?.close()
})

/** Asks the browser not to clear this website's data by itself. 'no' is common, and the rides are still kept then, but the
 *  browser may remove them when space runs low or after a long time without a visit. 'unknown' means the browser cannot say.
 *  Firefox asks the rider, so the answer can take as long as the rider does. Erasing browsing data removes rides either way. */
export async function askToKeep(): Promise<'yes' | 'no' | 'unknown'> {
  try {
    const s = globalThis.navigator?.storage
    if (!s?.persist) return 'unknown'
    return await s.persisted() || await s.persist() ? 'yes' : 'no'
  } catch { return 'unknown' }
}

/** The same for the same file, whatever its name. Give it the unzipped contents, so that ride.fit and ride.fit.gz match. */
export async function fingerprintOf(file: BufferSource): Promise<string> {
  return Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', file)), b => b.toString(16).padStart(2, '0')).join('')
}
