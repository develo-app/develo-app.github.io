// The requests to intervals.icu, one at a time and never faster than allowed. The token goes only into a request header, and no
// error made here holds it, an address or an answer.
import { FIELDS, readList, STREAMS, type Activity, type SavedStream } from './activity.ts'
import { BASE, TIMES } from './limits.ts'

export type Problem =
  /** No answer. The browser gives the same error for a lost connection and for an answer it may not show to the page. */
  | 'unreachable' | 'slow' | 'busy' | 'server'
  /** 401: the token is not accepted. 403 can also be about a single activity. */
  | 'denied' | 'refused'
  | 'gone' | 'tooMuch' | 'unreadable' | 'stopped'
export class RequestFailed extends Error {
  why: Problem; /** Milliseconds intervals.icu asked to wait, when the browser lets the page see that. */ wait?: number
  constructor(why: Problem, wait?: number) { super(why); this.why = why; this.wait = wait }
}
const whyOf = (status: number): Problem => status === 401 ? 'denied' : status === 403 ? 'refused' : status === 429 ? 'busy' : status === 404 || status === 410 ? 'gone' : status >= 500 || status === 408 ? 'server' : 'tooMuch'

export type Fetch = (address: string, how: RequestInit) => Promise<Response>
export const pause = (ms: number, signal?: AbortSignal) => new Promise<void>((done, no) => {
  if (signal?.aborted) return no(new RequestFailed('stopped'))
  const stop = () => { clearTimeout(timer); no(new RequestFailed('stopped')) }, timer = setTimeout(() => { signal?.removeEventListener('abort', stop); done() }, ms)
  signal?.addEventListener('abort', stop, { once: true })
})

/** One request, including reading its answer, with a limit on the whole wait. */
export async function ask<T>(fetch: Fetch, address: string, how: RequestInit, longest: number, read: (r: Response) => Promise<T>, signal?: AbortSignal): Promise<T> {
  if (signal?.aborted) throw new RequestFailed('stopped')
  const control = new AbortController(), stop = () => control.abort(); let late = false
  signal?.addEventListener('abort', stop, { once: true })
  const timer = setTimeout(() => { late = true; stop() }, longest)
  try {
    const r = await fetch(address, { ...how, signal: control.signal, credentials: 'omit', cache: 'no-store', referrerPolicy: 'no-referrer' })
    if (!r.ok) { const s = Number(r.headers.get('Retry-After')); void r.body?.cancel().catch(() => undefined); throw new RequestFailed(whyOf(r.status), s > 0 ? s * 1000 : undefined) }
    return await read(r)
  } catch (e) {
    if (signal?.aborted) throw new RequestFailed('stopped')
    if (late) throw new RequestFailed('slow')
    // The browser's own message can hold the address, so it is not passed on.
    throw e instanceof RequestFailed ? e : new RequestFailed(e instanceof SyntaxError ? 'unreadable' : 'unreachable')
  } finally { clearTimeout(timer); signal?.removeEventListener('abort', stop) }
}

export interface Requests {
  /** Newest first. `newest` is a local date and time, and the present when left out. */
  list(oldest: string, newest?: string): Promise<Activity[]>
  zip(ids: readonly string[]): Promise<Blob>
  streams(id: string): Promise<SavedStream[]>
  /** Whether the token still works, with the smallest question there is. */
  works(): Promise<boolean>
}
export function requestsWith(o: { fetch: Fetch; base?: string; token: () => Promise<string>; signal: AbortSignal }): Requests {
  let last = 0
  const send = async <T>(path: string, query: Record<string, string>, longest: number, read: (r: Response) => Promise<T>, method = 'GET') => {
    const wait = last + TIMES.gap - Date.now(); if (wait > 0) await pause(wait, o.signal)
    const token = await o.token(); last = Date.now()
    return ask(o.fetch, `${o.base ?? BASE}/api/v1/${path}?${new URLSearchParams(query)}`, { method, headers: { Authorization: `Bearer ${token}` } }, longest, read, o.signal)
  }
  const list = (oldest: string, newest?: string, limit?: number) => send('athlete/0/activities', { oldest, ...(newest ? { newest } : {}), ...(limit ? { limit: String(limit) } : {}), fields: FIELDS.join() }, TIMES.longest.list, async r => {
    const got = readList(await r.json()); if (!got) throw new RequestFailed('unreadable')
    return got
  })
  return {
    list,
    zip: ids => send('athlete/0/download-fit-files', { ids: ids.join() }, TIMES.longest.zip, async r => { const b = await r.blob(); if (!b.size) throw new RequestFailed('unreadable'); return b }, 'POST'),
    streams: id => send(`activity/${encodeURIComponent(id)}/streams.json`, { types: STREAMS.join() }, TIMES.longest.one, async r => {
      const got: unknown = await r.json(); if (!Array.isArray(got)) throw new RequestFailed('unreadable')
      return got.filter(s => s && typeof s === 'object' && typeof s.type === 'string') as SavedStream[]
    }),
    works: async () => {
      try { await list('2000-01-01', undefined, 1); return true } catch (e) { if (e instanceof RequestFailed && (e.why === 'denied' || e.why === 'refused')) return false; throw e }
    },
  }
}

/** Ends the app's access to the account. True only when intervals.icu said so. */
export async function giveBack(fetch: Fetch, token: string, base = BASE): Promise<boolean> {
  try { await ask(fetch, `${base}/api/v1/disconnect-app`, { method: 'DELETE', headers: { Authorization: `Bearer ${token}` } }, TIMES.longest.token, async () => undefined); return true }
  // A token that is not accepted has no access left to end.
  catch (e) { return e instanceof RequestFailed && e.why === 'denied' }
}
