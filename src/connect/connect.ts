// What the pages use to connect an intervals.icu account and keep its rides up to date.
//   const answer = takeAnswer()                       // first, before anything else on the page
//   const opened = await openStore(), account = await openAccount(opened.value)
//   if (answer) show(await finishSignIn(answer, opened.value))
//   account.watch(s => show(sentenceFor(s), s.counts))
//   account.resume()                                  // on every visit. It decides by itself whether there is anything to do
import { type Store, type StoredRide } from '../store/rides.ts'
import { WHY } from '../store/database.ts'
import { fromGarmin, type Origin } from './activity.ts'
import { NOTHING, standing, type Ending, type KeptFrom, type Status } from './download.ts'
import { TIMES } from './limits.ts'
import { giveBack, pause, type Fetch } from './requests.ts'
import { run, type Order } from './run.ts'
import { channelOf, type Said } from './turn.ts'
import type { FromWorker, ToWorker } from './worker.ts'

export { canConnect, finishSignIn, SIGN_IN_WHY, startSignIn, takeAnswer, type Answer, type SignedIn, type SignInProblem } from './sign-in.ts'
export { UNREAD_WHY, type Counts, type Ending, type Status, type Unread, type Waiting } from './download.ts'
export type { Origin } from './activity.ts'

export interface Account {
  status(): Status
  /** Calls `f` with every new state, from this tab or another one. Gives a function that stops it. */
  watch(f: (s: Status) => void): () => void
  /** For every visit. Goes on where the last one stopped, and does nothing after a recent check or when the rider stopped it. */
  resume(): void
  /** For a button. `all` reads the whole list again, which finds changes to older rides. `again` tries unreadable rides again. */
  start(o?: { all?: boolean; again?: boolean }): void
  /** Stops in every tab. The rides stay, and it starts again only with start(). */
  stop(): Promise<void>
  /** Ends the access and forgets the token. The rides stay. `ended` is false when intervals.icu could not be told, and the rider
   *  should then remove Develo in the intervals.icu settings. Call this before erasing the rides. */
  disconnect(): Promise<{ ended: boolean }>
  close(): void
}

const WHY_ENDED: Record<Exclude<Ending, 'store'>, string> = {
  offline: 'There is no internet connection.',
  unreachable: 'Intervals.icu could not be reached. The rides that are here have been saved, and the download goes on from there next time.',
  busy: 'Intervals.icu is getting too many requests at the moment. The rides that are here have been saved, and the download goes on from there next time.',
  server: 'Intervals.icu has a problem at the moment. The rides that are here have been saved, and the download goes on from there next time.',
  withdrawn: 'Intervals.icu no longer accepts this connection. This happens when access is removed in the intervals.icu settings, and can happen when Develo is connected in another browser. The rides that are here stay. Connect again to get new ones.',
  tomorrow: 'Some rides have to be downloaded one at a time, and today’s share of those has been used. The rest will follow on the next visit from tomorrow on.',
  broken: 'Something went wrong while the rides were being read. The rides that are here have been saved. Reload the page to try again.',
}
const WAITS = { offline: 'There is no internet connection. The download goes on when it is back.', unreachable: 'Intervals.icu cannot be reached right now. Another try follows soon.', busy: 'Intervals.icu is getting too many requests right now. The download goes on after a pause.', server: 'Intervals.icu has a problem right now. Another try follows soon.' }
const n = (count: number, one: string, many = `${one}s`) => `${count.toLocaleString('en-US')} ${count === 1 ? one : many}`

