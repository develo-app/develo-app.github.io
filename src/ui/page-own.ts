// Your rides: opening ride files, connecting intervals.icu, and what is kept in this browser. The page is made once and its parts
// are filled again as things change, so a button keeps the focus and a number being typed stays.
import { canConnect, notesFor, sentenceFor, SIGN_IN_WHY, UNREAD_WHY, type Status, type Unread } from '../connect/connect.ts'
import { askToKeep, WHY } from '../store/rides.ts'
import { day, month } from '../words.ts'
import { h, s } from './dom.ts'
import { watts } from './format.ts'
import { addFiles, connect, connected, disconnect, fromAccount, fromFiles, keptSafely, outdatedFiles, own, removeFileRides, safe, saveThreshold, spanOf, start, stopAccount, stopFiles, suggestion, troubleText, unread, watchOwn } from './own.ts'
import type { Reading } from './read-rides.ts'
import { isWatts, riderSettings, WATTS } from './settings.ts'
import { figures, go, hero, note, plural, type Kid, type Page } from './shared.ts'
import { choose, sources, state } from './state.ts'

const away = (href: string, text: string) => h('a', { href, target: '_blank', rel: 'noopener noreferrer' }, text)
const button = (text: string, click: () => void, css = 'button quiet') => h('button', { type: 'button', class: css, click }, text)
const count = (n: number) => n.toLocaleString('en-US')
/** Fills an element only when something is different, so that nothing is announced twice and an open list stays open. */
const fill = (el: HTMLElement, key: string, make: () => Kid[]) => { if (el.dataset.key === key) return; el.dataset.key = key; el.replaceChildren(...make().filter(k => !!k) as (Node | string)[]) }

export function ownPage(width: number): Page {
  const lead = h('p', { class: 'lead' }), see = h('a', { class: 'button', href: go('now'), click: () => { if (!state.source.own && sources[0]!.own) choose(sources[0]!) } }, 'See your rides')
  const top = h('div', { class: 'own-notices' }), threshold = thresholdPart(), files = filesPart(), account = canConnect() ? accountPart() : null, kept = keptPart(Math.min(width, 1320))
  const box = h('div', { class: 'own' }, top, threshold.box, h('div', { class: account ? 'own-ways' : 'own-ways alone' }, files.box, account?.box), h('div', { class: 'own-rest' }, kept.box, manyFiles()))

  const update = () => {
    const n = own.shown.length, [from, to] = spanOf(own.shown); see.hidden = !n
    lead.textContent = n ? `${plural(n, 'ride')}, ${from === to ? day(from, true) : `${day(from, true)} to ${day(to, true)}`}.` : 'Every page can show your own rides. They stay in this browser.'
    fill(top, JSON.stringify([own.trouble, own.signingIn, own.signedIn, arrivingNow()]), notices)
    threshold.update(); files.update(); account?.update(); kept.update()
  }
  const forget = watchOwn(() => { if (box.isConnected) update(); else { forget(); undrop() } }), undrop = dropping(box)
  update()
  return { hero: hero('ink own-hero', h('h1', {}, 'Your rides'), lead, see), body: [box] }
}

/** The first moments after connecting, and the download itself. */
const arrivingNow = () => ['ready', 'starting', 'listing', 'downloading', 'elsewhere', 'waiting'].includes(own.status?.at ?? '')
function notices(): Kid[] {
  const r = own.signedIn, trouble = troubleText()
  return [
    trouble && h('div', { class: 'own-notice bad', role: 'alert' }, h('h2', {}, own.trouble === 'unavailable' ? 'Rides cannot be kept here' : 'Your rides could not be opened'), h('p', {}, trouble),
      own.trouble === 'damaged' ? h('p', {}, 'Rides are erased under ', h('a', { href: go('settings') }, 'Settings'), '.') : null, own.trouble !== 'unavailable' && button('Reload', () => location.reload())),
    own.signingIn && h('div', { class: 'own-notice', role: 'status' }, h('p', {}, 'Finishing the sign-in with intervals.icu.')),
    r && (r.ok ? arrivingNow() && h('div', { class: 'own-notice', role: 'status' }, h('p', {}, `Connected${r.athleteName ? ` to the account of ${r.athleteName}` : ''}. The newest rides come first, and you can look around in the meantime.`))
      : h('div', { class: 'own-notice bad', role: 'alert' }, h('p', {}, SIGN_IN_WHY[r.why], r.store && r.why === 'notSaved' ? ` ${WHY[r.store]}` : ''))),
  ]
}

