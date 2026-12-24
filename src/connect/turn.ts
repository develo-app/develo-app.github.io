// Only one tab downloads at a time. The browser gives the turn to the next tab when one is closed, even by a crash.
import { TIMES } from './limits.ts'
import { pause } from './requests.ts'

const NAME = 'develo.download'
/** What open tabs tell each other. `who` is a random number for each download. */
export type Said<S> = { who: string; status: S } | { stop: true }
export const channelOf = () => { try { return new BroadcastChannel(NAME) } catch { return null } }

/**
 * Runs `work` when no other tab is at it. `waiting` is called when there is one. `silent` gives how long that tab has said
 * nothing, in milliseconds. After a long silence it is taken for frozen, and its turn is taken away: its `signal` is then stopped.
 * Without Web Locks, which every browser that can open a zip has, tabs do not wait for each other.
 */
export async function inTurn<T>(signal: AbortSignal, waiting: () => void, silent: () => number, work: (signal: AbortSignal) => Promise<T>): Promise<T | null> {
  const locks = globalThis.navigator?.locks; if (!locks) return work(signal)
  const NONE = {}, once = async (how: LockOptions, granted = () => {}): Promise<T | typeof NONE | null> => {
    const mine = new AbortController(), stop = () => mine.abort(); let running: Promise<T> | null = null
    if (signal.aborted) return null
    signal.addEventListener('abort', stop, { once: true })
    try { return await locks.request(NAME, how, lock => { if (!lock) return NONE; granted(); return running = work(mine.signal) }) }
    // The turn was taken away, or the wait for it ended.
    catch { stop(); await (running as Promise<T> | null)?.catch(() => undefined); return running ? NONE : null } finally { signal.removeEventListener('abort', stop) }
  }
  let got = await once({ ifAvailable: true })
  while (got === NONE && !signal.aborted) {
    waiting()
    const over = new AbortController(), watch = new AbortController(), stop = () => over.abort(); let frozen = false
    signal.addEventListener('abort', stop, { once: true })
    void (async () => { for (;;) { await pause(TIMES.silence / 12, watch.signal); if (silent() > TIMES.silence) { frozen = true; return over.abort() } } })().catch(() => undefined)
    const next = await once({ signal: over.signal }, () => watch.abort()); signal.removeEventListener('abort', stop); watch.abort()
    got = next === null && frozen ? await once({ steal: true }) : next
  }
  return got === NONE ? null : got as T | null
}
