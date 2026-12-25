// The rider's own rides in this browser: the store they are in, the files being read, and the intervals.icu account. The pages
// ask here and nowhere else. ../store/rides.ts, ../files/read.ts and ../connect/connect.ts explain the parts.
import { sortCopies } from '../calc/clean.ts'
import type { RideSummary } from '../calc/evaluate.ts'
import { fromGarmin, type Origin } from '../connect/activity.ts'
import { countStep } from './count.ts'
import { mayWrite } from '../connect/calendar.ts'
import { finishSignIn, openAccount, originsOf, SIGN_IN_WHY, startSignIn, type Account, type Answer, type SignedIn, type SignInProblem, type Status } from '../connect/connect.ts'
import { localDate } from '../demo.ts'
import { CALCULATIONS, eraseRides, openStore, WHY, type Account as AccountDetails, type Store, type StoredRide, type Why } from '../store/rides.ts'
import { day } from '../words.ts'
import { suggestionFrom, toWorkOutAgain, type FromFile, type Suggestion } from './file-rides.ts'
import type { FromFiles, ToFiles } from './files-worker.ts'
import { runJob, START, type Job, type Reading } from './read-rides.ts'
import { setCopies } from './same-ride.ts'
import { riderSettings, setRider, shareWithCopies, SINCE } from './settings.ts'
import { plural } from './shared.ts'
import { makeSource, sources, type Source } from './state.ts'

/** What changed. 'rides' comes at most every few seconds while rides arrive. */
export type News = 'rides' | 'files' | 'account' | 'store'
export const own = {
  /** Why rides cannot be read or kept here, or null. */
  trouble: null as Why | null,
  /** Everything kept, and the part of it that the pages show: each ride once, and none from the future. */
  kept: [] as StoredRide[], shown: [] as RideSummary[], future: 0,
  /** The files being read, or the result of the last ones in this visit. */
  reading: null as Reading | null,
  /** Rides from files are being worked out with another threshold. */
  again: false,
  status: null as Status | null, athlete: '',
  /** How the sign-in ended that brought the rider to this page. */
  signedIn: null as SignedIn | null, signingIn: false,
}
const heard = new Set<(n: News) => void>()
export const watchOwn = (f: (n: News) => void) => { heard.add(f); return () => { heard.delete(f) } }
const tell = (n: News) => { for (const f of [...heard]) f(n) }

let store: Store | null = null, account: Account | null = null, details: AccountDetails | null = null
export const fromFiles = () => own.kept.filter(r => r.from.kind === 'file')
export const fromAccount = () => own.kept.length - fromFiles().length
/** File rides on the pages that an older version of the calculations made. */
export function outdatedFiles() { const old = new Set(fromFiles().filter(r => r.version < CALCULATIONS).map(r => r.ride.id)); return old.size && own.shown.filter(r => old.has(r.id)).length }

// ---- reading what is kept ----
/** Milliseconds between two readings while rides arrive. With many rides a reading takes longer, and the pause grows with it. */
const GAP = 4000, SHARE = 20
let dirty = false, busy = false, timer: ReturnType<typeof setTimeout> | undefined, took = 0, last = -Infinity

async function read(): Promise<void> {
  if (!store) return
  const from = store, rides = await from.allRides(), more = await from.get('account'); if (from !== store) return
  if (!rides.ok) { own.trouble = rides.why; return }
  // While a ride is being worked out again it can be here twice for a moment.
  const once = new Map(rides.value.map(r => [`${r.from.kind} ${r.ride.id}`, r])), today = localDate(), { kept: all, same } = sortCopies([...once.values()].map(r => r.ride))
  own.trouble = null; own.kept = [...once.values()]; own.shown = all.filter(r => r.date <= today); own.future = all.length - own.shown.length; details = more.ok ? more.value : null
  setCopies(same); if (same.length) shareWithCopies()
}
async function readSoon() {
  if (busy) return
  busy = true; clearTimeout(timer); timer = undefined; dirty = false
  const start = performance.now(); await read(); took = performance.now() - start; last = performance.now(); busy = false
  tell('rides'); settle(); if (dirty) ridesChanged()
}
function ridesChanged(now = false) {
  dirty = true; if (busy || timer && !now) return
  clearTimeout(timer); timer = setTimeout(() => { timer = undefined; void readSoon() }, now ? 0 : Math.max(0, last + Math.max(GAP, SHARE * took) - performance.now()))
}