// ---- threshold power ----
function thresholdPart() {
  let typed = false
  const box = h('section', { class: 'own-threshold' }), wrong = h('span', { class: 'settings-wrong', id: 'own-ftp-wrong', role: 'alert' }), about = h('p', { id: 'own-ftp-about' })
  const input = h('input', { id: 'own-ftp', type: 'number', inputmode: 'numeric', min: WATTS[0], max: WATTS[1], step: 1, 'aria-describedby': 'own-ftp-about own-ftp-wrong', input: () => { typed = true } })
  const form = h('form', { class: 'own-field', novalidate: true, submit: (e: Event) => {
    e.preventDefault(); const ok = isWatts(input.valueAsNumber); wrong.textContent = ok ? '' : `Enter a whole number from ${WATTS[0]} to ${WATTS[1]}.`; input.setAttribute('aria-invalid', String(!ok))
    if (!ok) return input.focus()
    if (!saveThreshold(input.valueAsNumber)) { wrong.textContent = 'This browser did not keep the number.'; return }
    const done = box.querySelector<HTMLElement>('p'); if (done) { done.tabIndex = -1; done.focus() }
  } }, h('label', { for: 'own-ftp' }, 'FTP'), h('span', { class: 'settings-field' }, input, h('span', {}, 'W')), h('button', { type: 'submit', class: 'button' }, 'Use this number'), wrong)
  return { box, update() {
    const mine = riderSettings('own').threshold, files = fromFiles().some(r => r.ride.facts), guess = suggestion(), ask = files && !mine && !fromAccount() && !own.reading?.running
    box.hidden = !files || !!fromAccount() && !mine || !ask && !mine; box.classList.toggle('ask', ask)
    if (box.hidden) return
    if (!ask) return fill(box, `set ${mine!.watts} ${own.again}`, () => [h('p', {}, `Your FTP is ${watts(mine!.watts)}. `, own.again ? 'Workouts and hard days are being worked out with it. ' : '', h('a', { href: go('settings') }, 'Change it in Settings'))])
    if (guess && !typed) input.value = String(Math.min(WATTS[1], Math.max(WATTS[0], guess.watts)))
    about.replaceChildren('Ride files do not hold your FTP, the highest power you can hold for about an hour. Develo needs it to find workouts and hard days. ',
      ...(guess ? [`Your best 20 minutes in the last year were ${watts(guess.best)}, on `, h('a', { href: go(`ride/${guess.ride.id}`) }, day(guess.ride.date, true)), `, and 95% of that is ${watts(guess.watts)}. That is too low if you never went all out, and it can be a little higher than you could hold for an hour.`] : ['None of these rides has 20 minutes of power to estimate it from.']))
    fill(box, 'ask', () => [h('h2', {}, 'FTP for your files'), about, form])
  } }
}

// ---- ride files ----
/** Phones without a choice of folders ignore the wish and offer single files. iPhones have it from iOS 18.4, Chrome for Android from 132. */
const canOpenFolder = () => 'webkitdirectory' in HTMLInputElement.prototype && !matchMedia('(hover: none)').matches

