import '@fontsource-variable/archivo/wdth.css'
import './style.css'
import './css/now.css'
import './css/rides.css'
import './css/ride.css'
import './css/workouts.css'
import './css/climbs.css'
import './css/effort-average.css'
import './css/better.css'
import './css/plan.css'
import './workout-profile.css'
import './css/training.css'
import './css/settings.css'
import './css/phone-nav.css'
import './css/today.css'
import './css/welcome.css'
import './css/own.css'
import './css/picture.css'
import { withoutCopies } from '../calc/clean.ts'
import { takeAnswer } from '../connect/connect.ts'
import { day } from '../words.ts'
import { betterPage } from './page-better.ts'
import { h } from './dom.ts'
import { localRides } from './local.ts'
import { climbPage, climbsPage } from './page-climbs.ts'
import { historyPage } from './page-history.ts'
import { nowPage } from './page-now.ts'
import { ownPage } from './page-own.ts'
import { planPage } from './page-plan.ts'
import { posterPage } from './page-poster.ts'
import { ridePage } from './page-ride.ts'
import { coursePage, coursesPage } from './page-course.ts'
import { mapPage } from './page-map.ts'
import { routePage } from './page-route.ts'
import { ridesPage } from './page-rides.ts'
import { gear, settingsPage } from './page-settings.ts'
import { welcomePage } from './page-welcome.ts'
import { workoutsPage } from './page-workouts.ts'
import { readDemo, unread } from './demo-read.ts'
import { arriving, connectionLine, demoLine, filesLine, garminLine, missing, openOwn, own, ownSource, watchOwn, type Line } from './own.ts'
import { whenQuiet } from './quiet.ts'
import { idsOf } from './same-ride.ts'
import { closeHelp, go, hero, plural, type Kid, type Page } from './shared.ts'
import { applyTheme } from './settings.ts'
import { resolveRoad } from './climb-links.ts'
import { connectButton } from './connect-button.ts'
import { countPage } from './count.ts'
import { typed } from './numbers-form.ts'
import { videoPage } from './page-video.ts'
import { share, shareButton } from './share.ts'
import { startTour, stopTour, tourHasFocus, tourKnows, tourOn } from './tour.ts'
import { choose, loaded, makeSource, pickedRider, pickRider, presentTime, setOwn, sources, state, type Source } from './state.ts'

// The answer of a sign-in is taken out of the address before anything else can read or keep it.
const answer = takeAnswer()

const app = document.getElementById('app')!
const PAGES: [string, string, (width: number) => Page][] = [
  ['now', 'Now', w => nowPage(w)], ['rides', 'Rides and races', () => ridesPage(render)], ['workouts', 'Workouts', w => workoutsPage(w)],
  ['climbs', 'Climbs', w => climbsPage(w, render)], ['plan', 'Plan', w => planPage(w, render)], ['better', 'Fitness progress', w => betterPage(w, render)],
]

const phone = matchMedia('(max-width: 1000px)')
let explore: AbortController | undefined

/** Show the three daily pages first on phones. The other links open over the page. */
function navigation(here: string) {
  explore?.abort()
  const link = (key: string, name: string) => h('a', { href: `#/${key}`, 'aria-current': key === here && 'page' }, name)
  if (!phone.matches) return h('nav', { 'aria-label': 'Pages' }, ...PAGES.map(([key, name]) => link(key, name)))

  const more = PAGES.filter(([key]) => !['now', 'plan', 'better'].includes(key))
  const inside = here === 'video' || more.some(([key]) => key === here)
  const panel = h('div', { id: 'explore-links', hidden: true, click: () => { show(false); button.focus({ preventScroll: true }) } },
    ...more.map(([key, name]) => link(key, name)), link('video', 'Help and video'), h('button', { type: 'button', class: 'explore-share', click: share }, 'Share Develo'))
  const button = h('button', {
    id: 'explore', type: 'button', 'aria-controls': panel.id, 'aria-expanded': 'false',
    class: inside ? 'current' : undefined, 'aria-current': inside && 'true',
    click: () => show(panel.hasAttribute('hidden')),
    keydown: (e: KeyboardEvent) => {
      if (e.key === 'ArrowDown') { e.preventDefault(); show(true); panel.querySelector('a')?.focus() }
    },
  }, 'Explore')
  function show(open: boolean) {
    explore?.abort()
    panel.hidden = !open
    button.setAttribute('aria-expanded', String(open))
    if (inside) button.setAttribute('aria-current', String(!open))
    if (!open) return
    const outside = (e: Event) => {
      if (e.target instanceof Node && !button.contains(e.target) && !panel.contains(e.target)) show(false)
    }
    explore = new AbortController()
    const { signal } = explore
    document.addEventListener('pointerdown', outside, { signal })
    document.addEventListener('focusin', outside, { signal })
    document.addEventListener('keydown', e => {
      if (e.key === 'Escape') { show(false); button.focus() }
    }, { signal })
  }
  return h('nav', { 'aria-label': 'Pages', class: 'phone-nav' }, link('now', 'Now'), link('plan', 'Plan'), link('better', 'Progress'), button, panel)
}

