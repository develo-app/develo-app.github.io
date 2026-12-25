// The tour: a small card that goes along the main pages and outlines one part at a time. It is offered once and never blocks the
// page. The card lives outside the page, so it stays when a page is drawn again, and the outline is then put back.
import './css/tour.css'
import { canConnect } from '../connect/connect.ts'
import { unread } from './demo-read.ts'
import { h } from './dom.ts'
import { keepTour, snapshot, tourMark } from './settings.ts'
import { loaded, state } from './state.ts'
import { offers, roadFor, stepBeside, stepOn, stepsFor, type Step } from './tour-steps.ts'

/** Something was kept here before this visit. Read before any page can write. */
const knew = Object.keys(snapshot()).length > 0
let known = knew, answered = false

/** The key of the step on screen, or null while there is no tour. */
let now: string | null = null, going: 1 | -1 = 1, page = '', rider = ''
/** Steps whose part turned out not to be on the page of this rider. */
const gone = new Set<string>()
let card: HTMLElement | null = null
/** The width of the window when a part was last outlined. */
let wide = 0

/** Until the rides of a made-up rider have been read, only the first steps are certain, and the number of steps is not shown. */
const steps = () => {
  const own = state.source.own, connect = canConnect()
  if (unread(state.source)) return stepsFor({ own, power: true, road: null, connect })
  const { rides, roads } = loaded()
  return stepsFor({ own, power: rides.some(r => r.facts), road: roadFor(roads), connect }).filter(v => !gone.has(v.key))
}
const countOf = (step: Step, all: Step[]) => unread(state.source) ? '' : `Step ${all.indexOf(step) + 1} of ${all.length}`
const still = () => matchMedia('(prefers-reduced-motion: reduce)').matches
export const tourHasFocus = () => !!card?.contains(document.activeElement)

// ---- the card ----
const title = h('h2', { id: 'tour-title' }), count = h('p', { class: 'tour-count' }), text = h('p', { id: 'tour-text' })
// Safari does not focus a button that is clicked, and the new page would then take the focus.
const back = h('button', { type: 'button', class: 'button quiet', click: () => { back.focus({ preventScroll: true }); move(-1) } }, 'Back')
const next = h('button', { type: 'button', class: 'button', click: () => { next.focus({ preventScroll: true }); if (paused) resume(); else move(1) } })
const close = h('button', { type: 'button', class: 'tour-close', 'aria-label': 'Close the tour', click: () => stopTour() }, h('span', { 'aria-hidden': 'true' }, '×'))
let paused = false

function put(el: HTMLElement | null) {
  if (card !== el) { card?.remove(); card = el; if (el) document.body.append(el) }
  measure()
}
/** Leaves room below the page, so that its end can be scrolled above the card. */
function measure() {
  const root = document.documentElement.style
  if (card) root.setProperty('--tour-room', `${innerHeight - card.offsetTop}px`); else root.removeProperty('--tour-room')
}
const tourCard = h('div', { class: 'tour', role: 'dialog', 'aria-labelledby': 'tour-title', 'aria-describedby': 'tour-text' },
  h('div', { role: 'status' }, h('div', { class: 'tour-head' }, count, title), text), h('div', { class: 'tour-buttons' }, back, next), close)

function write(step: Step, all: Step[]) {
  const i = all.indexOf(step); paused = false
  count.textContent = countOf(step, all); title.textContent = step.title; text.textContent = step.text
  if (!i && document.activeElement === back) next.focus({ preventScroll: true })
  back.hidden = !i; next.textContent = i === all.length - 1 ? 'Done' : 'Next'
  put(tourCard)
}
/** The visitor went to a page that has no step. The tour waits there. */
function pause(all: Step[]) {
  const step = all.find(v => v.key === now) ?? stepBeside(all, now!, 1) ?? all.at(-1)!
  unmark(); paused = true; now = step.key
  count.textContent = countOf(step, all); title.textContent = 'Tour paused'; text.textContent = `Look around this page. The tour goes on with ${step.title}.`
  if (document.activeElement === back) next.focus({ preventScroll: true })
  back.hidden = true; next.textContent = 'Go on'; put(tourCard)
}

// ---- the outlined part ----
let marked: HTMLElement[] = []
function unmark() { for (const el of marked) el.removeAttribute('data-tour'); marked = [] }
const EDGE = 14
const boxOf = (els: HTMLElement[]) => { const r = els.map(e => e.getBoundingClientRect()); return { top: Math.min(...r.map(v => v.top)), bottom: Math.max(...r.map(v => v.bottom)) } }
/** The room between the top of the window and the card. */
const room = () => (card?.offsetTop ?? innerHeight) - 2 * EDGE