/** One or two sentences for each state. Dates, times and buttons are up to the page. */
export function sentenceFor(s: Status): string {
  const { here, toFetch, again, old } = s.counts, fresh = toFetch - again, some = `${n(here + again, 'ride')} of ${(here + toFetch).toLocaleString('en-US')}`
  // Rides that are read again stay on the pages, so they are never counted as missing.
  const redone = again ? `${n(again, 'ride')} ${s.at === 'downloading' || s.at === 'elsewhere' ? again === 1 ? 'is being' : 'are being' : again === 1 ? 'still has to be' : 'still have to be'} updated${old ? ' for a new version of Develo' : ''}. ${again === 1 ? 'It stays' : 'They stay'} usable in the meantime.` : ''
  const both = (...x: (string | false)[]) => x.filter(Boolean).join(' ')
  switch (s.at) {
    case 'off': return 'No intervals.icu account is connected.'
    case 'ready': return toFetch ? both(fresh > 0 && `${some} have been downloaded.`, redone) : 'The account is connected.'
    case 'stopped': return toFetch ? both('The download is stopped.', fresh > 0 && `${some} have been downloaded.`, redone) : 'Updates are stopped.'
    case 'starting': case 'listing': return 'Looking for new and changed rides.'
    case 'downloading': return both((fresh > 0 || !again) && `Downloading rides, newest first. ${some} are here.`, redone)
    case 'elsewhere': return both('Rides are being downloaded in another tab.', fresh > 0 && `${some} are here.`, redone)
    case 'waiting': return WAITS[s.why]
    case 'done': return here ? here === 1 ? 'The one ride from intervals.icu is here.' : `All ${n(here, 'ride')} from intervals.icu are here.` : noneFor(s)
    case 'failed': return s.why === 'store' ? WHY[s.store ?? 'damaged'] : WHY_ENDED[s.why]
  }
}
/** For an account that was read to the end and gave no ride: the reason, and what to do about it. */
function noneFor(s: Status): string {
  const { strava, heldBack, unreadable } = s.counts
  const why = strava ? `${n(strava, 'activity', 'activities')} in this account came from Strava, and intervals.icu does not pass those on.` : heldBack ? `Intervals.icu does not pass on the ${n(heldBack, 'activity', 'activities')} in this account.` : unreadable ? 'The recordings in this account could not be read.' : 'This account has no bike rides with a recording.'
  return `No rides could be downloaded. ${why} Open your ride files here instead. To get new rides without files, connect your bike computer or Zwift to intervals.icu directly.`
}
/** Notes on what is missing, for below the progress. Empty when nothing is. */
export function notesFor(s: Status): string[] {
  const { strava, heldBack, unreadable } = s.counts; if (s.at === 'done' && !s.counts.here) return []
  return [
    strava ? `${n(strava, 'activity', 'activities')} came to intervals.icu from Strava. Strava does not allow them to be passed on, so they cannot be shown here. They can be added as files instead.` : '',
    heldBack ? `Intervals.icu does not pass on ${n(heldBack, 'other activity', 'other activities')}.` : '',
    unreadable ? `${n(unreadable, 'ride')} could not be read.` : '',
  ].filter(Boolean)
}

/** The source and device of each ride by its id, for the credit that Garmin asks for next to its data. */
export const originsOf = (rides: readonly StoredRide[]): Map<string, Origin & { garmin: boolean }> => new Map(rides.flatMap(r => {
  const o = (r.from as KeptFrom).origin; return r.from.kind === 'intervals' && o ? [[r.ride.id, { ...o, garmin: fromGarmin(o) }]] : []
}))

const usualWorker = () => new Worker(new URL('./worker.ts', import.meta.url), { type: 'module' })
export interface Setup { base?: string; fetch?: Fetch; /** Null runs the download in the page. */ worker?: (() => Worker) | null }

