// Counts visits to pages and a few steps, so that it is known how many people use Develo. No script from another website runs here, because this page holds
// health data and the key to an account. Only the names below are ever sent, with the website a visitor came from and the size of the screen.
import { COUNTER, SITE } from '../connect/services.ts'

const PAGES = ['welcome', 'now', 'rides', 'ride', 'map', 'route', 'workouts', 'climbs', 'climb', 'any-climb', 'poster', 'plan', 'better', 'replay', 'your-rides', 'settings', 'video'] as const
export type Step = 'connected' | 'files opened' | 'made-up rider' | 'shared' | 'video played' | 'calendar on' | 'real terrain on' | 'email' | 'climb picture' | 'fitness picture' | 'poster' | 'own course' | 'course link' | 'own numbers'
const OFF = 'develo.noCount'
export const countOff = () => { try { return localStorage.getItem(OFF) === '1' } catch { return false } }
export const setCountOff = (off: boolean) => { try { if (off) localStorage.setItem(OFF, '1'); else localStorage.removeItem(OFF); return true } catch { return false } }
interface Visit { host: string; private: boolean; off: boolean }
const here = (): Visit => ({ host: location.host, private: (navigator as { globalPrivacyControl?: boolean }).globalPrivacyControl === true || navigator.doNotTrack === '1', off: countOff() })
/** What is sent for a page or a step. Null when nothing may be sent. A page that is not on the list has no name, so ids from an address never get out. */
export function addressFor(what: { page: string; own: boolean } | { step: Step }, o: { code?: string; visit?: Visit; from?: string; search?: string; screen?: string } = {}): string | null {
  const code = o.code ?? COUNTER; if (!/^[a-z0-9-]+$/.test(code)) return null
  const v = o.visit ?? here(); if (v.off || v.private || v.host !== new URL(SITE).host) return null
  const q = new URLSearchParams(); if ('step' in what) { q.set('p', what.step); q.set('e', 'true') } else { const page = PAGES.find(p => p === what.page); if (!page) return null; q.set('p', `/${page}${what.own ? '/own rides' : ''}`) }
  // Only the website, never the page on it. The names of a campaign come from links made for posts, such as ?ref=forum.
  try { const from = new URL(o.from ?? ''); if (from.host !== v.host) q.set('r', from.origin) } catch { /* opened directly */ }
  const ref = new URLSearchParams(o.search ?? '').get('ref'); if (ref && /^[\w-]{1,30}$/.test(ref)) q.set('q', `ref=${ref}`)
  if (o.screen) q.set('s', o.screen); return `https://${code}.goatcounter.com/count?${q}`
}
let first = true, last = ''
function send(what: Parameters<typeof addressFor>[0]) {
  if (!COUNTER || typeof document === 'undefined') return   // the tests run without a page
  const to = addressFor(what, first ? { from: document.referrer, search: location.search, screen: `${screen.width},${screen.height},1` } : {}); if (!to) return
  first = false; void fetch(to, { mode: 'no-cors', credentials: 'omit', referrerPolicy: 'no-referrer', keepalive: true, cache: 'no-store' }).catch(() => undefined)
}
export function countPage(page: string, own: boolean) { const now = `${page} ${own}`; if (now === last) return; last = now; send({ page, own }) }
export const countStep = (step: Step) => send({ step })