function filesPart() {
  const pick = (folder: boolean) => { const el = h('input', { type: 'file', multiple: true, webkitdirectory: folder, hidden: true, change: () => { const f = [...el.files ?? []]; el.value = ''; take(f) } }); return el }
  const some = pick(false), folder = pick(true), bar = h('progress', { 'aria-label': 'Files read' }), words = h('p', {}), stop = button('Stop', stopFiles)
  const progress = h('div', { class: 'own-progress' }, bar, h('div', {}, words, stop)), result = h('div', { class: 'own-result', role: 'status' })
  const box = h('section', { class: 'own-files' }, h('h2', {}, 'Ride files'),
    h('div', { class: 'own-drop' }, h('p', {}, h('b', { class: 'own-mouse' }, 'Drop ride files or a folder here'), h('span', {}, 'FIT, TCX and GPX files, and zip files that hold them')),
      h('div', { class: 'own-buttons' }, button('Open files', () => some.click(), 'button'), canOpenFolder() && button('Open a folder', () => folder.click()), some, folder)), progress, result)
  return { box, update() {
    const r = own.reading; progress.hidden = !r?.running
    if (r?.running) { if (r.of) { bar.max = r.of; bar.value = r.files } else bar.removeAttribute('value'); words.textContent = `${count(r.files)}${r.of ? ` of ${count(r.of)}` : ''} ${r.files === 1 && !r.of ? 'file' : 'files'} read, ${plural(r.added, 'ride')} added` }
    fill(result, r && !r.running ? JSON.stringify([r, own.future, copies(), connected()]) : '', () => r && !r.running ? resultOf(r) : [])
  } }
}
/** Rides from files that are the same ride as one from intervals.icu or from another file. */
const copies = () => own.kept.length - own.shown.length - own.future
function resultOf(r: Reading): Kid[] {
  const were = (n: number) => n === 1 ? 'was' : 'were', twice = copies(), problems = r.problems.length + r.more, next = r.added > 0 && !connected(), none = !r.added && !r.here && !r.other && !r.short && !problems && !r.failed
  const failed = r.failed && (r.failed === 'broken' ? 'Something went wrong while the files were being read. Reload the page and open them again. Rides that are here already are skipped.' : WHY[r.failed])
  const lines = [r.here && `${plural(r.here, 'ride')} ${were(r.here)} already here.`, r.other && `${plural(r.other, 'recording')} of other sports ${were(r.other)} left out.`, r.short && `${plural(r.short, 'recording')} under 5 minutes ${were(r.short)} left out.`,
    r.damaged && `${plural(r.damaged, 'ride')} came from a damaged file, so a part may be missing.`, r.added && twice && `${plural(twice, 'ride')} ${twice === 1 ? 'is' : 'are'} here twice, from two files or also from intervals.icu, and ${twice === 1 ? 'is' : 'are'} shown once.`,
    own.future && `${plural(own.future, 'ride')} ${own.future === 1 ? 'has a date' : 'have dates'} in the future and ${own.future === 1 ? 'is' : 'are'} not shown.`, r.notRides && `${plural(r.notRides, 'other file')} ${r.notRides === 1 ? 'is not a ride' : 'are not rides'}.`].filter(v => typeof v === 'string')
  return [h('h3', {}, none ? 'No ride files were found' : r.added ? `${plural(r.added, 'ride')} added` : 'No new rides'), failed && h('p', { class: 'own-failed' }, failed),
    r.stopped && h('p', {}, 'Reading was stopped. Open the same files again to go on. Rides that are here already are skipped.'), none && !r.notRides && h('p', {}, 'Ride files end in .fit, .tcx or .gpx.'),
    lines.length > 0 && h('ul', {}, ...lines.map(t => h('li', {}, t))),
    next && h('p', {}, 'After your next ride, open its file here as well.', canConnect() && ' If you connect intervals.icu, new rides come in without files.'),
    problems > 0 && h('details', {}, h('summary', {}, `${plural(problems, 'file')} gave no ride`), h('ul', {}, ...r.problems.map(p => h('li', {}, h('b', {}, p.file), ` ${p.why}`)), r.more > 0 && h('li', {}, `And ${count(r.more)} more.`)))]
}
let asked = false
/** Opens the files, and then asks the browser once in this visit to keep the rides. */
function take(files: File[]) { void addFiles(files).then(askOnce) }
function askOnce() { if (asked || !own.kept.length) return; asked = true; void askToKeep().then(a => keptSafely(a === 'yes')) }

/** Every file in what was dropped, with the folders in it. The entries have to be taken before the first wait. */
async function filesIn(data: DataTransfer): Promise<File[]> {
  const entries = [...data.items].map(i => i.webkitGetAsEntry?.()).filter(e => !!e), plain = [...data.files], out: File[] = []; if (!entries.length) return plain
  const add = async (e: FileSystemEntry): Promise<void> => {
    if (e.isFile) { const f = await new Promise<File | null>(done => (e as FileSystemFileEntry).file(done, () => done(null))); if (f) out.push(f); return }
    const reader = (e as FileSystemDirectoryEntry).createReader()
    for (;;) { const some = await new Promise<FileSystemEntry[]>(done => reader.readEntries(done, () => done([]))); if (!some.length) return; for (const x of some) await add(x) }
  }
  for (const e of entries) await add(e)
  return out.length || entries.some(e => e.isDirectory) ? out : plain
}
/** Files can be dropped anywhere on the page. Gives a function that ends this. */
function dropping(box: HTMLElement) {
  const control = new AbortController(), o = { signal: control.signal }, has = (e: DragEvent) => !!e.dataTransfer?.types.includes('Files'), mark = (on: boolean) => box.classList.toggle('dropping', on)
  const on = (type: 'dragover' | 'drop' | 'dragleave', f: (e: DragEvent) => void) => addEventListener(type, e => { if (!box.isConnected && document.readyState === 'complete' && made) return control.abort(); if (has(e)) f(e) }, o)
  let made = false; requestAnimationFrame(() => { made = true })
  on('dragover', e => { e.preventDefault(); mark(true) }); on('dragleave', e => { if (!e.relatedTarget) mark(false) })
  on('drop', e => { e.preventDefault(); mark(false); void filesIn(e.dataTransfer!).then(take) })
  return () => control.abort()
}

