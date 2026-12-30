import { climbHistory } from './progress-climbs.ts'
// Climbs, and one climb.
import { climbLink, resolvePair, resolveRoad, key } from './climb-links.ts'
import { climbSection } from '../calc/climb-section.ts'
import { climbSections } from '../calc/climb-splits.ts'
import type { Climb } from '../calc/climbs.ts'
import './css/climb-pacing.css'
import { beatableRoads, beatLink, beatTime, beatWhy, gainOf } from './beat.ts'
import { initialPace, pacingPanel, usableForPacing, type Scenario } from './climb-pacing.ts'
import { splits } from './climb-splits.ts'
import { along } from './climb3d-road.ts'
import { dash, gapLabel, percent } from './climb-dash.ts'
import { rememberReplay, replayFor } from './replay-settings.ts'
import { climbMap } from './climb-map.ts'
import { average, rise, shareClimb } from './climb-picture.ts'
import { shareIcon } from './share.ts'
import { posterLink } from './page-poster.ts'
import { canPoster, firstFor } from './poster/ride.ts'
import { landCredits, landLine, placeLine } from './climb-land.ts'
import { player, type Attempt as Played } from './climb-play.ts'
import { climb3d } from './climb3d.ts'
import { day } from '../words.ts'
import { h, s } from './dom.ts'
import { climbPlace, explorer, framed, gradeKey, gradesOf, outline, roadMap, smallestFrame, steepest, type Attempt } from './draw-climb.ts'
import { bpm, clock, daysBetween, distance, height, inUnits, measure, speed, watts } from './format.ts'
import type { Page } from './shared.ts'
import { figures, go, hero, note, part, pills, plural } from './shared.ts'
import { fastest, loaded, nameClimb, presentTime, state } from './state.ts'
import type { Road } from './state.ts'

type Time = Road['times'][number]
const long = (r: Road) => distance(r.climb.meters), gain = (r: Road) => r.climb.gain
const behind = (r: Road) => r.times[0]!.climb.secs / fastest(r).climb.secs - 1

export const titleOf = (r: Road) => r.name
function whereOf(r: Road): string {
  const t = r.times.at(-1)!, all = t.ride.climbs.filter(c => c.detail), i = all.indexOf(t.climb) + 1, g = gradesOf(r.climb), at = g.indexOf(Math.max(...g)) / (g.length - 1), steep = `steepest ${at < 0.25 ? 'near the start' : at > 0.75 ? 'near the top' : 'in the middle'}`
  return r.named || r.part ? `${r.where}, ${steep}` : r.indoor ? `${r.times.length > 1 ? 'Last ridden in' : 'In'} ${r.times[0]!.ride.name.trim()}, ${steep}` : `${all.length > 1 && i ? `Climb ${i} of ${all.length} on ` : ''}${day(t.ride.date, true)}, ${steep}`
}

/** Every time on one line, fastest at the left. */
function strip(r: Road) {
  const W = 300, best = fastest(r), last = r.times[0]!, most = Math.max(...r.times.map(t => t.climb.secs / best.climb.secs - 1), 0.1), X = (t: Time) => 9 + (t.climb.secs / best.climb.secs - 1) / most * (W - 18)
  return s('svg', { viewBox: `0 0 ${W} 20`, class: 'climbs-strip-dots', role: 'img', 'aria-label': 'Every time, fastest at the left' }, s('line', { x1: 2, x2: W - 2, y1: 10, y2: 10 }), ...r.times.map(t => s('circle', { cx: X(t), cy: 10, r: 4, class: 'other' })), s('circle', { cx: X(best), cy: 10, r: 6, class: 'best' }), last !== best ? s('circle', { cx: X(last), cy: 10, r: 6, class: 'last' }) : null)
}

export function climbCard(r: Road, wide = false, named?: () => void) {
  const best = fastest(r), last = r.times[0]!, again = r.times.length > 1, isBest = last === best, fresh = again && isBest && daysBetween(last.ride.date, state.source.today) <= 30, title = titleOf(r), ready = beatableRoads().get(r)
  const top = h('div', { class: 'climbs-name' }, h('a', { class: 'climbs-link', href: climbLink(r) }, title), state.source.own && !r.indoor && placeLine(r.climb), h('span', {}, whereOf(r)))
  const card = h('article', { class: `climbs-card${wide ? ' climbs-wide' : ''}` }, framed(r.climb), h('div', { class: 'climbs-text' }, h('div', { class: 'climbs-row' }, top, roadMap(r.climb, 64)?.svg),
    h('div', { class: 'climbs-facts' }, ...[[height(r.climb.gain), 'climbing'], [long(r), 'long'], [`${average(r).toFixed(1)}%`, 'average'], [`${Math.round(steepest(r.climb))}%`, 'steepest']].map(([v, k]) => h('span', {}, h('b', {}, v), k))),
    again && strip(r),
    h('div', { class: 'climbs-times' }, h('span', {}, h('b', {}, clock(best.climb.secs)), again ? ` best of ${r.times.length}` : `, ${day(last.ride.date, true)}`), fresh ? h('span', { class: 'climbs-fresh' }, `New best, ${day(last.ride.date)}`) : again && h('span', {}, isBest ? `Latest was best, ${day(last.ride.date, true)}` : `Latest ${clock(last.climb.secs - best.climb.secs)} slower, ${day(last.ride.date, true)}`)),
    ready && h('div', { class: 'climbs-ready' }, h('span', { class: 'climbs-fresh' }, 'Could be beaten'), ` ${beatTime(ready)}`),
    named && h('button', { type: 'button', class: `climbs-rename${r.named ? ' climbs-quiet' : ''}`, 'aria-label': `${r.named ? 'Rename' : 'Name'} ${title}`, click: () => { const f = namer(r, named, () => { f.replaceWith(top); card.querySelector<HTMLElement>('.climbs-rename')?.focus() }); top.replaceWith(f); f.querySelector('input')!.focus() } }, r.named ? 'Rename' : 'Name this climb')))
  return card
}