/** A damaged address leads to "not found" instead of an error. */
const plain = (id: string) => { try { return decodeURIComponent(id) } catch { return id } }

/**
 * The climb page for a link. As the weeks pass, a made-up rider's oldest rides leave the list, and the first ride on a road
 * names it. The road is then found by one of the two compared rides. When both are gone as well, the list of climbs opens.
 */
function linkedClimb(width: number, ...parts: string[]) {
  const [id = '', a = '', b = ''] = parts.map(v => presentTime(plain(v)))
  const known = [id, a, b].find(v => v && resolveRoad(loaded().roads, v))
  return known || state.source.own ? climbPage(known ?? id, width, render, a, b) : climbsPage(width, render)
}

/** Pages that show one thing the rider chose to look at. New rides wait until the rider leaves them. */
const LEFT_ALONE = ['ride', 'map', 'route', 'any-climb', 'climb', 'poster', 'replay', 'settings', 'welcome']
const pageNow = () => location.hash.split('/')[1] ?? ''
/** Set until the kept rides have been read. */
let opening: { rides: number } | null = { rides: 0 }

function showRider(s: Source) {
  first = false; unopened = null; pickRider(s)
  const list = { ride: 'rides', route: 'map', climb: 'climbs', poster: 'climbs' }[pageNow()]; if (list) location.hash = `/${list}`; else render()
}
/** The choice of a rider, with the way to the rider's own rides at its end. */
function riderMenu() {
  const ADD = 'add', p = state.source
  return h('label', { class: 'rider' }, h('span', { class: 'hide' }, 'Rider'), h('select', { id: 'rider', change: (e: Event) => {
    const id = (e.target as HTMLSelectElement).value; if (id === ADD) { (e.target as HTMLSelectElement).value = p.id; location.hash = '/your-rides'; return }
    showRider(sources.find(s => s.id === id)!)
  } }, ...sources.map(s => h('option', { value: s.id, selected: s === p }, s.own ? s.label : `Demo: ${s.label.toLowerCase()}`)), h('option', { value: ADD }, sources[0]!.own ? 'Add rides' : 'Your own rides')))
}
const settingsWay = (page: string) => h('span', { class: 'header-ways' }, !phone.matches && shareButton('settings-way'), !phone.matches && h('a', { class: 'settings-way', href: '#/video', 'aria-current': page === 'video' && 'page' }, 'Help'),
  h('a', { class: 'settings-way', href: '#/settings', 'aria-current': page === 'settings' && 'page' }, gear(), 'Settings'))
const headerOf = (rider: HTMLElement | false, settings: HTMLElement, menu: HTMLElement) => h('header', {}, h('div', { class: 'wrap' }, h('a', { class: 'brand', href: state.source.own ? '#/now' : '#/welcome' }, 'develo'), ...(phone.matches ? [rider, settings, menu] : [menu, rider, settings])))

/** The header while the kept rides are read. The words come only when that takes long enough to be noticed. */
function waitingPage() {
  const { rides } = opening!
  app.replaceChildren(headerOf(false, settingsWay(''), navigation('')), h('main', {}, hero('ink', h('p', { class: 'own-opening', role: 'status' }, rides ? `Opening ${plural(rides, 'ride')}` : 'Opening Develo'))))
}