function manyFiles() {
  return h('section', {}, h('h2', {}, 'Where to find many files'), h('dl', { class: 'own-many' },
    h('dt', {}, 'Garmin Connect'), h('dd', {}, 'Request an export of your data on ', away('https://www.garmin.com/en-US/account/datamanagement/', 'Garmin’s data management page'), ', then open the zip file here as it is.'),
    h('dt', {}, 'Strava'), h('dd', {}, 'On the Strava website, open Settings, then My Account. Select Get Started under “Download your account,” then Request download. The email with the link can take a few hours. ', away('https://support.strava.com/hc/en-us/articles/216918437-Exporting-your-Data-and-Bulk-Export', 'Strava help')),
    h('dt', {}, 'Zwift'), h('dd', {}, 'Open the Activities folder. On a Mac it is in Documents, Zwift. On a PC it is in AppData, Local, Zwift, with rides from before February 2026 in Documents, Zwift. ', away('https://support.zwift.com/en_us/locating-your-activity-log-and-workout-files-BykKO63fr', 'Zwift help'))))
}

// ---- intervals.icu ----
const clockOf = (d: Date) => d.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' })
const moment = (iso: string) => { const d = new Date(iso); return d.toDateString() === new Date().toDateString() ? `today at ${clockOf(d)}` : `${d.toLocaleDateString('en-US', { month: 'short', day: 'numeric' })} at ${clockOf(d)}` }
type Way = 'connect' | 'start' | 'check' | 'again' | 'stop'
const WAYS: Record<Way, string> = { connect: 'Connect intervals.icu', start: 'Start', check: 'Check again', again: 'Try again', stop: 'Stop' }
const wayOf = (x: Status): Way => x.at === 'off' || x.at === 'failed' && x.why === 'withdrawn' ? 'connect' : x.at === 'ready' || x.at === 'stopped' ? 'start' : x.at === 'done' ? 'check' : x.at === 'failed' ? 'again' : 'stop'