// ---- opening ----
async function open(): Promise<boolean> {
  const opened = await openStore()
  if (!opened.ok) { own.trouble = opened.why; return false }
  store = opened.value; own.trouble = null
  store.onChange(what => {
    if (what === 'rides' || what === 'account') ridesChanged()
    else if (what === 'connection') void name()
    else if (what === 'erased') void reopen()
  })
  const s = store; account = await openAccount(s); if (s !== store) return false
  own.status = account.status(); await name()
  account.watch(status => {
    // Not every browser lets one part of the page tell another that rides were saved.
    const going = (x: Status | null) => x?.at === 'downloading' || x?.at === 'listing', ended = going(own.status) && !going(status)
    const more = status.counts.here !== own.status?.counts.here || ended || status.at === 'done' && own.status?.at !== 'done'
    own.status = status; tell('account'); if (more) ridesChanged(ended || status.at === 'done' || !own.shown.length)
  })
  return true
}
async function name() { const c = await store?.connection(); own.athlete = c?.ok ? c.value?.athleteName ?? '' : ''; tell('account') }
function shut() { account?.close(); store?.close(); account = null; store = null; own.kept = []; own.shown = []; own.future = 0; own.status = null; own.athlete = ''; details = null }
let opening: Promise<void> | null = null
/** After an erase in this tab or another one. */
const reopen = () => opening ??= (async () => { stopFiles(); shut(); if (await open()) await read(); opening = null; tell('store'); tell('rides') })()

/** Opens the store and reads the rides. `counted` hears how many there are before they are read. Never rejects. */
export async function openOwn(answer: Answer | null, counted: (rides: number) => void): Promise<void> {
  if (!await open()) { if (answer) own.signedIn = { ok: false, why: 'notSaved', store: own.trouble ?? undefined, from: '' }; return }
  const there = await store!.savedFrom(); if (there.ok && there.value.length) counted(there.value.length)
  await read()
  if (answer) void finish(answer); else { account?.resume(); resumed = Date.now() }
  settle(); void checkKept()
  addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') back() })
}
let resumed = 0
/** A page can stay open for days, so coming back to it counts as a visit. */
function back() {
  if (madeOn && madeOn !== localDate()) ridesChanged(true)
  if (Date.now() - resumed > 15 * 6e4) { resumed = Date.now(); account?.resume() }
}

// ---- the source for the pages ----
/** Used until there is anything to estimate a threshold from. */
const BEGIN = 200
let suggested: Suggestion | null = null, suggestedFor: unknown = null, madeOn = ''
export function suggestion(): Suggestion | null { if (suggestedFor !== own.shown) { suggestedFor = own.shown; suggested = suggestionFrom(own.shown) } return suggested }
/** The rides as the pages need them. Null when there are none. */
export function ownSource(): Source | null {
  const rides = own.shown; if (!rides.length) return null
  const today = madeOn = localDate(), has = fromAccount() > 0, about = has ? details : null, guess = about ? null : suggestion(), files = new Set(fromFiles().map(r => r.ride.date))
  return makeSource({ id: 'own', label: 'Your rides', about: `There are ${rides.length.toLocaleString('en-US')} rides, ${spanOf(rides)[0] === spanOf(rides)[1] ? `on ${day(spanOf(rides)[0], true)}` : `from ${day(spanOf(rides)[0], true)} to ${day(spanOf(rides)[1], true)}`}.`.replace('are 1 rides', 'is 1 ride'),
    estimate: about?.ftp ?? guess?.watts ?? BEGIN, guess: !about && !guess, today, own: true, meterFound: about?.meterChanged,
    archive: { rides, rollingFtp: about?.rollingFtp, meterScope: about?.meterScope, missingDates: about?.missingDates?.filter(d => !files.has(d)) } }, () => rides)
}
export const spanOf = (rides: readonly RideSummary[]): [string, string] => rides.reduce<[string, string]>(([a, b], r) => [r.date < a ? r.date : a, r.date > b ? r.date : b], [rides[0]?.date ?? '', rides[0]?.date ?? ''])