/** The made-up rider whose rides the page on screen waits for. */
let toRead: Source | null = null
function readFirst(page: string) {
  const s = toRead = state.source; shownPage = page; shownPart = ''
  app.replaceChildren(headerOf(riderMenu(), settingsWay(page), navigation(page)), h('main', {}, hero('ink', h('p', { class: 'own-opening', role: 'status' }, 'Opening the made-up rider'))))
  void readDemo(s).then(() => { if (toRead === s) render(true) })
}

function footerFor(page: string) {
  const p = state.source, about = page === 'welcome' || page === 'video' ? 'The riders on this page and their rides are made up.' : page === 'your-rides' ? 'Your rides are kept in this browser and are not sent to Develo.'
    : forNumbers(page) ? 'The FTP and weight you entered are kept in this browser and are not sent to Develo.' : !p.own ? `This rider and their rides are made up. ${p.about}` : own.shown.length ? `Your rides are kept in this browser and are not sent to Develo. ${p.about}` : `These rides were read from files on this computer. ${p.about}`
  return h('footer', {}, h('div', { class: 'wrap' }, h('p', {}, about), h('p', {}, 'This is not medical advice. Develo is not affiliated with or endorsed by intervals.icu, Garmin, Strava or Zwift. ', h('a', { href: '#/welcome' }, 'About Develo'), ' · ', h('button', { type: 'button', class: 'tour-link', click: startTour }, 'Tour'), ' · ', h('a', { href: '#/video' }, 'Help and video'), ' · ', h('button', { type: 'button', class: 'tour-link', click: share }, 'Share'), ' · ', h('a', { href: './privacy.html' }, 'Privacy'))))
}

const withLink = (l: Line, attrs = {}) => [l.text, ' ', h('a', { href: go(l.to), ...attrs }, l.link)]
/** Fills an element only when its words are different. */
function put(el: HTMLElement, kids: Kid[]) { const next = h('div', {}, ...kids); if (el.textContent !== next.textContent) el.replaceChildren(...next.childNodes) }

/** What to know about the rider's own rides, above the page. */
function ownLines(page: string, part: string): Kid[] {
  if (['welcome', 'your-rides', 'settings', 'ride', 'video'].includes(page) || !state.source.own || !own.shown.length) return []
  const main = !part && ['now', 'plan', 'better'].includes(page), ended = main ? connectionLine() : null, files = page === 'now' ? filesLine() : null, lacks = !ended && !part && (main || page === 'workouts') ? missing() : ''
  const now = arriving(), line = (l: Line) => h('p', { class: 'own-missing', role: 'note' }, ...withLink(l))
  return [now && h('p', { class: 'own-arriving', role: 'note' }, now), ended && line(ended), files && line(files), lacks && line({ text: lacks, link: 'Your rides', to: 'your-rides' })]
}
/** One thin line while a made-up rider is on screen. The welcome page and Your rides say it themselves. */
function demoLines(page: string): Kid[] {
  if (state.source.own || page === 'welcome' || page === 'your-rides' || page === 'video') return []
  if (forNumbers(page)) return [h('p', { class: 'wrap' }, 'These times come from the FTP and weight you entered. ', h('a', { href: go(sources[0]!.own ? 'now' : 'welcome') }, sources[0]!.own ? 'Show your rides' : 'Use your real rides'))]
  const l = demoLine(first), go2 = connectButton('button small'); if (l.offer && go2) return [h('div', { class: 'wrap demo-offer' }, h('p', {}, l.text, ' ', h('span', {}, 'See your own rides here.')), go2, h('a', { href: '#/your-rides' }, 'Or open ride files'))]
  const has = sources[0]!.own; return [h('p', { class: 'wrap' }, ...withLink(demoLine(first), has ? { click: (e: Event) => { e.preventDefault(); install(); showRider(sources[0]!) } } : {}))]
}

/** A page whose times come from the two numbers of a visitor, and not from the made-up rider. */
const forNumbers = (page: string) => page === 'any-climb' && !!typed()

/** The page on screen, and its part, such as the steady rides of Fitness progress. */
let shownPage = '', shownPart = ''
/** The rides could not be put on the pages when Develo opened. */
let unopened: unknown = null

