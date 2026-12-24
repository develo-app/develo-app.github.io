import '@fontsource-variable/archivo/wdth.css'
import './style.css'
import './css/now.css'
import './css/rides.css'
import './css/ride.css'
import './css/workouts.css'
import './css/climbs.css'
import './css/better.css'
import './css/plan.css'
import './workout-profile.css'
import './css/training.css'
import './css/settings.css'
import './css/phone-nav.css'
import './css/today.css'
import './css/welcome.css'
import './css/own.css'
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
import { ridePage } from './page-ride.ts'
import { ridesPage } from './page-rides.ts'
import { gear, settingsPage } from './page-settings.ts'
import { welcomePage } from './page-welcome.ts'
import { workoutsPage } from './page-workouts.ts'
import { arriving, garminLine, missing, openOwn, own, ownSource, watchOwn } from './own.ts'
import { whenQuiet } from './quiet.ts'
import { hero, plural, type Page } from './shared.ts'
import { applyTheme } from './settings.ts'
import { resolveRoad } from './climb-links.ts'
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
  const inside = more.some(([key]) => key === here)
  const panel = h('div', { id: 'explore-links', hidden: true, click: () => { show(false); button.focus({ preventScroll: true }) } },
    ...more.map(([key, name]) => link(key, name)))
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
const LEFT_ALONE = ['ride', 'climb', 'replay', 'settings', 'welcome']
const pageNow = () => location.hash.split('/')[1] ?? ''
/** Set until the kept rides have been read. */
let opening: { rides: number } | null = { rides: 0 }

/** The choice of a rider, with the way to the rider's own rides at its end. */
function riderMenu(page: string, here: string) {
  const ADD = 'add', p = state.source
  return h('label', { class: 'rider' }, h('span', { class: 'hide' }, 'Rider'), h('select', { id: 'rider', change: (e: Event) => {
    const id = (e.target as HTMLSelectElement).value; if (id === ADD) { (e.target as HTMLSelectElement).value = p.id; location.hash = '/your-rides'; return }
    pickRider(sources.find(s => s.id === id)!); if (page === 'ride' || page === 'climb') location.hash = `/${here}`; else render()
  } }, ...sources.map(s => h('option', { value: s.id, selected: s === p }, s.own ? s.label : `Demo: ${s.label.toLowerCase()}`)), h('option', { value: ADD }, sources[0]!.own ? 'Add rides' : 'Your own rides')))
}
const settingsWay = (page: string) => h('a', { class: 'settings-way', href: '#/settings', 'aria-current': page === 'settings' && 'page' }, gear(), 'Settings')
const headerOf = (rider: HTMLElement | false, settings: HTMLElement, menu: HTMLElement) => h('header', {}, h('div', { class: 'wrap' }, h('a', { class: 'brand', href: state.source.own ? '#/now' : '#/welcome' }, 'develo'), ...(phone.matches ? [rider, settings, menu] : [menu, rider, settings])))

/** The header while the kept rides are read. The words come only when that takes long enough to be noticed. */
function waitingPage() {
  const { rides } = opening!
  app.replaceChildren(headerOf(false, settingsWay(''), navigation('')), h('main', {}, hero('ink', h('p', { class: 'own-opening', role: 'status' }, rides ? `Opening ${plural(rides, 'ride')}` : 'Opening Develo'))))
}

function footerFor(page: string) {
  const p = state.source, about = page === 'welcome' ? 'The riders on this page and their rides are made up.' : page === 'your-rides' ? 'Your rides are kept in this browser and are not sent to Develo.'
    : !p.own ? `This rider and their rides are made up. ${p.about}` : own.shown.length ? `Your rides are kept in this browser and are not sent to Develo. ${p.about}` : `These rides were read from files on this computer. ${p.about}`
  return h('footer', {}, h('div', { class: 'wrap' }, h('p', {}, about), h('p', {}, 'This is not medical advice. Develo is not affiliated with or endorsed by intervals.icu, Garmin, Strava or Zwift. ', h('a', { href: '#/welcome' }, 'About Develo'), ' · ', h('a', { href: './privacy.html' }, 'Privacy'))))
}