// ---- files ----
let stop: (() => void) | null = null, waiting: File[] = []
/** Runs one job in a worker, or in the page when no worker starts. */
async function run(job: Job, heard: (r: Reading) => void) {
  const control = new AbortController(); stop = () => control.abort()
  const inWorker = await new Promise<boolean>(done => {
    let w: Worker, ready = false; try { w = new Worker(new URL('./files-worker.ts', import.meta.url), { type: 'module' }) } catch { return done(false) }
    const send = (m: ToFiles) => w.postMessage(m), end = (ok: boolean) => { clearTimeout(timer); w.terminate(); done(ok) }, timer = setTimeout(() => end(false), 10_000)
    control.signal.addEventListener('abort', () => { if (ready) send({ stop: true }); else end(true) }, { once: true })
    w.onmessage = ({ data }: MessageEvent<FromFiles>) => { if ('ready' in data) { ready = true; clearTimeout(timer); send({ job }) } else if ('reading' in data) heard(data.reading); else end(true) }
    w.onerror = e => { e.preventDefault(); if (ready && 'files' in job) heard({ ...own.reading ?? START, running: false, failed: 'broken' }); end(ready) }
  })
  if (!inWorker) await runJob(job, control.signal, heard)
  stop = null
}
/** Files chosen while others are being read have to wait for their turn. */
export async function addFiles(files: readonly File[]): Promise<void> {
  if (files.length) countStep('files opened')
  if (!files.length) return
  waiting.push(...files); if (own.reading?.running) return
  while (waiting.length) {
    const now = waiting; waiting = []
    own.reading = { ...START, of: now.length }; tell('files')
    while (own.again) await new Promise(done => setTimeout(done, 100))
    const mine = riderSettings('own').threshold
    await run({ files: now, ftp: mine?.watts ?? (fromAccount() ? details?.ftp : suggestion()?.watts) ?? NaN }, r => { own.reading = r; tell('files'); if (r.added) ridesChanged() })
    if (own.reading?.running) own.reading = { ...own.reading, running: false, stopped: true }
    ridesChanged(true); tell('files')
  }
}
export function stopFiles() { waiting = []; stop?.() }

/** Works file rides out again when the threshold for them has changed. Waits until nothing else is going on. */
export function settle(): void {
  if (!store || own.trouble || own.again || own.reading?.running || busy || dirty || ['starting', 'listing', 'downloading', 'elsewhere', 'waiting'].includes(own.status?.at ?? '')) return
  const again = toWorkOutAgain(own.kept, riderSettings('own').threshold, (fromAccount() ? details?.ftp : suggestion()?.watts) ?? NaN); if (!again.size) return
  const key = [...again].join(); if (key === tried) return
  tried = key; own.again = true; tell('files')
  void run({ again: [...again] }, () => undefined).then(() => { own.again = false; tell('files'); ridesChanged(true) })
}
/** The last work that was tried, so that a failure is not repeated without end. */
let tried = ''

/** The threshold for rides that have none of their own. With an account, older rides keep the estimates that came with them. */
export function saveThreshold(watts: number): boolean {
  const recent = new Date(Date.parse(localDate()) - 42 * 864e5).toISOString().slice(0, 10)
  const ok = setRider('own', { threshold: { watts, from: riderSettings('own').threshold?.from ?? (fromAccount() ? recent : SINCE) } })
  if (ok) { tell('rides'); settle() }
  return ok
}
export async function removeFileRides(): Promise<Why | null> {
  stopFiles(); while (own.reading?.running || own.again) await new Promise(done => setTimeout(done, 50))
  const all = await store?.savedFrom(), gone = all?.ok ? await store!.removeRides(all.value.filter(f => f.kind === 'file')) : all; own.reading = null
  await readSoon(); tell('files'); return gone && !gone.ok ? gone.why : null
}

// ---- the account ----
// Someone who sends the plan to the calendar is asked for both permissions again, so that connecting anew does not end it.
const sendsPlan = () => { try { return JSON.parse(localStorage.getItem('develo.calendarSync') ?? 'null')?.on === true } catch { return false } }
export async function connect(): Promise<SignInProblem | null> { const r = await startSignIn({ from: '#/your-rides', calendar: sendsPlan() }); if (!r.ok) return r.why; location.assign(r.address); return null }
/** Asks for permission to change the calendar too, and comes back to the plan. A text says what went wrong. */
export async function connectCalendar(): Promise<string | null> { const r = await startSignIn({ from: '#/plan', calendar: true }); if (!r.ok) return SIGN_IN_WHY[r.why]; location.assign(r.address); return null }
/** The key of the connection, and whether it may change the calendar. */
export async function calendarAccess(): Promise<{ token: string; may: boolean } | null> { const c = await store?.connection(); return c?.ok && c.value ? { token: c.value.token, may: mayWrite(c.value.scopes) } : null }
async function finish(answer: Answer) {
  own.signingIn = true; tell('account')
  const r = own.signedIn = await finishSignIn(answer, store!); own.signingIn = false
  if (r.ok) {
    countStep('connected'); await name()
    // A number for every ride made sense while there were only files. The account has an estimate for each ride, so from here on
    // the rider's own number counts for the last six weeks, as it does when it is entered in Settings.
    const t = riderSettings('own').threshold; if (t?.from === SINCE) { setRider('own', { threshold: null }); saveThreshold(t.watts) }
    account?.start()
  }
  tell('account')
  // The permission for the calendar is asked for on the plan, so the rider returns there, whatever the answer was.
  if (r.from === '#/plan' && location.hash !== r.from) location.hash = r.from
}
export const start = (o?: { all?: boolean; again?: boolean }) => account?.start(o)
export const stopAccount = async () => { await account?.stop() }
/** False when intervals.icu could not be told. */
export async function disconnect(): Promise<boolean> { const r = await account?.disconnect(); own.signedIn = null; own.athlete = ''; tell('account'); return r?.ended ?? false }
export const connected = () => own.status !== null && own.status.at !== 'off' && !(own.status.at === 'failed' && own.status.why === 'withdrawn')