/** Outlines the part of a step. False when it is not on the page. */
function mark(step: Step): boolean {
  const found = step.at.map(q => [...document.querySelectorAll<HTMLElement>(`#app :is(${q})`)].filter(e => e.getClientRects().length)).filter(v => v.length)
  unmark(); if (!found.length) return false
  wide = innerWidth
  const fits = (v: HTMLElement[]) => { const b = boxOf(v); return b.bottom - b.top <= room() }
  marked = found.find(fits) ?? found.at(-1)!
  for (const el of marked) el.setAttribute('data-tour', '')
  return true
}
/** Scrolls only when a part is hidden, by the edge of the window or by the card. */
function bringIntoView(smooth: boolean) {
  if (!marked.length) return
  const b = boxOf(marked), high = b.bottom - b.top, space = room()
  if (b.top >= EDGE && b.bottom <= EDGE + space) return
  scrollBy({ top: b.top - EDGE - Math.max(0, (space - high) / 2), behavior: smooth && !still() ? 'smooth' : 'instant' })
}

// ---- going along ----
function show(step: Step, fresh: boolean) {
  const all = steps(), it = all.find(v => v.key === step.key); if (!it) return
  now = it.key; write(it, all)
  if (!mark(it)) { gone.add(it.key); return move(going, true) }
  // After a change of page, the page itself is scrolled to its top first.
  if (fresh) requestAnimationFrame(() => bringIntoView(false)); else bringIntoView(true)
}
function open(step: Step) {
  now = step.key
  if (step.page === page) return show(step, false)
  write(step, steps()); unmark(); location.hash = step.to
}
function move(by: 1 | -1, missing = false) {
  if (now === null) return
  going = by; const all = steps(), to = stepBeside(all, now, by)
  if (to) open(to); else if (by > 0) stopTour(); else if (missing) { going = 1; const first = all[0]; if (first) open(first); else stopTour() }
}
function resume() { const step = steps().find(v => v.key === now); if (step) open(step); else stopTour() }

/** Starts the tour for the rider on screen. */
export function startTour() {
  answered = true; keepTour('done'); gone.clear(); going = 1; rider = state.source.id
  const first = steps()[0]!; open(first)
  next.focus({ preventScroll: true })
}
/** Ends the tour or takes the offer away. The keyboard goes on from the part that was outlined. */
export function stopTour() {
  if (!card) return
  const held = tourHasFocus(), at = marked[0] ?? document.querySelector<HTMLElement>('#app main h1')
  now = null; paused = false; unmark(); put(null)
  if (!held || !at) return
  if (at.tabIndex < 0 && !at.hasAttribute('tabindex')) { at.tabIndex = -1; at.addEventListener('blur', () => at.removeAttribute('tabindex'), { once: true }) }
  at.focus({ preventScroll: true })
}

// ---- the offer ----
const offer = h('section', { class: 'tour', 'aria-label': 'Tour' },
  h('p', { role: 'status' }, 'The tour shows where to find today’s ride, your fitness, the plan, and climbs.'),
  h('div', { class: 'tour-buttons' }, h('button', { type: 'button', class: 'button', click: () => startTour() }, 'Take a one-minute tour'), h('button', { type: 'button', class: 'button quiet', click: () => { answered = true; keepTour('done'); stopTour() } }, 'Skip')))
function offerOn(at: string) {
  // Another tab may have answered. Where nothing can be kept, an answer could not be kept either, so nothing is offered.
  const wanted = !answered && offers(tourMark(), known, at) && keepTour('open')
  put(wanted ? offer : null)
}

/** Once Develo has opened: `rides` is whether own rides were already here. */
export function tourKnows(rides: boolean) { known = knew || rides }

/** Called after a page was drawn. `fresh` is false when the same page was only drawn again. */
export function tourOn(at: string, fresh: boolean) {
  page = at
  if (now === null) return offerOn(at)
  if (rider !== state.source.id) { rider = state.source.id; gone.clear() }
  const all = steps(), step = stepOn(all, at, now)
  if (!step) return pause(all)
  if (fresh || paused || step.key !== now) return show(step, true)
  const turned = wide !== innerWidth; write(step, all); mark(step)
  if (turned) requestAnimationFrame(() => bringIntoView(false))
}

if (typeof document !== 'undefined') {
  // Some parts are drawn again on their own, for example after a day was selected.
  new MutationObserver(() => {
    if (now === null || paused || !marked.length || marked.every(e => e.isConnected)) return
    const step = steps().find(v => v.key === now); if (step?.page === page) mark(step)
  }).observe(document.getElementById('app')!, { childList: true, subtree: true })
  addEventListener('resize', () => { if (card) { measure(); if (now !== null && !paused) requestAnimationFrame(() => bringIntoView(false)) } })
  // Escape belongs first to whatever is open on the page, and to charts and fields, which use it themselves.
  document.addEventListener('keydown', e => {
    if (e.key !== 'Escape' || now === null) return
    const on = e.target as Element, inside = card?.contains(on)
    if (!inside && (document.querySelector('dialog[open], #explore[aria-expanded=true]') || on.closest('input, select, textarea, svg, .climb3d'))) return
    e.stopPropagation(); stopTour()
  }, true)
}