export async function openAccount(store: Store, o: Setup = {}): Promise<Account> {
  const heard = new Set<(s: Status) => void>(), channel = channelOf(), fetch = o.fetch ?? ((a: string, h: RequestInit) => globalThis.fetch(a, h))
  const nothing = { counts: { here: 0, toFetch: 0, again: 0, old: 0, older: false, strava: 0, heldBack: 0, unreadable: 0, completeAfter: null }, checked: null }
  const now = async (): Promise<Status> => { const s = await standing(store); return s.ok ? s.value : { ...nothing, at: 'failed', why: 'store', store: s.why } }
  let status = await now(), mine: { who: string; control: AbortController; over: Promise<void> } | null = null, closed = false, next: Pick<Order, 'all' | 'again' | 'asked'> | null = null, useWorker = o.worker !== null && typeof Worker !== 'undefined'
  const tell = (s: Status) => { if (closed) return; status = s; for (const f of heard) f(s) }

  if (channel) channel.onmessage = e => {
    const m = e.data as Said<Status>
    // A tab says that it stopped when the rider wanted it and also when it was closed. The store knows which. A download of this tab hears of a real stop by itself.
    const look = () => { if (!mine) void now().then(s => { if (!mine) tell(s) }) }
    if ('stop' in m) return look()
    if (m.who === mine?.who || mine && status.at !== 'elsewhere') return
    if (m.status.at === 'stopped') return look()
    // The last word of another tab holds here as well. Anything before that is going on over there.
    tell(['done', 'failed', 'off'].includes(m.status.at) ? m.status : { at: 'elsewhere', counts: m.status.counts, checked: m.status.checked })
  }
  // Connected, disconnected or erased somewhere.
  const ignore = store.onChange(what => { if (what === 'connection' || what === 'erased') void now().then(s => { if (!mine) tell(s) }) })

  /** False when no worker could be started, for example because the rules of the website do not allow it. */
  const inWorker = (order: Order, signal: AbortSignal) => new Promise<boolean>(done => {
    let w: Worker, ready = false; try { w = (o.worker ?? usualWorker)() } catch { return done(false) }
    const send = (m: ToWorker) => w.postMessage(m), stop = () => { if (ready) send({ stop: true }); else end(true) }
    const end = (ok: boolean) => { clearTimeout(timer); signal.removeEventListener('abort', stop); w.terminate(); done(ok) }, timer = setTimeout(() => end(false), TIMES.worker)
    signal.addEventListener('abort', stop, { once: true })
    w.onmessage = ({ data }: MessageEvent<FromWorker>) => { if ('ready' in data) { ready = true; clearTimeout(timer); send({ run: order }) } else if ('status' in data) tell(data.status); else end(true) }
    w.onerror = e => { e.preventDefault(); if (ready) tell({ counts: status.counts, checked: status.checked, at: 'failed', why: 'broken' }); end(ready) }
  })
  function go(how: Pick<Order, 'all' | 'again' | 'asked'>) {
    if (closed) return
    // A wish for more than the usual check waits for the one under way. The usual check is already being done.
    if (mine) { if (how.all || how.again) next = how; return }
    const control = new AbortController(), who = crypto.randomUUID(), order: Order = { ...how, who, ...(o.base ? { base: o.base } : {}) }
    const over = (async () => {
      if (useWorker && await inWorker(order, control.signal)) return
      useWorker = false; if (!control.signal.aborted) await run(order, fetch, control.signal, tell)
    })().finally(() => { mine = null; const more = next; next = null; if (more && !control.signal.aborted) go(more) })
    mine = { who, control, over }
  }
  const halt = async () => { const m = mine; m?.control.abort(); await m?.over }

  return {
    status: () => status,
    watch: f => { heard.add(f); return () => { heard.delete(f) } },
    // Read again, because the connection may have been made a moment ago with the same store.
    resume: () => { void now().then(s => { if (mine) return; if (s.at === 'off' || s.at === 'stopped' || s.at === 'failed') tell(s); else go({}) }) },
    start: how => go({ ...how, asked: true }),
    stop: async () => {
      // This tab ends first, because a download that has just begun would take the mark away again.
      await halt(); await store.change('sync', old => ({ ...NOTHING, ...old, stopped: true }))
      try { channel?.postMessage({ stop: true } satisfies Said<Status>) } catch { /* closed */ }
      tell(await now())
    },
    disconnect: async () => {
      try { channel?.postMessage({ stop: true } satisfies Said<Status>) } catch { /* closed */ }
      await Promise.race([halt(), pause(5000)])
      const c = await store.connection(), ended = !c.ok || !c.value || await giveBack(fetch, c.value.token, o.base)
      await store.disconnect(); tell(await now())
      return { ended: ended && c.ok }
    },
    close: () => { closed = true; void halt(); ignore(); heard.clear(); channel?.close() },
  }
}