function render(navigating = false) {
  if (opening) return waitingPage()
  try { draw(navigating) } catch (e) { console.error(e); failedPage() }
}
/** Takes the place of a page that could not be drawn. Without it, the page before would stay on screen under the new address. */
function failedPage() {
  const page = pageNow() || 'now', back = page === 'now' ? ['your-rides', 'Your rides'] : ['now', 'Go to Now']
  shownPage = page; shownPart = ''; document.title = 'Page not shown | Develo'; stopTour()
  app.replaceChildren(headerOf(riderMenu(), settingsWay(page), navigation(page)), h('main', {}, hero('ink', h('h1', {}, 'This page could not be shown')),
    h('div', { class: 'wrap body' }, h('p', { role: 'alert' }, 'Something went wrong while this page was being drawn. Your rides and settings are still kept in this browser.'),
      h('div', { class: 'own-buttons' }, h('button', { type: 'button', class: 'button', click: () => location.reload() }, 'Reload'), h('a', { class: 'button quiet', href: go(back[0]!) }, back[1]!)))), unopened ? '' : footerFor(page))
}

function draw(navigating: boolean) {
  const [, to = '', id = '', a = '', b = ''] = location.hash.split('/')
  // The first own rides are shown from the next page on, as the rider has just added them.
  if (navigating && (fresh || first)) { const show = first || !sources[0]!.own; first = false; install(show) }
  // The bare address opens Now for someone who has rides here or has chosen a made-up rider. Rides that cannot be opened are explained.
  const page = to || (state.source.own || pickedRider() ? 'now' : own.trouble && own.trouble !== 'unavailable' ? 'your-rides' : 'welcome')
  if (unopened && !['welcome', 'your-rides', 'settings', 'video'].includes(page)) throw unopened
  // Drawing the page again would stop the film.
  if (page === 'video' && shownPage === page && !navigating && app.querySelector('.film')) return
  // A bookmarked demo comparison can belong to a rider other than the initial one.
  if (navigating && (page === 'climb' || page === 'ride' || page === 'route') && !state.source.own) {
    const demo = sources.find(v => !v.own && plain(id).startsWith(v.id + '-'))
    if (demo && demo !== state.source) choose(demo)
  }
  if (page !== 'welcome' && page !== 'your-rides' && page !== 'video' && !forNumbers(page) && unread(state.source)) return readFirst(page)
  toRead = null; if (navigating) closeHelp()
  const width = Math.max(270, Math.min(app.clientWidth, 1360) - 40), here = page === 'replay' ? 'plan' : page === 'ride' || page === 'map' || page === 'route' ? 'rides' : page === 'climb' || page === 'poster' || page === 'any-climb' ? 'climbs' : page
  const found = PAGES.find(v => v[0] === page) ?? PAGES[0]!, view = page === 'welcome' ? welcomePage(width, plain(id)) : page === 'video' ? videoPage() : page === 'your-rides' ? ownPage(width) : page === 'replay' ? historyPage(width, id) : navigating && page === 'plan' ? planPage(width, render, id) : page === 'ride' ? ridePage(idsOf(plain(id))[0]!, width, render, a === 'profile' ? b : undefined) : page === 'poster' ? posterPage(plain(id), plain(a)) : page === 'climb' ? linkedClimb(width, id, a, b) : navigating && page === 'climbs' && id ? climbsPage(width, render, id) : page === 'map' ? mapPage(width, render) : page === 'route' ? routePage(plain(id), width) : page === 'any-climb' ? id ? coursePage(plain(id), width, render) : coursesPage(render) : page === 'settings' ? settingsPage() : found[2](width)
  document.title = `${view.title ?? view.hero.querySelector('h1')!.textContent} | Develo`
  shownPage = page; shownPart = id; countPage(page, state.source.own)
  const menu = navigation(here), about = !['welcome', 'your-rides', 'settings', 'ride', 'video'].includes(page) && state.source.own && own.shown.length > 0
  const credit = about && garminLine(); if (credit) view.hero.querySelector('.wrap')?.append(h('p', { class: 'own-credit' }, credit))
  // The welcome page has the same choice in full.
  app.replaceChildren(headerOf(page !== 'welcome' && riderMenu(), settingsWay(page), menu),
    h('main', {}, h('div', { class: 'demo-line', role: 'note' }, ...demoLines(page)), view.hero, h('div', { class: 'wrap body' }, h('div', { class: 'own-lines' }, ...ownLines(page, id)), ...view.body)), footerFor(page))
  // Small desktop windows may need to scroll the full list of pages.
  const current = menu.querySelector<HTMLElement>('[aria-current]')
  if (!phone.matches && current) menu.scrollLeft = current.offsetLeft - (menu.clientWidth - current.offsetWidth) / 2
  // One measure, or the fitness profile, is a page of its own.
  tourOn(page === 'better' && id ? `better/${id}` : page, navigating)
}

