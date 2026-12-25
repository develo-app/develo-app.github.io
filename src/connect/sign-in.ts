// Signing in to intervals.icu. The page leaves for intervals.icu and comes back with a code in its address, which is exchanged
// for a token. The app has no secret: a random text made here, of which only the hash is sent ahead, proves that the page asking
// for the token is the one that asked for the code.
//   const answer = takeAnswer()          // before anything else on the page runs
//   if (answer) show(await finishSignIn(answer, store))
import type { Store } from '../store/rides.ts'
import type { Why } from '../store/database.ts'
import { CALENDAR } from './calendar.ts'
import { BASE, CLIENT_ID, RETURN_TO, SCOPE, TIMES } from './limits.ts'
import { ask, giveBack, pause, RequestFailed, type Fetch } from './requests.ts'

export type SignInProblem = 'notReady' | 'wrongAddress' | 'notKept' | 'declined' | 'otherTab' | 'mismatch' | 'late' | 'noActivities' | 'server' | 'unreachable' | 'otherAthlete' | 'notSaved'
export const SIGN_IN_WHY: Record<SignInProblem, string> = {
  notReady: 'Connecting an intervals.icu account is not possible yet.',
  wrongAddress: 'An intervals.icu account can only be connected at the main address of Develo.',
  notKept: 'This browser does not let the page keep what it needs to sign in. That can happen in a private window, or when site data is turned off in the browser settings.',
  declined: 'Access was not allowed on intervals.icu, so nothing was connected. The account is unchanged.',
  otherTab: 'This sign-in was started in another tab, or its page was opened a second time. Connect again in this tab.',
  mismatch: 'The answer did not belong to the sign-in started here, so it was not used. Connect again.',
  late: 'Intervals.icu did not accept the sign-in. It has to be finished within two minutes and works only once. Connect again.',
  noActivities: 'Permission to read activities was not given, so there would be nothing to show. Connect again and leave activities switched on.',
  server: 'Intervals.icu could not finish the sign-in because of a problem on its side. Try again in a few minutes.',
  unreachable: 'Intervals.icu could not be reached. Check the internet connection, then connect again.',
  otherAthlete: 'The rides kept in this browser came from a different intervals.icu account. Erase them before connecting this one.',
  notSaved: 'The connection could not be saved in this browser. Nothing was connected.',
}

/** Kept for this tab only, until the rider comes back. */
interface Pending { state: string; verifier: string; back: string }
const KEY = 'develo.signIn'
interface Page { location: Pick<Location, 'origin' | 'pathname' | 'search' | 'hash'>; history: Pick<History, 'replaceState'>; session: Pick<Storage, 'getItem' | 'setItem' | 'removeItem'> }
// Reading sessionStorage can throw by itself, so it is read only where that is caught.
const here = (): Page => ({ location, history, get session() { return sessionStorage } })

const text = (b: Uint8Array) => btoa(String.fromCharCode(...b)).replaceAll('+', '-').replaceAll('/', '_').replaceAll('=', '')
const random = () => text(crypto.getRandomValues(new Uint8Array(32)))
/** The hash of the verifier in the form intervals.icu expects. */
export const challengeOf = async (verifier: string) => text(new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(verifier))))

export const canConnect = (clientId = CLIENT_ID) => clientId !== ''
const local = (address: string) => /^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?\/$/.test(address)
const addressOf = (l: Page['location']) => { const at = (l.origin + l.pathname).replace(/index\.html$/, ''); return RETURN_TO.includes(at) || local(at) && RETURN_TO.some(local) ? at : null }

/** The address on intervals.icu to send the rider to. `from` is the page to show afterwards, such as #/settings. */
export async function startSignIn(o: { clientId?: string; base?: string; from?: string; page?: Page; /** Also asks for permission to change the calendar. */ calendar?: boolean } = {}): Promise<{ ok: true; address: string } | { ok: false; why: SignInProblem }> {
  const clientId = o.clientId ?? CLIENT_ID, page = o.page ?? here(); if (!canConnect(clientId)) return { ok: false, why: 'notReady' }
  const back = addressOf(page.location); if (!back) return { ok: false, why: 'wrongAddress' }
  try {
    const pending: Pending = { state: random(), verifier: random(), back: o.from ?? page.location.hash }
    page.session.setItem(KEY, JSON.stringify(pending))
    return { ok: true, address: `${o.base ?? BASE}/oauth/authorize?${new URLSearchParams({ client_id: clientId, redirect_uri: back, scope: o.calendar ? `${SCOPE},${CALENDAR}` : SCOPE, state: pending.state, code_challenge: await challengeOf(pending.verifier), code_challenge_method: 'S256' })}` }
  } catch { return { ok: false, why: 'notKept' } }
}