/** Ends the access and removes every ride. `told` is false when intervals.icu could not be told about it. */
export async function eraseOwn(): Promise<{ why: Why | null; told: boolean }> {
  stopFiles(); const had = connected(), told = !had || await disconnect()
  own.reading = null; own.signedIn = null; tried = ''; shut()
  const gone = await eraseRides(); await reopen()
  return { why: gone.ok ? null : gone.why, told }
}

// ---- words the pages share ----
export const troubleText = () => own.trouble && WHY[own.trouble]
const listed = (x: string[]) => x.length < 3 ? x.join(' and ') : `${x.slice(0, -1).join(', ')}, and ${x.at(-1)}`
type Source_ = Origin & { garmin: boolean; file?: true }
let origins = new Map<string, Source_>(), originsFor: unknown = null
function originFor(id: string) {
  if (originsFor !== own.kept) {
    originsFor = own.kept; origins = new Map(originsOf(own.kept))
    for (const { from, ride } of own.kept) if (from.kind === 'file') { const device = (from as FromFile).device; origins.set(ride.id, { device, garmin: fromGarmin({ device }), file: true }) }
  }
  return origins.get(id)
}
const MODELS = /^(edge|forerunner|f[eē]nix|epix|venu|v[ií]vo|instinct|enduro|marq|tactix|quatix|descent|approach)/i
/** The device as Garmin asks for it: "Garmin" and the model, or "Garmin" alone when the model is not known. */
const deviceOf = (o: Source_) => o.garmin && !o.device ? 'Garmin' : o.device && MODELS.test(o.device) ? `Garmin ${o.device}` : o.device?.replace(/^garmin\b/i, 'Garmin')
const isGarmin = (o: Source_) => /^Garmin/.test(deviceOf(o) ?? '')
/** Where a ride came from, for below its title. */
export function sourceLine(id: string): string {
  const o = originFor(id); if (!o) return ''
  const device = deviceOf(o), way = o.file ? 'from a file' : o.garmin && !isGarmin(o) ? 'from Garmin Connect through intervals.icu' : 'from intervals.icu'
  return device ? `Recorded with ${device}, ${way}` : `${way[0]!.toUpperCase()}${way.slice(1)}`
}
/** The Garmin devices behind these pages. Garmin asks for this line wherever its data is shown or used. */
export function garminLine(): string {
  const names = [...new Set(own.shown.flatMap(r => { const o = originFor(r.id); return o && isGarmin(o) ? [deviceOf(o)!] : [] }))]; if (!names.length) return ''
  const some = names.filter(n => n !== 'Garmin').sort(); return `Includes data from ${some.length ? some.length > 3 ? `${some.slice(0, 3).join(', ')}, and other Garmin devices` : listed(some) : 'Garmin devices'}`
}
/** One line while rides are still on their way, for the pages that compare them. */
export function arriving(): string {
  if (own.reading?.running) return `Files are being read. ${plural(own.reading.added, 'ride')} added so far.`
  if (own.again) return 'Workouts and hard days in your rides from files are being worked out.'
  const s = own.status; if (!s || !connected() || !s.counts.toFetch) return ''
  const after = s.counts.completeAfter, going = !['stopped', 'failed'].includes(s.at)
  if (!s.counts.older) return s.counts.old && going ? 'Your rides are being updated for a new version of Develo. They stay usable in the meantime.' : ''
  return `${going ? 'Older rides are still arriving' : 'Some older rides are not here yet'}, so comparisons over long periods can change.${after ? ` All rides after ${day(after, true)} are here.` : ''}`
}

