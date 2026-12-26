// The plan on the rider's intervals.icu calendar: what is sent, the choice to turn it on, and keeping it up to date while Develo is open.
import { icuText } from '../calc/icu-workout.ts'
import { dayOf, isoOf } from '../calc/plan.ts'
import { idOf, printOf, syncCalendar, type CalendarProblem, type Entry, type FoundRace, type Written } from '../connect/calendar.ts'
import { day } from '../words.ts'
import { countStep } from './count.ts'
import { h } from './dom.ts'
import { planTime } from './draw-plan.ts'
import { watts } from './format.ts'
import { calendarAccess, connectCalendar, connected } from './own.ts'
import { workoutOn, type Coming, type Kept } from './plan-choices.ts'
import { list } from './plan-words.ts'
import { RACES } from './race-words.ts'
import { go } from './shared.ts'
import { state } from './state.ts'

const KEY = 'develo.calendarSync', AGAIN = 12 * 36e5, WAIT = 4000
interface Sync { on: boolean; written: Written; /** What was wanted at the last success. */ last: string; at: number; theirs: string[]; problem: CalendarProblem | null; /** Races found on the calendar, and those the rider does not want here. */ races: FoundRace[]; skipped: string[] }
const EMPTY: Sync = { on: false, written: {}, last: '', at: 0, theirs: [], problem: null, races: [], skipped: [] }
function read(): Sync { try { const v = JSON.parse(localStorage.getItem(KEY) ?? 'null'); return v && typeof v === 'object' ? { ...EMPTY, ...v, written: v.written && typeof v.written === 'object' ? v.written : {}, theirs: Array.isArray(v.theirs) ? v.theirs : [], races: Array.isArray(v.races) ? v.races.filter((r: any) => typeof r?.date === 'string' && 'ABC'.includes(r.priority)) : [], skipped: Array.isArray(v.skipped) ? v.skipped : [] } : EMPTY } catch { return EMPTY } }
const save = (s: Sync) => { try { localStorage.setItem(KEY, JSON.stringify(s)) } catch { /* then it is sent again next time */ } }
export const calendarOn = () => read().on

/** The next seven days and every race ahead, as they go to the calendar. */
export function entriesOf(c: Coming, k: Kept): Entry[] {
  const rides = c.plan.filter(d => (d.kind === 'hard' || d.kind === 'easy') && d.hours > 0).map((d): Entry => {
    const w = workoutOn(d, c), guide = w.feel && Number.isFinite(w.guide) && !c.noPower ? `Ride the hard parts by feel. About ${watts(w.guide)} is a guide.\n\n` : ''
    return { date: isoOf(d.date), category: 'WORKOUT', name: `${w.title}${Number.isFinite(w.watts) ? ` at ${watts(w.watts)}` : ''}`, text: guide + (c.noPower ? '' : icuText(w.steps)), secs: Math.round(w.hours * 3600) }
  })
  const races = Object.entries(k.marks).filter(([date, m]) => m.what === 'race' && dayOf(date) >= c.start).map(([date, m]): Entry => ({ date, category: `RACE_${m.priority ?? 'C'}`, name: m.name || 'Race', text: '', secs: Math.round((m.hours ?? 1) * 3600) }))
  return [...rides, ...races].sort((a, b) => a.date.localeCompare(b.date))
}
const wanted = (x: Entry[]) => x.map(e => `${idOf(e)}:${printOf(e)}`).join()

const WHY: Record<CalendarProblem, string> = {
  notConnected: 'The connection to Intervals.icu has ended. Connect again under Your rides.', noPermission: 'Intervals.icu did not allow Develo to change your calendar. Allow it to try again.',
  unreachable: 'Intervals.icu could not be reached. Develo tries again the next time you open it.', busy: 'Intervals.icu is busy. Develo tries again later.', server: 'Intervals.icu had a problem. Develo tries again later.'
}
const heard = new Set<() => void>(), tell = () => { for (const f of heard) f() }
let timer: ReturnType<typeof setTimeout> | undefined, running = false
async function send(want: Entry[], from: string): Promise<void> {
  const s = read(); if (!s.on || running) return
  running = true; tell()
  const work = async () => {
    const access = await calendarAccess(), done = !access ? { ok: false as const, why: 'notConnected' as const } : !access.may ? { ok: false as const, why: 'noPermission' as const } : await syncCalendar({ token: access.token, from, to: isoOf(dayOf(from) + 365), want, written: read().written })
    const now = read(); if (!now.on) return
    if (done.ok) save({ ...now, written: done.written, last: wanted(want), at: Date.now(), theirs: done.theirs, problem: null, races: done.races })
    else save({ ...now, problem: done.why, at: done.why === 'noPermission' ? 0 : Date.now(), on: done.why !== 'noPermission' })
  }
  // Two open tabs take turns, so that they do not both write.
  try { await (navigator.locks ? navigator.locks.request(KEY, work) : work()) } finally { running = false; tell() }
}
/** Called with every plan that is shown. It sends only when something is different, or after half a day, to see what the rider changed there. */
export function keepCalendar(c: Coming, k: Kept): void {
  const s = read(); if (!s.on || !state.source.own || !connected()) return
  const want = entriesOf(c, k), same = wanted(want) === s.last; if (same && Date.now() - s.at < AGAIN) return
  if (s.problem && Date.now() - s.at < 10 * 6e4) return
  clearTimeout(timer); timer = setTimeout(() => void send(want, isoOf(c.start)), WAIT)
}
async function stop(remove: boolean, c: Coming) {
  clearTimeout(timer); const s = read(), access = remove ? await calendarAccess() : null
  if (access?.may) await syncCalendar({ token: access.token, from: isoOf(c.start), to: isoOf(c.start + 365), want: [], written: s.written })
  save(EMPTY); tell()
}