function accountPart() {
  let way: Way = 'connect', told = '', busy = false
  const words = h('p', { class: 'own-now' }), aside = h('p', { class: 'note' }), bar = h('progress', { 'aria-label': 'Rides downloaded' }), notes = h('div', {}), heard = h('p', { class: 'hide', role: 'status' }), said = h('p', { class: 'own-said', role: 'status' })
  /** One button for every state, so it keeps the focus. */
  const main = button('', () => void act(), 'button'), leave = button('Disconnect', () => void end()), all = button('Check older rides too', () => start({ all: true }))
  const before = h('ul', {}, h('li', {}, 'To show your rides, Develo asks only for permission to read your activities. It asks for your calendar only if you choose to send your plan there.'), h('li', {}, 'Rides that came to intervals.icu from Strava are not available. Open those as files.'), h('li', {}, 'A long history can be over 100 MB, so Wi-Fi is best.'))
  const box = h('section', { class: 'own-account' }, h('h2', {}, 'intervals.icu'), words, bar, aside, before, h('div', { class: 'own-buttons' }, main, all, leave), said, heard, notes)
  async function act() {
    if (busy) return
    told = ''; busy = true; update()
    try { if (way === 'connect') { const why = await connect(); if (why) told = SIGN_IN_WHY[why] } else if (way === 'stop') await stopAccount(); else start() } finally { busy = false; update() }
  }
  async function end() {
    if (busy) return
    busy = true; update(); const ended = await disconnect(); busy = false
    told = ended ? 'Disconnected. The rides that are here stay.' : 'Disconnected here, and the rides stay. Intervals.icu could not be told, so remove Develo in its settings as well.'; update(); main.focus()
  }
  function update() {
    const x = own.status; box.hidden = !x || !!own.trouble; if (!x || own.trouble) return
    const next = wayOf(x), going = next === 'stop', { here, toFetch } = x.counts, first = x.at === 'off'
    if (next !== way || !main.textContent) { way = next; main.textContent = WAYS[way] } main.className = going || way === 'check' ? 'button quiet' : 'button'; for (const b of [main, leave]) b.setAttribute('aria-disabled', String(busy))   // A disabled button would lose the focus.
    words.textContent = first ? 'Your rides come from your account and stay up to date.' : sentenceFor(x); before.hidden = way !== 'connect'
    bar.hidden = !going || !toFetch; if (toFetch) { bar.max = here + toFetch; bar.value = here }
    aside.textContent = x.at === 'waiting' ? `The next try is at ${clockOf(new Date(x.until))}.` : !going && x.checked && !first ? `Last checked ${moment(x.checked)}.` : ''; aside.hidden = !aside.textContent
    leave.hidden = !connected() && way !== 'connect' || first; all.hidden = x.at !== 'done'; said.textContent = told
    // Read out only when the state changes. The counts change several times a second.
    const state = `${x.at} ${x.at === 'failed' || x.at === 'waiting' ? x.why : ''}`; if (heard.dataset.at !== state) { const had = heard.dataset.at; heard.dataset.at = state; if (had) heard.textContent = words.textContent }
    fill(notes, first ? '' : JSON.stringify([notesFor(x), x.counts.unreadable, own.athlete, connected(), going]), () => first ? [] : [...notesFor(x).map(note), x.counts.unreadable > 0 && unreadable(going), own.athlete && connected() && note(`Connected to the account of ${own.athlete}.`), connected() && otherDevices()])
    if (x.at === 'done') askOnce()
  }
  return { box, update }
}
/** Rides come from the account on every device, and everything the rider said stays where it was said. */
const otherDevices = () => h('p', { class: 'note own-devices' }, 'If you also use Develo on another phone or computer, connect there too, and it downloads the same rides. Plan choices, answers about workouts, race marks and other settings stay in this browser. The settings file under ', h('a', { href: go('settings') }, 'Settings'), ' can copy them to the other device.')
function unreadable(going: boolean) {
  const list = h('ul', {}); void unread().then(all => list.replaceChildren(...all.map(u => h('li', {}, h('b', {}, day(u.date, true)), ` ${UNREAD_WHY[u.why as Unread] ?? ''}`))))
  return h('details', {}, h('summary', {}, 'Rides that could not be read'), list, !going && button('Try them again', () => start({ again: true })))
}