// ---- the rider's own rides ----
/** Rides from `npm run local`, on the development page only. Rides kept in this browser come first, so that page then works like
 *  the public one, and these come back when nothing is kept. */
let fromComputer: Source | null = null
/** New rides are there that the pages do not show yet. */
let fresh = false
/** The first own rides have come in while a made-up rider was on screen in their place. */
let first = false
function install(show = false) { fresh = false; const s = ownSource(); setOwn(s ?? fromComputer, show) }

/** The choice of a rider follows at once on a page that stays as it is. A menu that has the focus is left alone. */
function newHeader() {
  const old = app.querySelector('header .rider'); if (old && !old.contains(document.activeElement)) old.replaceWith(riderMenu())
  app.querySelector<HTMLAnchorElement>('header .brand')!.href = state.source.own ? '#/now' : '#/welcome'
}

watchOwn(news => {
  if (opening) return
  const page = pageNow()
  // Erased, here or in another tab. What is on screen is gone, so this does not wait.
  if (news === 'store' && !own.shown.length && sources[0]!.own) { const was = state.source.own; first = false; install(); if (page === 'settings' || page === 'your-rides') newHeader(); else if (was) render() }
  if (news === 'rides') {
    fresh = true
    if (!sources[0]!.own && own.shown.length && page !== 'your-rides') { first = !state.source.own; install(); newHeader() }
  }
  const lines = app.querySelector<HTMLElement>('.own-lines'), demo = app.querySelector<HTMLElement>('.demo-line'); if (lines) put(lines, ownLines(shownPage, shownPart)); if (demo) put(demo, demoLines(shownPage))
  if (news !== 'rides') return
  if (page === 'your-rides') {
    install(!sources[0]!.own); newHeader()
  } else if (first) {
    // The made-up rider was only there until now.
    if (!LEFT_ALONE.includes(shownPage)) whenQuiet(app, () => first && !LEFT_ALONE.includes(shownPage), () => { first = false; install(true); render() })
  } else if (state.source.own && !LEFT_ALONE.includes(page)) whenQuiet(app, () => fresh && state.source.own && !LEFT_ALONE.includes(pageNow()), () => { install(); render() })
})

applyTheme()
let timer = 0, seen = innerWidth   // a phone's address bar changes only the height
addEventListener('resize', () => { if (innerWidth === seen) return; seen = innerWidth; clearTimeout(timer); timer = window.setTimeout(render, 150) })
/** Screen readers and the Tab key start at the heading of a new page, unless the page chose its own place. */
function toHeading() {
  const title = app.querySelector<HTMLElement>('main h1'); if (!title || tourHasFocus() || app.querySelector('main')!.contains(document.activeElement)) return
  title.tabIndex = -1; title.focus({ preventScroll: true })
}
addEventListener('hashchange', () => { render(true); scrollTo(0, 0); toHeading() })

render()
if (import.meta.env.DEV) {
  const d = await localRides().catch(() => null)
  if (d) { const rides = withoutCopies(d.rides); fromComputer = makeSource({ id: 'own', label: 'Your rides', about: `There are ${d.rides.length.toLocaleString('en-US')} rides, up to ${day(d.today, true)}.`, estimate: d.ftp, today: d.today, own: true, meterFound: d.meterChanged, archive: d }, () => rides) }
}
// The answer of a sign-in is shown where the rider started it.
if (answer) history.replaceState(null, '', `${location.pathname}${location.search}#/your-rides`)
try { await openOwn(answer, rides => { opening = { rides }; waitingPage() }); install(true) } catch (e) { unopened = e }
opening = null; tourKnows(state.source.own)
if (!state.source.own) choose(pickedRider() ?? state.source)
render(true)