function render(navigating = false) {
  if (opening) return waitingPage()
  const [, to = '', id = '', a = '', b = ''] = location.hash.split('/')
  // The first own rides are shown from the next page on, as the rider has just added them.
  if (navigating && fresh) install(!sources[0]!.own)
  // The bare address opens Now for someone who has rides here or has chosen a made-up rider. Rides that cannot be opened are explained.
  const page = to || (state.source.own || pickedRider() ? 'now' : own.trouble && own.trouble !== 'unavailable' ? 'your-rides' : 'welcome')
  // A bookmarked demo comparison can belong to a rider other than the initial one.
  if (navigating && (page === 'climb' || page === 'ride') && !state.source.own) {
    const demo = sources.find(v => !v.own && plain(id).startsWith(v.id + '-'))
    if (demo && demo !== state.source) choose(demo)
  }
  const width = Math.max(270, Math.min(app.clientWidth, 1360) - 40), here = page === 'replay' ? 'plan' : page === 'ride' ? 'rides' : page === 'climb' ? 'climbs' : page
  const found = PAGES.find(v => v[0] === page) ?? PAGES[0]!, view = page === 'welcome' ? welcomePage(width) : page === 'your-rides' ? ownPage(width) : page === 'replay' ? historyPage(width, id) : navigating && page === 'plan' ? planPage(width, render, id) : page === 'ride' ? ridePage(plain(id), width, render, a === 'profile' ? b : undefined) : page === 'climb' ? linkedClimb(width, id, a, b) : page === 'settings' ? settingsPage() : found[2](width)
  document.title = `${view.hero.querySelector('h1')!.textContent} | Develo`
  const menu = navigation(here), about = !['welcome', 'your-rides', 'settings', 'ride'].includes(page) && state.source.own && own.shown.length > 0
  const credit = about && garminLine(); if (credit) view.hero.querySelector('.wrap')?.append(h('p', { class: 'own-credit' }, credit))
  // The welcome page has the same choice in full.
  app.replaceChildren(headerOf(page !== 'welcome' && riderMenu(page, here), settingsWay(page), menu),
    h('main', {}, view.hero, h('div', { class: 'wrap body' }, about && h('p', { class: 'own-arriving', role: 'note' }, arriving()), about && ['now', 'workouts', 'plan', 'better'].includes(page) && !id && missing() && h('p', { class: 'own-missing', role: 'note' }, missing(), ' ', h('a', { href: '#/your-rides' }, 'Your rides')), ...view.body)), footerFor(page))
  // Small desktop windows may need to scroll the full list of pages.
  const current = menu.querySelector<HTMLElement>('[aria-current]')
  if (!phone.matches && current) menu.scrollLeft = current.offsetLeft - (menu.clientWidth - current.offsetWidth) / 2
}

// ---- the rider's own rides ----
/** Rides from `npm run local`, on the development page only. Rides kept in this browser come first, so that page then works like
 *  the public one, and these come back when nothing is kept. */
let fromComputer: Source | null = null
/** New rides are there that the pages do not show yet. */
let fresh = false
function install(show = false) { fresh = false; const s = ownSource(); setOwn(s ?? fromComputer, show) }

/** The choice of a rider follows at once on a page that stays as it is. A menu that has the focus is left alone. */
function newHeader(page: string) {
  const old = app.querySelector('header .rider'); if (old && !old.contains(document.activeElement)) old.replaceWith(riderMenu(page, page))
  app.querySelector<HTMLAnchorElement>('header .brand')!.href = state.source.own ? '#/now' : '#/welcome'
}

watchOwn(news => {
  if (opening) return
  const page = pageNow(), line = app.querySelector('.own-arriving'), now = arriving(); if (line && line.textContent !== now) line.textContent = now
  // Erased, here or in another tab. What is on screen is gone, so this does not wait.
  if (news === 'store' && !own.shown.length && sources[0]!.own) { const was = state.source.own; install(); if (page === 'settings' || page === 'your-rides') newHeader(page); else if (was) render() }
  if (news !== 'rides') return
  fresh = true
  if (page === 'your-rides') {
    install(!sources[0]!.own); newHeader(page)
  } else if (state.source.own && !LEFT_ALONE.includes(page)) whenQuiet(app, () => fresh && state.source.own && !LEFT_ALONE.includes(pageNow()), () => { install(); render() })
})

applyTheme()
let timer = 0, seen = innerWidth   // a phone's address bar changes only the height
addEventListener('resize', () => { if (innerWidth === seen) return; seen = innerWidth; clearTimeout(timer); timer = window.setTimeout(render, 150) })
addEventListener('hashchange', () => { render(true); scrollTo(0, 0) })

render()
if (import.meta.env.DEV) {
  const d = await localRides().catch(() => null)
  if (d) { const rides = withoutCopies(d.rides); fromComputer = makeSource({ id: 'own', label: 'Your rides', about: `There are ${d.rides.length.toLocaleString('en-US')} rides, up to ${day(d.today, true)}.`, estimate: d.ftp, today: d.today, own: true, meterFound: d.meterChanged, archive: d }, () => rides) }
}
// The answer of a sign-in is shown where the rider started it.
if (answer) history.replaceState(null, '', `${location.pathname}${location.search}#/your-rides`)
await openOwn(answer, rides => { opening = { rides }; waitingPage() })
opening = null
install(true)
if (!state.source.own) choose(pickedRider() ?? state.source)
render(true)