/** What intervals.icu put in the address of the page. */
export interface Answer { code: string; state: string; error: string }
/** Takes the answer out of the address, so that the code is not left in the address bar, the history, a bookmark or a copied link. Null on an ordinary visit. */
export function takeAnswer(page: Omit<Page, 'session'> = here()): Answer | null {
  const q = new URLSearchParams(page.location.search), code = q.get('code') ?? '', error = q.get('error') ?? '', state = q.get('state') ?? ''
  if (!code && !error) return null
  for (const k of ['code', 'state', 'error', 'error_description', 'scope']) q.delete(k)
  page.history.replaceState(null, '', page.location.pathname + (q.size ? `?${q}` : '') + page.location.hash)
  return { code, state, error }
}

const same = (a: string, b: string) => { if (a.length !== b.length) return false; let d = 0; for (let i = 0; i < a.length; i++) d |= a.charCodeAt(i) ^ b.charCodeAt(i); return d === 0 }
export type SignedIn = { ok: true; athleteName: string; /** The page the rider came from, such as #/settings, or an empty text. */ from: string } | { ok: false; why: SignInProblem; /** The reason the store gave, for 'notSaved'. */ store?: Why; from: string }

/** Exchanges the code and saves the connection. The random texts are removed first, so an answer works only once. */
export async function finishSignIn(answer: Answer, store: Pick<Store, 'connect'>, o: { clientId?: string; base?: string; fetch?: Fetch; page?: Pick<Page, 'session'>; retryAfter?: number } = {}): Promise<SignedIn> {
  let pending: Pending | null = null, from = ''
  const no = (why: SignInProblem, store?: Why): SignedIn => ({ ok: false, why, from, ...(store ? { store } : {}) })
  const clientId = o.clientId ?? CLIENT_ID, fetch = o.fetch ?? ((a, h) => globalThis.fetch(a, h)), base = o.base ?? BASE
  if (!canConnect(clientId)) return no('notReady')
  try { const s = (o.page ?? here()).session; pending = JSON.parse(s.getItem(KEY) ?? 'null') as Pending | null; s.removeItem(KEY) } catch { return no('notKept') }
  if (!pending || typeof pending.state !== 'string' || typeof pending.verifier !== 'string') return no('otherTab')
  if (/^#\/[\w./%-]*$/.test(pending.back)) from = pending.back
  if (!same(pending.state, answer.state)) return no('mismatch')
  if (answer.error) return no(answer.error === 'access_denied' ? 'declined' : 'server')

  const body = new URLSearchParams({ client_id: clientId, code: answer.code, code_verifier: pending.verifier })
  let got: { access_token?: unknown; scope?: unknown; athlete?: { id?: unknown; name?: unknown } } | null = null
  for (let i = 0; got === null; i++) {
    try { got = await ask(fetch, `${base}/api/oauth/token`, { method: 'POST', body }, TIMES.longest.token, r => r.json()) } catch (e) {
      const why = (e as RequestFailed).why
      // The code is good for two minutes, so a dropped connection gets two more tries.
      if (why === 'unreachable' && i < 2) { await pause(o.retryAfter ?? 2_000); continue }
      return no(why === 'unreachable' || why === 'slow' ? 'unreachable' : why === 'server' || why === 'busy' || why === 'unreadable' ? 'server' : 'late')
    }
    if (got === null) return no('server')
  }
  const token = got.access_token, id = got.athlete?.id, scopes = typeof got.scope === 'string' ? got.scope.split(/[ ,]+/).filter(Boolean) : []
  if (typeof token !== 'string' || !token || typeof id !== 'string' && typeof id !== 'number') return no('server')
  // Access that will not be used is given back.
  if (!scopes.some(s => s === 'ACTIVITY:READ' || s === 'ACTIVITY:WRITE')) { await giveBack(fetch, token, base); return no('noActivities') }
  const name = got.athlete?.name, athleteName = typeof name === 'string' ? name : ''
  const saved = await store.connect({ token, athleteId: String(id), athleteName, scopes, connectedAt: new Date().toISOString() })
  if (!saved.ok) { await giveBack(fetch, token, base); return no(saved.why === 'otherAthlete' ? 'otherAthlete' : 'notSaved', saved.why) }
  return { ok: true, athleteName, from }
}