function namer(r: Road, done: () => void, cancel: () => void) {
  const id = `climbs-name-${r.id}`, input = h('input', { id, type: 'text', maxlength: 60, value: r.named ? r.name : '', placeholder: 'For example, the road name', autocomplete: 'off' })
  return h('form', { class: 'climbs-namer', submit: (e: Event) => { e.preventDefault(); nameClimb(r, input.value); done() }, keydown: (e: KeyboardEvent) => { if (e.key === 'Escape') cancel() } }, h('label', { for: id }, 'Name'), input, h('button', { type: 'submit', class: 'button' }, 'Save'), h('button', { type: 'button', class: 'climbs-cancel', click: cancel }, 'Cancel'), note('Names are kept in this browser. An empty name brings back the original.'))
}

// The choices on the Climbs page stay while the same rider is on screen.
type Where = 'all' | 'in' | 'out'; type Often = 'any' | 'again' | 'once'; type Sort = 'gain' | 'steep' | 'long' | 'often' | 'recent' | 'close' | 'beat'
/** Stops of the range of elevation gain. Each has about the same height in both units, so a chosen range means the same after the units change. */
const IN_FEET = [0, 150, 200, 250, 300, 400, 500, 750, 1000, 1500, 2000, 3000, 5000], IN_METERS = [0, 50, 60, 75, 90, 120, 150, 225, 300, 450, 600, 900, 1500], TOP = IN_FEET.length - 1, START = { where: 'all' as Where, lo: 0, hi: TOP, often: 'any' as Often, words: '' }
const SORTS: Record<Sort, [string, (a: Road, b: Road) => number]> = {
  gain: ['Most climbing', (a, b) => gain(b) - gain(a)], steep: ['Steepest average', (a, b) => average(b) - average(a)], long: ['Longest', (a, b) => b.climb.meters - a.climb.meters], often: ['Most times ridden', (a, b) => b.times.length - a.times.length || gain(b) - gain(a)],
  recent: ['Most recent', (a, b) => b.times[0]!.ride.date.localeCompare(a.times[0]!.ride.date) || gain(b) - gain(a)], close: ['Latest closest to best', (a, b) => Number(a.times.length < 2) - Number(b.times.length < 2) || behind(a) - behind(b) || gain(b) - gain(a)],
  beat: ['Could be beaten now', (a, b) => { const all = beatableRoads(), v = (r: Road) => { const x = all.get(r); return x ? gainOf(x) : -1 }; return v(b) - v(a) || gain(b) - gain(a) }],
}
const SOME = 24
/** The named climb that this one is the first part of. */
const wholeOf = (r: Road) => r.part ? loaded().roads.find(v => v.named && v.indoor === r.indoor && r.name === `First part of ${v.name}`) : undefined

let pick = { ...START, source: null as unknown, sort: 'gain' as Sort, all: false }, came = '', spot = -1
addEventListener('hashchange', e => { came = new URL(e.oldURL).hash })