// ---- what is kept ----
/** Safari's rule does not apply to a website that was added to the Home Screen of an iPhone or iPad. Only those have `standalone`. No source was found for the Dock of a Mac. */
const hasHomeScreen = () => 'standalone' in navigator
const isApp = () => matchMedia('(display-mode: standalone)').matches || (navigator as { standalone?: boolean }).standalone === true
const isSafari = () => /safari/i.test(navigator.userAgent) && !/chrome|chromium|android|crios|fxios|edg/i.test(navigator.userAgent)
function keptPart(width: number) {
  const inner = h('div', {}), told = h('p', { class: 'own-said', role: 'status' }), box = h('section', { class: 'own-kept' }, h('h2', {}, 'Kept in this browser'), inner, told); let sure = false
  const update = () => {
    const files = fromFiles().length, online = fromAccount(); box.hidden = !own.kept.length && !told.textContent
    fill(inner, JSON.stringify([own.shown.length, own.kept.length, spanOf(own.shown), safe, sure, outdatedFiles(), connected()]), () => !own.kept.length ? [] : [
      files > 0 && online > 0 && figures([count(online), 'from intervals.icu'], [count(files), 'from files']), months(width > 900 ? (width - 48) / 2 : width),
      outdatedFiles() > 0 && h('p', {}, `${plural(outdatedFiles(), 'ride')} from files ${outdatedFiles() === 1 ? 'was' : 'were'} worked out by an older version of Develo. The files are not kept here, so open them again to bring ${outdatedFiles() === 1 ? 'it' : 'them'} up to date. Until then, a change of your FTP does not reach ${outdatedFiles() === 1 ? 'it' : 'them'}.`),
      h('p', {}, safe ? 'This browser has agreed not to clear them by itself. ' : 'A browser can clear them when space runs low. ', isSafari() && !isApp() && h('span', {}, 'Safari ', away('https://webkit.org/blog/10218/full-third-party-cookie-blocking-and-more/', 'deletes what a website keeps'), ' after seven days of use without a visit to it. '), files > 0 && 'Keep the files, so you can open them again.'),
      isSafari() && !isApp() && h('p', {}, hasHomeScreen() && 'The seven days do not count when Develo is opened from the Home Screen. The Share menu can add it there, and it starts empty there. ', 'The settings file under ', h('a', { href: go('settings') }, 'Settings'), hasHomeScreen() ? ' brings your settings, race marks and climb names along, and it is a good copy to keep in any case.' : ' is a copy of your settings, race marks and climb names.'),
      files > 0 && (sure ? h('div', { class: 'settings-ask danger', role: 'group', 'aria-label': 'Remove rides from files' }, h('p', {}, `This takes away ${plural(files, 'ride')}. Your files stay where they are.`), h('div', { class: 'own-buttons' }, button('Cancel', () => { sure = false; update(); inner.querySelector('button')?.focus() }), button(`Remove ${plural(files, 'ride')}`, () => void remove(files), 'button settings-danger')))
        : button('Remove rides from files', () => { sure = true; update(); inner.querySelector('button')?.focus() })),
      h('p', { class: 'note own-erase' }, h('a', { href: go('settings') }, 'Settings'), connected() ? ' can erase everything, with the connection.' : ' can erase everything.')])
  }
  async function remove(n: number) { sure = false; const why = await removeFileRides(); told.textContent = why ? WHY[why] : `${plural(n, 'ride')} removed.`; box.hidden = false; update(); told.tabIndex = -1; told.focus() }
  return { box, update }
}

/** Hours of riding in every month, which also shows where rides are missing. */
function months(width: number) {
  const hours = new Map<number, number>(), at = (d: string) => Number(d.slice(0, 4)) * 12 + Number(d.slice(5, 7)) - 1
  for (const r of own.shown) hours.set(at(r.date), (hours.get(at(r.date)) ?? 0) + r.minutes / 60)
  if (!hours.size) return null
  const keys = [...hours.keys()], to = Math.max(...keys), from = Math.min(Math.min(...keys), to - 11), n = to - from + 1, step = width / n, top = 18, high = 102, most = Math.max(...hours.values()), years: Node[] = [], dots: Node[] = [], line: string[] = []; let last = -Infinity, peak = false
  for (let k = from; k <= to; k++) {
    const x = (k - from) * step, v = hours.get(k) ?? 0, name = month(`${Math.floor(k / 12)}-${String(k % 12 + 1).padStart(2, '0')}-01`), cx = x + step / 2, cy = high - v / most * (high - top)
    line.push(`${cx.toFixed(1)},${cy.toFixed(1)}`)
    dots.push(s('circle', { cx, cy, r: Math.min(4, Math.max(1.5, step * 0.3)), class: 'own-month' }, s('title', {}, `${name}: ${Math.round(v)} hours`)))
    if (v === most && !peak) { peak = true; dots.push(s('text', { x: Math.min(width - 14, Math.max(14, cx)), y: cy - 8, class: 'tick', 'text-anchor': 'middle' }, `${Math.round(v)} h`)) }
    if (k % 12 === 0 || k === from) { if (x - last >= 40 && x < width - 34) { years.push(s('text', { x, y: high + 18, class: 'tick' }, String(Math.floor(k / 12)))); last = x } else if (k % 12 === 0 && x < width - 34) { years.pop(); years.push(s('text', { x, y: high + 18, class: 'tick' }, String(Math.floor(k / 12)))); last = x } }
  }
  return h('div', { class: 'own-months' }, h('h3', {}, 'Hours in each month'), s('svg', { viewBox: `0 0 ${width} ${high + 24}`, width, height: high + 24, role: 'img', 'aria-label': `Hours of riding in each month. The most is ${Math.round(most)} hours.` }, s('line', { x1: 0, x2: width, y1: high, y2: high, class: 'grid-line' }), s('polyline', { points: line.join(' '), class: 'own-month-line' }), ...dots, ...years))
}
