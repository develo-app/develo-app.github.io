// One download with its own place in the queue of open tabs. The same code runs in the worker and in the page.
import { openStore } from '../store/rides.ts'
import { download, standing, type Options, type Status } from './download.ts'
import { TIMES } from './limits.ts'
import { channelOf, inTurn, type Said } from './turn.ts'

/** What the page asks for. It can be sent to a worker, so it holds no functions, and never the token. */
export type Order = Pick<Options, 'base' | 'all' | 'again' | 'asked'> & { who: string }

/** Tells every state to `tell` and to the other tabs. */
export async function run(order: Order, fetch: Options['fetch'], signal: AbortSignal, tell: (s: Status) => void): Promise<void> {
  const opened = await openStore()
  if (!opened.ok) return tell({ at: 'failed', why: 'store', store: opened.why, checked: null, counts: { here: 0, toFetch: 0, again: 0, old: 0, older: false, strava: 0, heldBack: 0, unreadable: 0, completeAfter: null } })
  const store = opened.value, channel = channelOf(), stopped = new AbortController(), stop = () => stopped.abort()
  let last: Status | null = null, heard = Date.now(), waited = false
  signal.addEventListener('abort', stop, { once: true }); if (signal.aborted) stop()
  const say = (s: Status) => { last = s; tell(s); try { channel?.postMessage({ who: order.who, status: s } satisfies Said<Status>) } catch { /* closed */ } }
  if (channel) channel.onmessage = e => { const m = e.data as Said<Status>; if ('stop' in m) stop(); else heard = Date.now() }
  let beat: ReturnType<typeof setInterval> | undefined
  try {
    const before = await standing(store)
    const none = await inTurn(stopped.signal, () => { heard = Date.now(); waited = true; clearInterval(beat); if (before.ok) tell({ ...before.value, at: 'elsewhere' } as Status) }, () => Date.now() - heard, async s => {
      beat = setInterval(() => { if (last) say(last) }, TIMES.beat)
      // After a wait the other tab may have finished, or the rider may have stopped it there, so this is no longer a fresh request.
      // When the turn is taken away, the tab that has it now does the talking.
      return download({ ...order, asked: order.asked && !waited, store, fetch, signal: s, tell: v => { if (!s.aborted || stopped.signal.aborted) say(v) } })
    }) === null
    if (none) { const now = await standing(store); if (now.ok) tell(now.value.at === 'off' || now.value.at === 'failed' ? now.value : { ...now.value, at: 'stopped' }) }
  } finally { clearInterval(beat); signal.removeEventListener('abort', stop); channel?.close(); store.close() }
}