/** One line on a page, with a link to what helps. `to` is a page. */
export interface Line { text: string; link: string; to: string; /** Nothing is on its way, so the page can offer the connection. */ offer?: true }
/** Updates have to fail on this many days in a row before the pages say so. */
const FAILING_DAYS = 3
/** Why new rides do not come in from intervals.icu, for the pages that depend on them. Null when they do. */
export function connectionLine(s = own.status): Line | null {
  if (s?.at === 'failed' && s.why === 'withdrawn') return { text: 'Intervals.icu no longer accepts the connection, so new rides are not coming in.', link: 'Connect again', to: 'your-rides' }
  const f = s?.failing; if (!s || !f || s.at === 'off' || s.at === 'stopped' || Date.parse(f.last) - Date.parse(f.since) < (FAILING_DAYS - 1) * 864e5) return null
  return { text: `Updates from intervals.icu have failed since ${day(f.since)}, so your newest rides may be missing.`, link: 'See why', to: 'your-rides' }
}
/** Rides from files that only the rider can bring up to date. */
export function filesLine(n = outdatedFiles()): Line | null {
  if (!n || own.reading?.running) return null
  return { text: `${plural(n, 'ride')} from files ${n === 1 ? 'was' : 'were'} worked out by an older version of Develo. The files are not kept here, so open them again to bring ${n === 1 ? 'this ride' : 'these rides'} up to date.`, link: 'Open files', to: 'your-rides' }
}
/** For every page of a made-up rider. `first` means that the first own rides have just come in. */
export function demoLine(first = false, has = sources[0]!.own, s = own.status): Line {
  const MADE_UP = 'This is a made-up rider.', line = (text: string, link: string): Line => ({ text, link, to: 'your-rides' })
  if (has) return { text: first ? 'Your first rides are here.' : MADE_UP, link: 'Show your rides', to: 'now' }
  if (own.reading?.running) return line('Your rides are being read. Until they are here, you see a made-up rider.', 'See the progress')
  if (own.signingIn) return line('Your rides are on their way. Until they are here, you see a made-up rider.', 'See the progress')
  if (s?.at === 'failed' && s.why === 'withdrawn') return line(`Intervals.icu no longer accepts the connection. ${MADE_UP}`, 'Connect again')
  // An account that was read to the end without a usable ride is not waited for.
  if (s && s.at !== 'off' && s.at !== 'done' && s.at !== 'stopped' && !(s.checked && !s.counts.toFetch)) return s.at === 'waiting' || s.at === 'failed' ? line(`Your rides could not be downloaded yet. ${MADE_UP}`, 'See why') : line('Your rides are on their way. Until they are here, you see a made-up rider.', 'See the progress')
  return { ...line(MADE_UP, 'Use your own rides'), offer: true }
}

/** Days without a ride after which the pages say so. */
const QUIET_DAYS = 28
/** What these rides lack, with what helps, in one sentence for the pages that need it. Empty when nothing is missing. */
export function missing(rides: readonly RideSummary[] = own.shown, today = localDate(), hasThreshold = !!riderSettings('own').threshold || fromAccount() > 0 && !!details?.ftp): string {
  if (!rides.length) return ''
  const power = rides.filter(r => r.facts), newest = spanOf(rides)[1], number = hasThreshold ? '' : ` The plan uses ${suggestionFrom(rides)?.watts ?? BEGIN} W for now, which you can change in Settings.`
  if (!power.length) return `None of these rides has power. A power meter or a smart trainer is needed for watts in workouts and for fitness.${hasThreshold ? '' : ' Until then, the plan is based on effort.'}`
  if (Date.parse(today) - Date.parse(newest) > QUIET_DAYS * 864e5) return `The newest ride here is from ${day(newest, true)}. Add newer rides to bring these pages up to date.`
  if (power.every(r => r.reason === 'noHr')) return 'None of these rides has heart rate. Wear a heart rate strap or a watch to see fitness over time.'
  return hasThreshold || suggestionFrom(rides) ? '' : `None of these rides has 20 minutes of power, so there is no estimate of your FTP.${number}`
}

// ---- whether the browser keeps it ----
/** Null until the browser has been asked. */
export let safe: boolean | null = null
async function checkKept() { try { if (await navigator.storage?.persisted?.()) { safe = true; tell('store') } } catch { /* not known */ } }
export function keptSafely(answer: boolean) { safe = answer; tell('store') }
/** The rides intervals.icu could not give, newest first. */
export async function unread() { const s = await store?.get('sync'); return s?.ok && s.value ? [...s.value.unreadable].sort((a, b) => b.date.localeCompare(a.date)) : [] }