const nameOf = (r: FoundRace) => `${r.date} ${r.name}`
/** Races from the rider's own calendar that the plan does not know yet. */
export function racesToAdd(k: Kept, from: number): FoundRace[] {
  const s = read(); return s.on && state.source.own ? s.races.filter(r => dayOf(r.date) >= from && dayOf(r.date) <= from + 365 && !k.marks[r.date] && !s.skipped.includes(nameOf(r))) : []
}
export const skipRace = (r: FoundRace) => { const s = read(); save({ ...s, skipped: [...s.skipped, nameOf(r)].slice(-60) }) }

const clock = (at: number) => new Date(at).toLocaleString('en-US', { ...(new Date(at).toDateString() === new Date().toDateString() ? {} : { month: 'short', day: 'numeric' }), hour: 'numeric', minute: '2-digit' })
/** One line below the week, once syncing is on or had a problem. */
export function calendarLine(): HTMLElement {
  const box = h('p', { class: 'plan-sync', role: 'status' })
  const draw = () => {
    if (!box.isConnected && box.childNodes.length) { heard.delete(draw); return }
    const s = read(); box.hidden = !state.source.own || !s.on && !s.problem
    box.textContent = running ? 'Sending your plan to Intervals.icu.' : s.problem ? WHY[s.problem] : !s.at ? 'Your plan goes to your Intervals.icu calendar in a moment.'
      : `Your plan is on your Intervals.icu calendar. Last checked ${clock(s.at)}.${s.theirs.length ? ` You changed ${list(s.theirs.map(d => day(d)))} there, so Develo leaves ${s.theirs.length === 1 ? 'that day' : 'those days'} alone.` : ''}`
  }
  heard.add(draw); draw(); return box
}
/** The button next to the calendar download, and what it opens. */
export function calendarButton(host: HTMLElement, c: Coming, k: Kept): HTMLElement {
  const label = () => read().on ? 'Intervals.icu calendar' : 'Send to Intervals.icu'
  const button = h('button', { type: 'button', class: 'more', id: 'calendar-sync', click: open }, label())
  function open() {
    const s = read(), want = entriesOf(c, k), own = state.source.own, ready = own && connected(), close = () => modal.close(), quiet = (id: string, text: string, click: () => void) => h('button', { type: 'button', class: 'more', id, click }, text)
    const modal = h('dialog', { class: 'calendar-dialog', 'aria-labelledby': 'sync-heading', close: () => { modal.remove(); button.textContent = label() } }, h('h2', { id: 'sync-heading' }, 'Your plan on Intervals.icu'),
      h('p', {}, s.on ? 'Develo keeps your planned rides on your Intervals.icu calendar up to date.' : 'Develo can put your planned rides and races on your Intervals.icu calendar and keep them up to date.'),
      !s.on && h('div', { class: 'sync-list' }, h('h3', {}, 'What is sent now'), ...want.slice(0, 9).map(e => h('div', {}, h('b', {}, day(e.date)), h('span', {}, `${e.name} · ${planTime(e.secs / 3600)}${e.category === 'WORKOUT' ? '' : ` · ${RACES[e.category.slice(-1) as 'A' | 'B' | 'C'].name}`}`))), want.length > 9 && h('p', { class: 'note' }, `And ${want.length - 9} more.`)),
      h('ul', { class: 'sync-rules' }, h('li', {}, 'Develo changes only the entries it made. Everything else on your calendar stays as it is.'), h('li', {}, 'If you move, edit, or delete one of them on Intervals.icu, Develo leaves it the way you want it.'), h('li', {}, 'Bike races that you added on Intervals.icu are offered under Upcoming events.'), h('li', {}, 'Changes are sent while Develo is open in this browser.'), h('li', {}, 'Intervals.icu can pass planned workouts on to a bike computer or a training app, if you have set that up there.')),
      !own ? h('p', {}, h('b', {}, 'This rider is made up. '), 'To use this, ', h('a', { href: go('your-rides'), click: close }, 'connect your own Intervals.icu account'), '.') : !ready && h('p', {}, 'Connect your Intervals.icu account first, under ', h('a', { href: go('your-rides'), click: close }, 'Your rides'), '.'),
      ready && !s.on && h('p', { class: 'note' }, 'If Develo does not have permission for your calendar yet, Intervals.icu asks you for it first.'),
      h('div', { class: 'plan-row' }, ...(s.on ? [h('button', { type: 'button', class: 'button', id: 'sync-now', click: () => { const v = read(); save({ ...v, written: Object.fromEntries(Object.entries(v.written).filter(([, x]) => x !== 'gone')), last: '', problem: null }); close(); void send(want, isoOf(c.start)) } }, 'Send now'), quiet('sync-stop', 'Stop and leave the entries', () => { void stop(false, c); close() }), quiet('sync-remove', 'Stop and remove upcoming entries', () => { void stop(true, c); close() })]
        : ready ? [h('button', { type: 'button', class: 'button', id: 'sync-on', click: async () => {
          save({ ...EMPTY, on: true }); const access = await calendarAccess(); if (access?.may) { countStep('calendar on'); close(); void send(want, isoOf(c.start)) } else { const why = await connectCalendar(); if (why) { save(EMPTY); modal.querySelector('.plan-row')?.before(h('p', { role: 'alert' }, why)) } }
        } }, 'Send my plan')] : []), quiet('sync-close', s.on ? 'Close' : 'Not now', close)))
    host.append(modal); modal.showModal()
  }
  return button
}
