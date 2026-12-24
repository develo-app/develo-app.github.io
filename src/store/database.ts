// The browser's database, with a limit on every wait and one typed reason for every failure. What is kept in it is in rides.ts.

/** Why something could not be done. `WHY` has a sentence for each. */
export type Why = 'unavailable' | 'full' | 'damaged' | 'blocked' | 'newer' | 'erased' | 'slow' | 'otherAthlete' | 'notKept'
export const WHY: Record<Why, string> = {
  unavailable: 'This browser does not allow rides to be kept. That can happen in a private window, or when site data is turned off in the browser settings.',
  full: 'There is no storage space left on this device. Rides saved earlier are still here, but they may not open until some space is free.',
  damaged: 'The saved rides could not be read or changed. Reload the page. If that does not help, erase the rides and add them again.',
  blocked: 'Develo is open in another tab that has to close first. Close the other tabs, then reload this page.',
  newer: 'A newer version of Develo has been used in this browser. Reload the page to get it.',
  erased: 'The rides were erased, possibly in another tab. Reload the page.',
  slow: 'The browser took too long to answer. Reload the page and try again.',
  otherAthlete: 'The rides kept in this browser came from a different intervals.icu account. Erase them before connecting this one.',
  notKept: 'These rides could not be saved because part of them is not something the browser can keep.',
}
/** `detail` is the browser's own message, for a bug report. */
export interface Failed { ok: false; why: Why; detail: string }
export type Result<T> = { ok: true; value: T } | Failed

export class Trouble extends Error { why: Why; constructor(why: Why, detail = '') { super(detail || why); this.why = why } }
const REASONS: Record<string, Why> = { QuotaExceededError: 'full', VersionError: 'newer', SecurityError: 'unavailable', NotAllowedError: 'unavailable', DataCloneError: 'notKept' }
export function failed(e: unknown): Failed {
  const x = e as { name?: string; message?: string } | null, detail = `${x?.name ?? 'Error'}: ${x?.message ?? ''}`
  // Chrome can report a full disk as UnknownError, with only the message to tell it from damage.
  return { ok: false, why: e instanceof Trouble ? e.why : REASONS[x?.name ?? ''] ?? (/NO_SPACE|full disk/i.test(detail) ? 'full' : 'damaged'), detail }
}
/** Nothing in this folder rejects for a reason the page should explain. It gives a Failed instead. */
export const result = async <T>(f: () => Promise<T>): Promise<Result<T>> => { try { return { ok: true, value: await f() } } catch (e) { return failed(e) } }

export const NAME = 'develo'
/** The shape of the database. Raise it to add a store or an index, and bring older databases along in upgrade(). */
export const SCHEMA = 1
/** Longest waits in milliseconds: for a database to open, for another tab to let go of it, and between two signs of progress. */
export const WAIT = { open: 10_000, blocked: 3_000, quiet: 30_000 }

function factory(): IDBFactory {
  let f: IDBFactory | undefined
  try { f = globalThis.indexedDB } catch (e) { throw new Trouble('unavailable', String(e)) }
  if (!f) throw new Trouble('unavailable', 'There is no IndexedDB.')
  return f
}

/** One request to open or delete. An answer that comes after the wait has ended is undone, so no connection is left open. */
function settle<T>(ask: (f: IDBFactory) => IDBOpenDBRequest, got: (r: IDBOpenDBRequest) => T, late: (r: IDBOpenDBRequest) => void, upgrade?: (r: IDBOpenDBRequest, from: number) => void): Promise<T> {
  return new Promise((done, fail) => {
    const r = ask(factory())
    let over = false, timer = setTimeout(() => stop(new Trouble('slow', 'The database did not open.')), WAIT.open)
    const stop = (e: unknown) => { over = true; clearTimeout(timer); fail(e) }
    r.onblocked = () => { if (over) return; clearTimeout(timer); timer = setTimeout(() => stop(new Trouble('blocked')), WAIT.blocked) }
    r.onupgradeneeded = e => { clearTimeout(timer); if (over) r.transaction!.abort(); else upgrade?.(r, e.oldVersion) }
    r.onsuccess = () => { if (over) return late(r); over = true; clearTimeout(timer); done(got(r)) }
    // Firefox reports a private window that keeps nothing as InvalidStateError.
    r.onerror = e => { e.preventDefault(); if (!over) stop(r.error?.name === 'InvalidStateError' ? new Trouble('unavailable', r.error.message) : r.error) }
  })
}
const close = (r: IDBOpenDBRequest) => r.result.close()
/** Without a version, an existing database opens whatever its version is. */
export const openDatabase = (version: number | undefined, upgrade: (r: IDBOpenDBRequest, from: number) => void) => settle(f => f.open(NAME, version), r => r.result, close, upgrade)
export const deleteDatabase = () => settle(f => f.deleteDatabase(NAME), () => undefined, () => undefined)

/** What a transaction can use. `ask` waits for an answer. `send` does not: if it fails, the whole transaction fails. */
export interface Inside { store: (name: string) => IDBObjectStore; ask: <T>(r: IDBRequest<T>) => Promise<T>; send: (r: IDBRequest) => void }

/** Runs `body` in one transaction. Either all of it is saved, or none of it. `body` may wait only for `ask`. */
export function transact<T>(db: IDBDatabase, mode: IDBTransactionMode, body: (t: Inside) => Promise<T>): Promise<T> {
  return new Promise((done, fail) => {
    const tx = db.transaction([...db.objectStoreNames], mode)
    let value: T, first: unknown = null, timer: ReturnType<typeof setTimeout>
    const undo = (e: unknown) => { first ??= e; try { tx.abort() } catch { /* already over */ } }
    // Undone first, so "too slow" also means that nothing was saved.
    const alive = () => { clearTimeout(timer); timer = setTimeout(() => { undo(new Trouble('slow', 'The database stopped answering.')); fail(first) }, WAIT.quiet) }
    alive()
    tx.oncomplete = () => { clearTimeout(timer); done(value) }
    // The transaction knows why it was stopped. The requests in it only know that they were. Safari gives no reason at all when
    // the disk is full.
    tx.onabort = () => { clearTimeout(timer); fail(tx.error ?? first ?? new Trouble(mode === 'readwrite' ? 'full' : 'damaged', 'The browser stopped without giving a reason.')) }
    const send = (r: IDBRequest) => { r.onsuccess = alive }
    const ask = <A>(r: IDBRequest<A>) => new Promise<A>((yes, no) => { r.onsuccess = () => { alive(); yes(r.result) }; r.onerror = () => no(r.error) })
    body({ store: name => tx.objectStore(name), ask, send }).then(v => { value = v }, undo)
  })
}