/** `first` is the order that a link asked for. */
export function climbsPage(width: number, render: () => void, first = ''): Page {
  const u = measure(), STOPS = inUnits(IN_FEET, IN_METERS), least = `${inUnits(200, 60)} ${u.upLong}`, { roads } = loaded(); if (pick.source !== state.source) { pick = { ...START, source: state.source, sort: 'gain', all: false }; spot = -1 }
  if (first === 'beat') Object.assign(pick, START, { sort: 'beat', all: false })
  if (!roads.length) return { hero: hero('ink', h('h1', {}, 'Climbs'), h('p', { class: 'lead' }, `No climbs of 5 minutes or ${least} have been found yet.`)), body: [h('p', {}, h('a', { class: 'button', href: go('any-climb') }, 'How fast would you ride Alpe d’Huez?'))] }
  if (spot >= 0 && came.startsWith('#/climb/')) { const y = spot; queueMicrotask(() => scrollTo(0, y)) }
  spot = -1
  const inside = roads.filter(r => r.indoor).length, big = [...roads].sort(SORTS.gain[1])[0]!, cards = new Map<Road, HTMLElement>(), text = new Map(roads.map(r => [r, [titleOf(r), r.where, ...r.times.map(t => t.ride.name)].join(' ').toLowerCase()]))
  const card = (r: Road) => { let c = cards.get(r); if (!c) { c = climbCard(r, false, render); c.querySelector('a')!.addEventListener('click', () => { spot = scrollY }); cards.set(r, c) } return c }
  const matches = () => { const words = pick.words.toLowerCase().split(/\s+/).filter(Boolean); return roads.filter(r => (pick.where === 'all' || r.indoor === (pick.where === 'in')) && (pick.often === 'any' || r.times.length > 1 === (pick.often === 'again')) && (!pick.lo || Math.round(gain(r) * u.high) >= STOPS[pick.lo]!) && (pick.hi === TOP || Math.round(gain(r) * u.high) <= STOPS[pick.hi]!) && words.every(w => text.get(r)!.includes(w))).sort(SORTS[pick.sort][1]) }

  const top = h('div', { class: 'climbs-range' }), grid = h('div', { class: 'climbs-grid' }), count = h('b', { role: 'status' }), more = h('p', {}), reset = h('button', { type: 'button', class: 'button quiet', click: () => { Object.assign(pick, START, { all: false }); search.value = ''; lo.value = '0'; hi.value = String(TOP); update(); search.focus() } }, 'Reset filters'), places = h('div', {}), often = h('div', {}), amount = h('output', {}), track = h('div', { class: 'climbs-track' })
  const search = h('input', { id: 'climbs-search', type: 'search', value: pick.words, placeholder: 'Climb, ride, or world', autocomplete: 'off', input: () => { pick.words = search.value; update() } })
  const ends = (name: string, value: number) => h('input', { type: 'range', min: 0, max: TOP, step: 1, value, 'aria-label': name }), lo = ends('Minimum elevation gain', pick.lo), hi = ends('Maximum elevation gain', pick.hi), slide = () => { pick.lo = +lo.value; pick.hi = +hi.value; update() }
  lo.addEventListener('input', () => { if (+lo.value >= +hi.value) lo.value = String(+hi.value - 1); slide() }); hi.addEventListener('input', () => { if (+hi.value <= +lo.value) hi.value = String(+lo.value + 1); slide() })
  const sort = h('select', { id: 'climbs-sort', change: () => { pick.sort = sort.value as Sort; update() } }, ...Object.entries(SORTS).filter(([k]) => k !== 'beat' || beatableRoads().size > 0 || pick.sort === 'beat').map(([k, v]) => h('option', { value: k, selected: k === pick.sort }, v[0])))
  // The buttons are made once and only marked again, so the keyboard stays where it was.
  const group = <K extends string>(box: HTMLElement, label: string, all: [K, string][], now: () => K, set: (k: K) => void) => { box.append(pills(label, now(), all, k => { set(k); update() })); const b = [...box.querySelectorAll('button')]; return () => b.forEach((el, i) => el.setAttribute('aria-pressed', String(all[i]![0] === now()))) }
  const marks = [group<Where>(places, 'Where', [['all', `All ${roads.length}`], ['in', `Indoors ${inside}`], ['out', `Outdoors ${roads.length - inside}`]], () => pick.where, k => { pick.where = k }), group<Often>(often, 'How often', [['any', 'Any'], ['again', 'Repeated'], ['once', 'Once']], () => pick.often, k => { pick.often = k })]

  function update() {
    const found = matches(), changed = pick.where !== START.where || pick.lo !== 0 || pick.hi !== TOP || pick.often !== 'any' || pick.words.trim() !== '', shown = pick.all ? found : found.slice(0, SOME)
    marks.forEach(f => f()); reset.hidden = !changed; count.textContent = changed ? `${found.length} of ${plural(roads.length, 'climb')}` : plural(roads.length, 'climb')
    const from = pick.lo ? `${STOPS[pick.lo]!.toLocaleString('en-US')} ${u.up}` : '', to = pick.hi < TOP ? `${STOPS[pick.hi]!.toLocaleString('en-US')} ${u.up}` : ''
    amount.textContent = from && to ? `${from} to ${to}` : from ? `${from} or more` : to ? `Up to ${to}` : 'Any'
    lo.setAttribute('aria-valuetext', from || 'No minimum'); hi.setAttribute('aria-valuetext', to || 'No maximum'); track.style.setProperty('--from', String(pick.lo / TOP)); track.style.setProperty('--to', String(pick.hi / TOP)); lo.style.zIndex = pick.lo > TOP / 2 ? '2' : '1'
    top.replaceChildren(...skyline(found, width))
    grid.replaceChildren(...found.length ? shown.map(card) : [h('p', {}, 'No climbs match. A wider range of elevation gain or a shorter search may help.')])
    more.replaceChildren(...found.length > shown.length ? [h('button', { type: 'button', class: 'button quiet', click: () => { const next = found[SOME]!; pick.all = true; update(); card(next).querySelector('a')!.focus({ preventScroll: true }) } }, `Show all ${found.length}`)] : [])
  }
  const field = (label: string, id: string, ...kids: Node[]) => h('div', { class: 'climbs-field' }, id ? h('label', { for: id }, label) : h('span', {}, label), ...kids)
  track.append(lo, hi); const page: Page = { hero: hero('ink climbs-band', h('h1', {}, 'Climbs'), h('p', { class: 'lead' }, 'Your biggest climb is ', h('a', { href: climbLink(big) }, titleOf(big)), `, ${Math.round(gain(big) * u.high).toLocaleString('en-US')} ${u.upLong} of climbing.`), h('p', { class: 'climbs-to-poster' }, h('a', { class: 'button', href: go('any-climb') }, 'How fast would you ride Alpe d’Huez?'), state.source.own && (firstFor(roads) || roads.some(r => !r.indoor)) && h('a', { class: 'button quiet', href: go('poster') }, 'Make a poster'))), body: [places,
    h('div', { class: 'climbs-filters', role: 'group', 'aria-label': 'Filters' }, field('Search', 'climbs-search', search), h('div', { class: 'climbs-field climbs-gain' }, h('span', {}, 'Elevation gain: ', amount), track), field('Times ridden', '', often), field('Sort by', 'climbs-sort', sort)),
    top, h('div', { class: 'climbs-count' }, count, reset, gradeKey()), grid, more, note(`Climbs that took 5 minutes or longer, or that rise ${least} or more, are listed here. The lines behind each profile mark the height in ${u.upLong}. A longer climb fills more of the width, and climbs under ${smallestFrame()} all share one scale.`), ...landCredits()] }
  update(); return page
}

/** The biggest climbs side by side, as many as fit, all on one scale. */
function skyline(all: Road[], width: number): HTMLElement[] {
  const found = all.filter(r => { const w = wholeOf(r); return !w || !all.includes(w) })   // the first part of a climb that is here already would only repeat it
  const least = width < 560 ? 92 : 118, gap = 14, many = Math.min(found.length, Math.floor((width + gap) / (least + gap)), 6), row = [...found].sort(SORTS.gain[1]).slice(0, many); if (!row.length) return [h('p', { class: 'climbs-none' }, 'No climbs match.')]
  let a = 0, b = 1; for (let i = 0; i < 40; i++) { const k = (a + b) / 2; if (row.reduce((t, r) => t + Math.max(least, r.climb.meters * k), gap * (many - 1)) > width) b = k; else a = k }
  const high = width < 560 ? 110 : 150, tall = Math.max(...row.map(r => { const y = r.climb.detail!.meters; return Math.max(...y) - Math.min(...y) }), 60), up = (high - 4) / tall
  return [h('h2', { class: 'climbs-kicker' }, many === 1 ? 'The climb that matches' : `The ${many} biggest${found.length > many ? '' : ' of these'}, drawn to the same scale`), h('div', { class: 'climbs-skyline' }, ...row.map(r => h('a', { href: climbLink(r), style: `width:${Math.max(least, r.climb.meters * a).toFixed(1)}px` }, outline(r.climb, Math.max(2, r.climb.meters * a), up, high), h('b', {}, titleOf(r)), h('span', {}, `${height(r.climb.gain)}, ${long(r)}`))))]
}

// A resize rebuilds the page. Keep the active section and scenario for that render only.
interface OpenView {
  rider: string; road: string; a: string; b: string; section: number | null; pace: Scenario | null; at: number
}
let currentView: OpenView | undefined
if (typeof window !== 'undefined') window.addEventListener('hashchange', () => { currentView = undefined })
function openView(rider: string, road: string, a: string, b: string): OpenView {
  const existing = currentView
  if (existing && existing.rider === rider && existing.road === road && existing.a === a && existing.b === b) return existing
  return currentView = { rider, road, a, b, section: null, pace: null, at: 0 }
}

export function climbPage(id: string, width: number, render: () => void, first = '', second = ''): Page {
  const r = resolveRoad(loaded().roads, id), back = h('a', { class: 'back', href: go('climbs') }, 'All climbs')
  if (!r) return { hero: hero('ink', back, h('h1', {}, 'Climb not found'), h('p', { class: 'lead' }, 'It may belong to a different rider.')), body: [] }
  const rider = state.source.id, saved = replayFor(rider, r.id, r.times.map(key), presentTime)
  const pair = first || second ? resolvePair(r, first, second) : resolvePair(r, saved.a, saved.b)
  const a = key(pair.a), b = pair.b ? key(pair.b) : ''
  const replay = { ...saved, road: r.id, a, b, at: saved.a === a && saved.b === b ? saved.at : null }
  const duel = { a, b, fast: false, all: false }
  const c = r.climb, best = fastest(r), last = r.times[0]!, again = r.times.length > 1
  const ranked = [...r.times].sort((a, b) => a.climb.secs - b.climb.secs), find = (k: string) => r.times.find(t => key(t) === k)
  const g = gradesOf(c)
  const date = (t: Time) => day(t.ride.date, true), full = (t: Time) => `${t === best && again ? t === last ? 'Best and latest, ' : 'Best, ' : t === last && again ? 'Latest, ' : ''}${date(t)}`
  const short = (t: Time) => t === best && again ? 'Best' : t === last && again ? 'Latest' : day(t.ride.date)
  const whole = wholeOf(r)
  const title = h('div', { class: 'climbs-title' }), heading = h('h1', { class: titleOf(r).length > 32 ? 'climbs-long' : '' }, titleOf(r)), rename = h('button', { type: 'button', class: 'climbs-rename', click: () => { const f = namer(r, render, () => { title.replaceChildren(heading, rename); rename.focus() }); title.replaceChildren(heading, f); f.querySelector('input')!.focus() } }, r.named ? 'Rename' : 'Name this climb'); title.append(heading, rename)
  // The roads of Zwift lie somewhere else than their positions say, and the made-up riders ride made-up roads.
  const real = state.source.own && !r.indoor && (c.detail?.road.length ?? 0) >= 20, land = real ? landLine(c, r.named, name => { nameClimb(r, name); render() }, render) : null
  const wide = width > 820, side = wide ? Math.max(316, Math.round(width * .31)) : width
  const split = h('div'), list = h('div'), chartBox = h('div', { class: 'climbs-chart' }), gains = h('div', { class: 'replay-splits' })
  const readout = h('div', { class: 'climbs-readout' }), picture = h('div', { class: 'climbs-picture' })
  const panel = h('section', { class: 'climb-replay', style: `--side:${side}px`, 'aria-label': 'Climb replay' }, picture, readout)
  const analysis = h('div', { class: 'replay-analysis' }, chartBox, gains)
  const place = climbPlace(replay.at ?? (g.indexOf(Math.max(...g)) + .5) / g.length)
  const warning = h('p', { class: 'note replay-storage', role: 'status' })
  const save = () => {
    if (!rememberReplay(rider, replay) && !warning.textContent) warning.textContent = 'This browser could not save the replay position. The page link still opens the selected rides.'
  }
  // Keep the recorded comparison intact while a scenario or a short section occupies the player.
  const view = openView(rider, r.id, a, b), ready = beatableRoads().get(r)
  if (first === 'beat' && ready) view.pace = { ...initialPace(ready.best), values: { watts: ready.more } }
  const focus = h('div', { class: 'replay-focus' })
  const top = () => {
    const el = view.section === null ? picture : focus
    el.scrollIntoView({ block: 'start', behavior: 'instant' })
    picture.querySelector<HTMLElement>('.replay-transport button')?.focus({ preventScroll: true })
  }
  let stops: (() => void)[] = [], close = () => {}, noGL = false

  function show(start = false) {
    stops.forEach(stop => stop()); stops = []
    const a = find(duel.a)!, b = find(duel.b), tries = b ? [a, b] : [a]
    const css = (t: Time): Attempt['css'] => t === best ? 'gold' : t === a && b !== best ? 'plain' : 'easy'
    const caption = (t: Time) => b && short(a) === short(b) ? (t === a ? 'Ride A' : 'Ride B') : short(t)
    const change = replay.a !== duel.a || replay.b !== duel.b
    if (change) {
      replay.a = duel.a; replay.b = duel.b; replay.at = place.get()
      view.a = duel.a; view.b = duel.b; view.pace = null; view.section = null
    }
    if (change || first || second || saved.a || id !== r!.id) {
      const path = climbLink(r!, a, b)
      if (location.hash !== path) history.replaceState(history.state, '', path)
      save()
    }
    const defaultRide = tries.find(usableForPacing) ?? tries.find(t => t.ride.facts) ?? a
    const choice = view.pace, source = (choice && find(choice.source)) || a
    const update = (selector: string) => {
      show()
      readout.querySelector<HTMLElement>(selector)?.focus({ preventScroll: true })
    }
    const restart = () => { top(); play.seekTime(0); play.play() }
    const pacing = choice && pacingPanel({ times: r!.times, source, best, choice, label: full, change: update,
      pause: () => play.pause(), race: restart, jump: v => play.hand(v) })
    const virtual = pacing?.result.ok ? pacing.result.climb : null
    const reference = pacing?.result.ok ? pacing.result.reference : source.climb
    const all: Played[] = choice
      ? [{ climb: reference, name: 'Recorded', css: source === best ? 'gold' : 'plain', fine: source.ride.facts ? undefined : null }]
      : tries.map(t => ({ climb: t.climb, fine: t.ride.facts ? t.ride.facts.trace.fine : null, name: caption(t), css: css(t) }))
    if (virtual) all.push({ climb: virtual, name: 'Virtual', css: 'easy' })
    const sections = climbSections(reference, (all[1] ?? all[0])!.climb.detail!.secs.length - 1)
    const otherSections = all[1] ? climbSections(all[1].climb, sections.length) : sections
    const playable = (i: number) => (sections[i]?.first ?? 0) > 0 && (otherSections[i]?.first ?? 0) > 0
    const index = view.section, section = index === null ? undefined : sections[index]
    const cut = (climb: Climb) => section ? climbSection(climb, section.from, section.to) : climb
    const runs = section ? all.map(t => ({ ...t, climb: cut(t.climb) })) : all
    const course = choice ? source.climb : c
    const current = cut(course), grades = gradesOf(current)
    const options = { road: current, replay, save, section: !!section, pacing: !!choice, real }
    const position = section ? climbPlace(0) : choice ? climbPlace(view.at) : place
    const idParts = [rider, r!.id, duel.a, duel.b, index, choice?.source, choice?.mode, pacing?.value]
    const play = player(runs, position.get(), { id: JSON.stringify(idParts), speed: replay.speed,
      resume: !!section || !!choice || replay.at !== null })
    let own = true, wrote = 0
    stops.push(position.listen(share => { if (!own) play.seek(share) }))
    play.tell = share => { own = true; position.set(share); own = false }
    play.tell(play.place); position.moving = () => play.playing; position.pause = () => play.pause()
    play.onchange = () => {
      if (section || !play.playing && !play.chosen) return
      if (choice) { view.at = play.place; return }
      replay.at = play.place
      if (play.playing && performance.now() - wrote < 700) return
      wrote = performance.now(); save()
    }
    const openSection = (i: number | null, run = false) => {
      if (i !== null && !playable(i)) return
      if (i === index && run) { restart(); return }
      view.section = i
      show(run)
    }
    focus.replaceChildren()
    if (section && index !== null) {
      const digits = course.meters * (section.to - section.from) < 300 ? 2 : 1
      const extent = `${(course.meters * section.from / measure().per).toFixed(digits)} to ${distance(course.meters * section.to, digits)}`
      const previous = playable(index - 1), next = playable(index + 1)
      const step = (forward: boolean) => {
        openSection(index + (forward ? 1 : -1))
        const buttons = focus.querySelectorAll('button')
        const wanted = buttons[forward ? 1 : 0]!
        const button = wanted.disabled ? buttons[forward ? 0 : 1]! : wanted
        button.focus({ preventScroll: true })
      }
      focus.append(h('div', {}, h('strong', {}, `Section ${index + 1} of ${sections.length}`), h('span', {}, extent)),
        h('div', {},
          h('button', { type: 'button', 'aria-label': 'Previous section', disabled: !previous, click: () => step(false) }, '←'),
          h('button', { type: 'button', 'aria-label': 'Next section', disabled: !next, click: () => step(true) }, '→'),
          h('button', { type: 'button', click: () => { openSection(null); top() } }, 'Whole climb')))
    }
    const select = (t: Time, i: number) => {
      const other = tries[1 - i]
      if (!other) return h('a', { href: go('ride/' + encodeURIComponent(t.ride.id)) }, `${clock(t.climb.secs)} · ${date(t)}`)
      return h('select', { 'aria-label': i ? 'Compared with' : 'Attempt', change: (e: Event) => {
        duel[i ? 'b' : 'a'] = (e.target as HTMLSelectElement).value
        show(); readout.querySelectorAll('select')[i]?.focus({ preventScroll: true })
      } }, ...r!.times.filter(v => v !== other).map(v => h('option', { value: key(v), selected: v === t }, `${clock(v.climb.secs)} · ${full(v)}`)))
    }
    const cell = (name: string) => {
      const v = h('b')
      return { v, el: h('div', {}, v, h('span', {}, name)) }
    }
    const far = cell(section ? 'into section' : 'from start'), grade = cell('gradient'), up = cell(section ? 'height change' : 'above start')
    const off = h('strong'), gap = h('div', { class: 'replay-gap' }, off)
    const swap = h('button', { type: 'button', class: 'replay-swap', click: () => {
      duel.a = key(b!); duel.b = key(a); update('.replay-swap')
    } }, 'Swap rides')
    const defaults = resolvePair(r!)
    const reset = b && (a !== defaults.a || b !== defaults.b) && h('button', { type: 'button', class: 'replay-swap', click: () => {
      duel.a = key(defaults.a); duel.b = key(defaults.b!); update('select')
    } }, last === best ? 'Compare your two fastest rides' : 'Compare your best and latest')
    const modes = pills<'recorded' | 'pacing'>('Replay comparison', choice ? 'pacing' : 'recorded',
      [['recorded', b ? 'Compare rides' : 'Your ride'], ['pacing', 'Try pacing']], mode => {
        if (!!choice === (mode === 'pacing')) return
        const selected = play.effort && tries[play.effort.rider]
        view.pace = mode === 'pacing' ? initialPace(selected ?? defaultRide) : null
        view.at = 0
        update('.pills [aria-pressed=true]')
        if (!wide) readout.scrollIntoView({ block: 'nearest' })
      })
    const heading = h('div', { class: 'replay-heading' }, modes,
      choice ? h('button', { type: 'button', class: 'replay-swap', click: () => {
        play.seekTime(0); view.pace = initialPace(source); view.at = 0; update('.replay-swap')
      } }, 'Reset') : b && swap)
    const rows = runs.map((run, i) => {
      const power = cell('power'), heart = cell('heart rate'), time = cell('elapsed')
      return { power, heart, time, el: h('div', { class: 'climbs-try' },
        h('div', { class: 'climbs-who' }, h('i', { class: `climbs-swatch ${run.css}` }),
          section ? `${run.name} · ${clock(run.climb.secs)}` : !choice && select(tries[i]!, i)),
        h('div', { class: 'climbs-cells' }, power.el, heart.el, time.el)) }
    })
    readout.classList.toggle('pacing-open', !!pacing && !section)
    if (pacing && !section) readout.replaceChildren(heading, pacing.el, warning)
    else readout.replaceChildren(section ? h('div', { class: 'replay-heading' }, h('h2', {}, 'Section replay')) : heading,
      h('div', { class: 'climbs-cells climbs-here' }, far.el, grade.el, up.el), ...rows.map(v => v.el), gap,
      h('p', { class: 'note replay-help' }, section
        ? play.duo ? 'Both clocks start at the beginning of the section. The gap shows only the time gained or lost here.' : 'Time and distance start at the beginning of this section.'
        : b ? 'The replay follows both rides at the same elapsed time. These numbers compare them at the same point on the road.' : 'Select a point on the climb to see your power and heart rate there.'),
      ...(!section && reset ? [reset] : []), warning)
    // Repeat the values next to the graphs, which can be a screen below the scene.
    const point = h('b'), selected = runs.map(() => h('span'))
    const values = h('div', { class: 'replay-values' }, point,
      ...runs.map((run, i) => h('div', {}, h('i', { class: `climbs-swatch ${run.css}` }), h('b', {}, run.name), selected[i]!)))
    const put = (el: HTMLElement, text: string) => { if (el.textContent !== text) el.textContent = text }
    const moved = (v: number) => {
      put(far.v, distance(current.meters * v, 2)); put(grade.v, percent(grades[Math.min(grades.length - 1, Math.floor(v * grades.length))]!))
      put(up.v, height(along(current.detail!.meters, v) - current.detail!.meters[0]!))
      if (play.duo) {
        const d = Math.round(play.timeAt(1, v) - play.timeAt(0, v))
        const name = source === best ? 'Your best' : source === last ? 'Your latest ride' : runs[0]!.name
        const diff = virtual ? -d : d
        put(off, diff ? `${virtual ? 'Virtual ride' : name} is ${gapLabel(diff)} ${diff > 0 ? 'ahead' : 'behind'}` : 'Both rides are level')
      } else {
        const sole = runs[0]!.climb
        put(off, `${clock(sole.secs)} total · ${speed(sole.meters / measure().per / (sole.secs / 3600))} average`)
      }
      put(point, [far.v.textContent, grade.v.textContent, play.duo ? off.textContent : up.v.textContent].join(' · '))
      rows.forEach((row, i) => {
        const d = runs[i]!.climb.detail!, w = along(d.watts, v), hr = along(d.hr, v)
        put(row.power.v, Number.isFinite(w) ? watts(w) : 'None')
        put(row.heart.v, Number.isFinite(hr) ? bpm(hr) : 'None')
        put(row.time.v, clock(play.timeAt(i, v)))
        put(selected[i]!, [row.power.v.textContent, !(virtual && i) && row.heart.v.textContent, row.time.v.textContent].filter(Boolean).join(' · '))
      })
    }
    const chartWidth = wide ? Math.round((width - 36) * .56) : width
    const chart = explorer(current, runs.map((run, i) => ({ short: run.name,
      full: virtual && i ? 'the virtual ride' : date(i ? b! : source), virtual: !!virtual && i === 1, css: run.css, climb: run.climb, fine: run.fine })), chartWidth, position, !!section)
    stops.push(chart.stop, position.listen(moved))
    if (pacing && !section) stops.push(position.listen(pacing.impact.mark))
    chartBox.replaceChildren(h('h2', {}, section ? 'Along this section' : 'Along the climb'), values, chart.el, gradeKey())
    const selection = section ? climbPlace((section.from + section.to) / 2) : position
    const bars = splits(reference, all[1]?.climb, all[0]!.name, all[1]?.name ?? '', { ...selection,
      set: v => {
        if (!section) { play.hand(v); return }
        openSection(Math.floor(v * sections.length))
        gains.querySelector<HTMLElement>('button[aria-current]')?.focus({ preventScroll: true })
      },
    }, course.meters, { simulated: !!virtual, replay: from => openSection(Math.round(from * sections.length), true) })
    stops.push(bars.stop)
    gains.replaceChildren(bars)
    split.replaceChildren(!choice && b ? apart(a, b, full, caption) : quarters(source)); attempts()

    const impact = pacing && !section ? [pacing.impact.el] : []
    function road() {
      close()
      const big = replay.large, w = wide && !big ? width - side - 26 : width
      const preferred = big ? Math.min(630, Math.max(380, Math.round(width * .48))) : wide ? 385 : Math.max(280, Math.min(365, Math.round(width * .75)))
      // Keep the replay and its power chart together on shorter screens.
      const hgt = Math.min(preferred, Math.max(big ? 380 : 280, innerHeight - (big ? 285 : 440)))
      panel.classList.toggle('expanded', big)
      const space = replay.view === 'space' && !noGL && climb3d(runs, titleOf(r!), w, play, options)
      const unavailable = !space && replay.view === 'space'
      const above = space ? null : climbMap(runs, play, w, hgt, big, options)
      const tools = h('div', { class: 'climbs-tools' })
      if (space) {
        space.resize(w, hgt, big)
        space.unavailable = () => { if (space.isConnected) { noGL = true; road() } }
        close = () => space.dispose()
      } else if (above) close = above.stop
      else {
        // Recordings without a GPS track still have a distance profile.
        const ui = dash(runs, play, () => play.playing ? play.pause() : play.play(), v => play.hand(v), options)
        const screen = { change: ui.update, draw: () => {} }
        play.show(screen); ui.update(); close = () => play.leave(screen)
        picture.replaceChildren(h('div', { class: 'climb3d' }, h('p', { class: 'note' }, 'This climb has no route map. Play the recorded profile below.'), ui.transport), ...impact)
        return
      }
      const expand = h('button', { type: 'button', class: 'climbs-enlarge', click: () => {
        replay.large = !big; save(); road()
        picture.querySelector<HTMLElement>('.climbs-enlarge:not(.climbs-send)')?.focus({ preventScroll: true })
      } }, big ? 'Smaller' : 'Enlarge')
      const toggle = pills<'space' | 'above'>('Picture of the road', space ? 'space' : 'above', [['space', '3D'], ['above', 'Map']], k => {
        if (k === replay.view) return
        replay.view = k; save(); road()
        picture.querySelector<HTMLElement>('.pills [aria-pressed=true]')?.focus({ preventScroll: true })
      })
      const send = h('button', { type: 'button', class: 'climbs-enlarge climbs-send', 'aria-label': 'Share', click: () => shareClimb(r!, find(duel.a)!) }, shareIcon(), h('span', {}, 'Share')), poster = state.source.own && canPoster(r!) && h('a', { class: 'climbs-enlarge climbs-poster', href: posterLink(r!, find(duel.a)!) }, 'Make a poster')
      tools.append(unavailable ? h('span', { class: 'note' }, 'Map view · 3D unavailable') : toggle, ...(space ? space.tools : []), ...(poster ? [poster] : []), send, expand)
      picture.replaceChildren(...(land ? [land] : []), tools, h('div', { class: 'climbs-space' }, space || above!.el), ...(land ? landCredits() : []), ...impact)
    }
    road()
    if (start) restart()
  }

  function attempts() {
    if (!again) return
    const rows = duel.fast ? ranked : r!.times, some = duel.all ? rows : rows.slice(0, 12)
    list.replaceChildren(...[pills('Order', duel.fast ? 'fast' : 'new', [['new', 'Newest first'], ['fast', 'Fastest first']], k => { duel.fast = k === 'fast'; attempts(); list.querySelectorAll('button')[k === 'fast' ? 1 : 0]!.focus() }), h('table', { class: 'climbs-table' }, h('thead', {}, h('tr', {}, ...['Ride', 'Time', 'Power', ''].map(v => h('th', { scope: 'col' }, v || h('span', { class: 'hide' }, 'Compare'))))), h('tbody', {}, ...some.map(t => { const off = t.climb.secs - best.climb.secs, on = view.pace ? key(t) === view.pace.source : key(t) === duel.a || key(t) === duel.b
      return h('tr', {}, h('td', {}, h('a', { href: go(`ride/${t.ride.id}`) }, t.ride.name), h('span', { class: 'sub' }, date(t))), h('td', {}, h('b', { class: t === best ? 'climbs-best' : '' }, clock(t.climb.secs)), h('span', { class: 'sub' }, t === best ? 'Your best' : off === 0 ? 'Same as your best' : `${clock(off)} slower`)), h('td', {}, Number.isFinite(t.climb.watts) ? watts(t.climb.watts) : 'No power', h('span', { class: 'sub' }, Number.isFinite(t.climb.hr) ? bpm(t.climb.hr) : 'No heart rate')),
        h('td', {}, on ? h('span', { class: 'climbs-on' }, 'Shown above') : h('button', { type: 'button', class: 'climbs-rename', 'aria-label': `Compare ${date(t)}, ${clock(t.climb.secs)}${t === best ? '' : ', with your best'}`, click: () => { view.pace = null; view.section = null; duel.a = key(best); if (t !== best) duel.b = key(t); else if (duel.b === duel.a) duel.b = key(ranked[1]!); show(); scrollTo({ top: 0, behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' }); readout.querySelector<HTMLElement>('select')!.focus({ preventScroll: true }) } }, 'Compare'))) }))),
      rows.length > some.length && h('button', { type: 'button', class: 'button quiet', click: () => { duel.all = true; attempts() } }, `Show all ${rows.length}`)].filter(v => v) as Node[])
  }
  show()
  const dw = Math.round(best.climb.watts - last.climb.watts)
  return { hero: hero('ink climbs-band climbs-one', h('p', { class: 'climbs-where' }, back, h('span', {}, whereOf(r)), h('a', { href: go(`plan/climb/${encodeURIComponent(r.id)}`) }, 'Plan for this climb'), whole && h('a', { href: climbLink(whole) }, `Whole climb: ${whole.name}`)), h('div', { class: 'climbs-head' }, title, figures([long(r), 'long'], [height(c.gain - rise(r) > 15 ? c.gain : rise(r)), c.gain - rise(r) > 15 ? 'climbing' : 'start to top'], ...(c.gain - rise(r) > 15 ? [[height(rise(r)), 'start to top'] as [string, string]] : []), [`${average(r).toFixed(1)}%`, 'average'], [percent(steepest(c)), 'steepest'], [clock(best.climb.secs), again ? 'your best' : 'your time'], ...(again ? [[String(r.times.length), 'times'] as [string, string]] : [])))), body: [ready && !view.pace && h('p', { class: 'climbs-beat' }, h('b', {}, `You could beat your best now: ${beatTime(ready)}. `), beatWhy(ready), ' ', h('a', { href: beatLink(r) }, 'Try it in pacing')), focus, panel, analysis,
    again ? h('div', { class: 'climbs-two' }, climbHistory(r), split) : split,
    again && part('Every attempt', h('p', {}, last === best ? 'Your latest time is your best.' : `Your latest was ${clock(last.climb.secs - best.climb.secs)} slower than your best. ${!Number.isFinite(dw) ? '' : !dw ? 'Average power was the same.' : `It averaged ${Math.abs(dw)} W ${dw > 0 ? 'less' : 'more'}.`}`),
      c.detail!.road.length > 0 && note('Every attempt is timed between the same two points, and stops count.'), list)] }
}

/** A difference in time: seconds up to a minute, and minutes and seconds from there. */
const gapOf = (s: number, long = false) => { const v = Math.abs(Math.round(s)); return v >= 60 ? clock(v) : long ? plural(v, 'second') : `${v} s` }
const QUARTERS = [0, 1, 2, 3]
const within = (v: number[], k: number) => { const n = v.length - 1, x = v.slice(k * n / 4, (k + 1) * n / 4 + 1).filter(Number.isFinite); return x.length ? x.reduce((t, y) => t + y, 0) / x.length : NaN }
const stretch = (c: Time['climb'], k: number, full = false) => { const u = measure(), far = c.meters / u.per; return `${(far * k / 4).toFixed(1)} to ${(far * (k + 1) / 4).toFixed(1)} ${full ? u.farLong : u.far}` }

/** One attempt quarter by quarter. */
export function quarters(t: Pick<Time, 'climb'>) {
  const c = t.climb, d = c.detail!, n = d.secs.length - 1, power = Number.isFinite(c.watts), hr = Number.isFinite(c.hr)
  return part('Each quarter of the climb', h('table', { class: 'climbs-table' }, h('thead', {}, h('tr', {}, ...['Part', 'Gradient', 'Time', power && 'Power', hr && 'Heart rate'].filter(v => v).map(v => h('th', { scope: 'col' }, v as string)))), h('tbody', {}, ...QUARTERS.map(k => { const i = k * n / 4, j = i + n / 4
    return h('tr', {}, h('td', {}, stretch(c, k)), h('td', {}, `${(400 * (d.meters[j]! - d.meters[i]!) / c.meters).toFixed(1)}%`), h('td', {}, clock(d.secs[j]! - d.secs[i]!)), power && h('td', {}, watts(within(d.watts, k))), hr && h('td', {}, bpm(within(d.hr, k)))) }))))
}

/** Two attempts quarter by quarter. */
function apart(a: Time, b: Time, full: (t: Time) => string, short: (t: Time) => string) {
  const n = a.climb.detail!.secs.length - 1, ta = a.climb.detail!.secs, tb = b.climb.detail!.secs
  const rows = QUARTERS.map(k => { const i = k * n / 4, j = i + n / 4; return { place: stretch(a.climb, k), full: stretch(a.climb, k, true), a: within(a.climb.detail!.watts, k), b: within(b.climb.detail!.watts, k), won: (tb[j]! - tb[i]!) - (ta[j]! - ta[i]!) } })
  const wide = rows.reduce((p, q) => Math.abs(q.a - q.b) > Math.abs(p.a - p.b) ? q : p), power = rows.every(q => Number.isFinite(q.a - q.b)), won = rows.reduce((p, q) => Math.abs(q.won) > Math.abs(p.won) ? q : p), d = b.climb.secs - a.climb.secs, dw = Math.round(a.climb.watts - b.climb.watts), uneven = Math.abs(a.climb.meters / b.climb.meters - 1)
  const sign = (v: number) => Math.round(v) === 0 ? 'The same' : `${gapOf(v)} ${v > 0 ? 'faster' : 'slower'}`
  return part('Where the two differ', h('p', {}, `${full(a)}, was ${d === 0 ? 'the same time' : `${clock(Math.abs(d))} ${d > 0 ? 'faster' : 'slower'}`}${!Number.isFinite(dw) ? '' : dw ? `, with ${Math.abs(dw)} W ${dw > 0 ? 'more' : 'less'} on average` : ', at the same average power'}. `, Math.abs(won.won) >= 1 ? `The biggest difference in time was from ${won.full}, where it was ${gapOf(won.won, true)} ${won.won > 0 ? 'faster' : 'slower'}.` : !power ? '' : Math.abs(wide.a - wide.b) >= 3 ? `The biggest difference in power was from ${wide.full}, ${Math.round(wide.a)} W against ${Math.round(wide.b)} W.` : 'Power was about the same the whole way up.'),
    h('table', { class: 'climbs-table climbs-quarters' }, h('thead', {}, h('tr', {}, ...['Part', ...(power ? [a, b] : []).map(t => short(t) === day(t.ride.date) ? day(t.ride.date, true) : short(t)), 'Time'].map(v => h('th', { scope: 'col' }, v)))), h('tbody', {}, ...rows.map(q => h('tr', {}, h('td', {}, q.place), ...(power ? [h('td', {}, watts(q.a)), h('td', {}, watts(q.b))] : []), h('td', {}, sign(q.won)))))),
    uneven > 0.02 && !(a.climb.detail!.road.length && b.climb.detail!.road.length) && note(`These two were measured over ${(a.climb.meters / measure().per).toFixed(2)} and ${(b.climb.meters / measure().per).toFixed(2)} ${measure().farLong}, so part of the difference in time may come from where each one starts and ends.`))
}
