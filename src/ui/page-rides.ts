// Rides and races: a picture of every ride that leads to a year or a month, filters, and the list.
import type { Climb } from '../calc/climbs.ts'
import type { RideSummary } from '../calc/evaluate.ts'
import { EFFORTS } from '../calc/facts.ts'
import { worldOf } from '../calc/places.ts'
import { groupBy, sum } from '../calc/stats.ts'
import { workoutPower } from '../calc/workouts.ts'
import { day, month } from '../words.ts'
import { h, s } from './dom.ts'
import type { Kind } from './draw.ts'
import { KIND, kindOf, thumb } from './draw.ts'
import { explore, INTENSITY, intensityPlots, SHAPE } from './draw-ride.ts'
import { bpm, clock, fromMiles, height, hours, measure, rode, span, watts } from './format.ts'
import type { Page } from './shared.ts'
import { figures, go, hero, note, plural } from './shared.ts'
import type { Road, Source } from './state.ts'
import { loaded, state } from './state.ts'
import { AXIS, timeAxis } from './time-axis.ts'

type Type = 'all' | Kind
type Where = 'all' | 'in' | 'out'
type Sort = 'new' | 'old' | 'long' | 'far' | 'power' | 'effort'
const TYPES: [Type, string][] = [['all', 'All'], ['race', 'Races'], ['workout', 'Workouts'], ['easy', 'Other rides']]
const PLACES: [Where, string][] = [['all', 'Everywhere'], ['in', 'Indoors'], ['out', 'Outdoors']]
const SORTS: [Sort, string, string][] = [['new', 'Newest first', ''], ['old', 'Oldest first', ''], ['long', 'Longest time', 'Longest rides by time'], ['far', 'Longest distance', 'Longest rides by distance'], ['power', 'Highest power', 'Rides with the highest normalized power'], ['effort', 'Highest intensity', 'Rides at the highest share of FTP']]
const PORTION = 40

// Choices stay while the rider looks at a ride and comes back, and start over for a different rider.
const fresh = () => ({ type: 'all' as Type, where: 'all' as Where, text: '', sort: 'new' as Sort, small: false, year: 0, month: 0, limit: PORTION })
// The picture chosen stays from visit to visit, for every rider.
type View = 'length' | 'intensity'
const VIEWS: [View, string][] = [['length', 'Length by date'], ['intensity', 'Intensity by length']], VIEW_KEY = 'develo.ridesView'
const viewKept = (): View => { try { return localStorage.getItem(VIEW_KEY) === 'intensity' ? 'intensity' : 'length' } catch { return 'length' } }
let view: View = viewKept()
let mine = fresh(), source: Source | null = null, last = '', scrolled = 0

export const isMinor = (r: RideSummary) => !r.race && r.minutes < 20
/** Some older rides were not saved every second, so times inside them can't be trusted. Their count of readings is far from their length. */
export const isTimed = (r: RideSummary) => { const d = r.facts ?? r.basics; return !!r.facts || !!d && Math.abs(d.secs / 60 - r.minutes) <= Math.max(1.5, r.minutes * 0.05) }
export const timesOf = (road: Road) => road.times.filter(t => isTimed(t.ride))

/** The ride just looked at, so the list can open again at its row. */
export const visited = (id: string) => { last = id }

// What was special about a ride: the fastest time on a road, or the best power of all rides.
let marks = new Map<string, string>(), marksFor: unknown = null
function marksOf(): Map<string, string> {
  const { rides, roads } = loaded(), key = roads.map(r => r.name).join()
  if (marksFor === key + state.source.id) return marks
  marks = new Map(); marksFor = key + state.source.id
  for (const secs of EFFORTS) {
    let best: RideSummary | null = null, w = 0, n = 0
    for (const r of rides) { const v = r.facts?.efforts.find(e => e.secs === secs)?.watts ?? 0; if (v > 0) n++; if (v > w) { w = v; best = r } }
    if (best && n > 4) marks.set(best.id, `Best ${span(secs)} of all rides, ${watts(w)}`)
  }
  for (const road of [...roads].filter(r => timesOf(r).length > 1).sort((a, b) => Number(a.named) - Number(b.named) || a.climb.gain - b.climb.gain)) marks.set(timesOf(road).reduce((a, t) => t.climb.secs < a.climb.secs ? t : a).ride.id, `Fastest of ${timesOf(road).length} on ${road.name}`)
  return marks
}
let homes = new Map<unknown, Road>(), homesFor: unknown = null
const homeOf = (c: unknown) => { const { roads } = loaded(); if (homesFor !== roads) { homes = new Map(roads.flatMap(r => r.times.map(t => [t.climb, r] as const))); homesFor = roads } return homes.get(c) }

/** Short facts that tell one "Afternoon Ride" from another. */
export function traits(r: RideSummary): string[] {
  const f = r.facts, land = f ?? r.basics, world = r.indoor ? r.climbs.map(c => worldOf(c.detail?.from)).find(Boolean) : null, out = [r.indoor ? world ? `Indoors, ${world}` : 'Indoors' : 'Outdoors']
  if (r.intervalTag && !r.race && !r.commute) out.unshift(`Tagged · ${r.intervalTag}`)
  if (f?.workout && !r.race && !r.commute) out.unshift(`${f.workout.label} at ${watts(workoutPower(f.workout))}`)
  const gain = sum(r.climbs.map(c => c.gain)), top = r.climbs.reduce<Climb | null>((a, c) => !a || c.gain > a.gain ? c : a, null), road = top && homeOf(top)
  if (top && road?.named) out.push(isTimed(r) ? `${road.name} in ${clock(top.secs)}` : road.name, ...(r.climbs.length > 1 ? [`${plural(r.climbs.length, 'climb')}, ${height(gain)}`] : []))
  else if (top) out.push(r.climbs.length === 1 ? `1 climb, ${height(gain)}` : `${plural(r.climbs.length, 'climb')}, ${height(gain)}`)
  else { const high = (land?.trace.feet ?? []).filter(v => Number.isFinite(v)); if (high.length) out.push(Math.max(...high) - Math.min(...high) < 60 ? 'Flat' : 'Small hills') }
  if (r.commute) out.push('Commute')
  return out
}

const weekday = (date: string) => new Date(date + 'T00:00:00Z').toLocaleDateString('en-US', { weekday: 'short', timeZone: 'UTC' })
export const shareOf = (r: RideSummary) => r.facts && r.ftp > 0 ? r.facts.np / r.ftp : NaN

export const distanceOf = (r: RideSummary) => (r.facts ?? r.basics)?.miles ?? NaN

/** One ride in a list. With `year`, the date names its year. */
export function rideRow(r: RideSummary, year = false): HTMLElement {
  const f = r.facts, land = f ?? r.basics, far = distanceOf(r), mark = marksOf().get(r.id), kind = kindOf(r), share = shareOf(r)
  return h('a', { class: `rides-row ${kind}`, href: go(`ride/${r.id}`), 'data-ride': r.id },
    h('span', { class: 'rides-when' }, h('b', {}, day(r.date)), year ? r.date.slice(0, 4) : weekday(r.date)),
    h('span', { class: 'rides-what' }, h('b', {}, r.name), h('span', { class: 'rides-traits' }, kind === 'easy' ? null : h('span', { class: `rides-kind ${kind}` }, KIND[kind]), ...traits(r).map(t => h('span', {}, t))), mark && h('span', { class: 'rides-mark' }, mark)),
    // Without power, only the hills are drawn.
    land && (f || land.trace.feet.some(v => Number.isFinite(v))) ? thumb(f ? f.trace : { ...land.trace, watts: land.trace.watts.map(() => NaN) }) : h('span', { class: 'rides-none' }),
    h('span', { class: 'rides-nums' }, h('b', {}, hours(r.minutes)), rode(far) !== 'None' ? h('span', {}, rode(far)) : null),
    h('span', { class: 'rides-nums' }, h('b', {}, f ? watts(f.np) : land && Number.isFinite(land.hr) ? bpm(land.hr) : ''), f ? null : h('span', {}, 'No power data'), Number.isFinite(share) ? h('span', {}, `${Math.round(100 * share)}% of FTP`) : f && Number.isFinite(f.hr) ? h('span', {}, bpm(f.hr)) : null))
}

interface Column { from: number; to: number; name: string; pick: () => void }
const when = (r: RideSummary) => { const t = Date.parse(`${(r.start ?? `${r.date}T12:00:00`).slice(0, 19)}Z`); return Number.isFinite(t) ? t : Date.parse(r.date) }

/** Rides by date and length. A ride opens it, and the space around it leads to that year or month. */
function strip(rides: RideSummary[], columns: Column[], top: number, chosen: number, width: number, H: number): HTMLElement {
  const m = { l: 50, r: 4, t: 10, b: AXIS }, from = columns[0]!.from, to = columns.at(-1)!.to, X = (t: number) => m.l + (t - from) / (to - from) * (width - m.l - m.r), low = mine.small ? 0 : Math.sqrt(12), Y = (min: number) => H - m.b - Math.max(0, Math.sqrt(Math.min(min, top)) - low) / (Math.sqrt(top) - low) * (H - m.t - m.b)
  const size = width < 500 ? rides.length > 350 ? 2.4 : 3.4 : rides.length > 350 ? 3.5 : 5, dots = rides.filter(r => when(r) >= from && when(r) < to).map(r => ({ r, x: X(when(r)), y: Y(r.minutes) })).sort((a, b) => a.x - b.x)
  const svg = s('svg', { viewBox: `0 0 ${width} ${H}`, width, height: H, role: 'group', class: 'rides-strip', 'aria-label': `${plural(dots.length, 'ride')} by date and length. The arrow keys move from ride to ride, and Enter opens one.` })
  svg.append(timeAxis(from, to - 1, X, 0, H - m.b, to - from > 400 * 864e5)); const c = columns[chosen]; if (c) svg.append(s('rect', { x: X(c.from), y: 0, width: X(c.to) - X(c.from), height: H - m.b, class: 'rides-col on' }))
  for (const v of [30, 60, 120, 240, 360].filter(v => v <= top)) svg.append(s('line', { x1: m.l, x2: width - m.r, y1: Y(v), y2: Y(v), class: 'grid' }), s('text', { x: m.l - 7, y: Y(v) + 4, class: 'tick', 'text-anchor': 'end' }, v < 60 ? `${v} min` : `${v / 60} h`))
  for (const k of ['easy', 'workout', 'race'] as const) svg.append(s('path', { class: `rides-dots ${k}`, d: dots.filter(d => kindOf(d.r) === k).map(d => SHAPE[k](+d.x.toFixed(1), +d.y.toFixed(1), size)).join('') }))
  const spots = dots.map(d => ({ x: d.x, y: d.y, href: go(`ride/${d.r.id}`), title: d.r.name, note: `${day(d.r.date, true)}, ${hours(d.r.minutes)}${d.r.facts ? `, ${watts(d.r.facts.np)}` : ''}` }))
  return h('div', { class: 'chart' }, svg, explore(svg, spots, width, H, size, x => { const t = from + (x - m.l) / (width - m.l - m.r) * (to - from); columns.find(c => t >= c.from && t < c.to)?.pick() }))
}

export function ridesPage(_render: () => void): Page {
  view = viewKept()
  if (source !== state.source) { source = state.source; mine = fresh(); last = ''; scrolled = 0 }
  // Another page can ask for one kind of ride through the shared filter.
  if (state.filter !== 'all') { mine = { ...fresh(), type: state.filter === 'races' ? 'race' : state.filter === 'workouts' ? 'workout' : 'all', where: state.filter === 'indoors' ? 'in' : state.filter === 'outdoors' ? 'out' : 'all' }; state.filter = 'all' }
  const all = loaded().rides, width = Math.max(270, Math.min(document.getElementById('app')!.clientWidth, 1360) - 40), inner = width, back = !!document.querySelector('.ride-back')
  const words = new Map<string, string>(), wordsOf = (r: RideSummary) => { let v = words.get(r.id); if (!v) { v = [r.name, KIND[kindOf(r)], ...traits(r), ...r.climbs.map(c => homeOf(c)?.name ?? ''), month(r.date)].join(' ').toLowerCase(); words.set(r.id, v) } return v }
  const inTime = (r: RideSummary) => !mine.year || r.date.startsWith(mine.month ? `${mine.year}-${String(mine.month).padStart(2, '0')}` : `${mine.year}-`)
  const fits = (r: RideSummary, skip: '' | 'type' | 'where' | 'time' | 'small' = '') => (skip === 'type' || mine.type === 'all' || kindOf(r) === mine.type) && (skip === 'where' || mine.where === 'all' || r.indoor === (mine.where === 'in'))
    && (skip === 'time' || inTime(r)) && (skip === 'small' || mine.small || !isMinor(r)) && (!mine.text.trim() || mine.text.toLowerCase().trim().split(/\s+/).every(t => wordsOf(r).includes(t)))

  const totals = h('div'), picture = h('div', { class: 'rides-picture' }), types = h('div', { class: 'pills rides-pills', role: 'group', 'aria-label': 'Type of ride' }), places = h('div', { class: 'pills rides-pills', role: 'group', 'aria-label': 'Indoors or outdoors' }), small = h('div'), status = h('div', { class: 'rides-status', role: 'status' }), list = h('div')
  const search = h('input', { type: 'search', placeholder: 'Name, climb, or workout', value: mine.text, autocomplete: 'off', 'aria-label': 'Search by name, climb, or workout', input: () => { mine.text = search.value; mine.limit = PORTION; update() } })
  const order = h('select', { 'aria-label': 'Order', change: () => { mine.sort = order.value as Sort; mine.limit = PORTION; update() } }, ...SORTS.map(([k, name]) => h('option', { value: k, selected: k === mine.sort }, name)))
  // Buttons are drawn again after each choice, so the one in use gets its focus back.
  const swap = (box: HTMLElement, ...kids: (Node | string | null | false)[]) => { const key = box.contains(document.activeElement) ? (document.activeElement as HTMLElement).dataset.key : ''; box.replaceChildren(...kids.filter((k): k is Node | string => !!k)); if (key) box.querySelector<HTMLElement>(`[data-key="${key}"]`)?.focus() }
  const set = (change: Partial<typeof mine>) => { Object.assign(mine, { limit: PORTION }, change); update() }
  const button = (key: string, text: string, n: number, on: boolean, click: () => void, css = '') => h('button', { type: 'button', 'data-key': key, 'aria-pressed': String(on), 'aria-label': `${text}, ${plural(n, 'ride')}`, class: css, disabled: !n && !on, click }, text, h('span', { class: 'rides-n' }, n.toLocaleString('en-US')))

  function drawPicture() {
    const shown = all.filter(r => fits(r, 'time')), span = all.filter(r => mine.small || !isMinor(r)), first = Number((span.at(-1) ?? all.at(-1))?.date.slice(0, 4)), newest = Number((all[0])?.date.slice(0, 4)); if (!first) return swap(picture, note('There are no rides to show.'))
    const years = Array.from({ length: newest - first + 1 }, (_, i) => first + i), one = mine.year || (years.length === 1 ? first : 0), inYear = (y: number) => shown.filter(r => r.date.startsWith(`${y}-`)), names = Array.from({ length: 12 }, (_, i) => new Date(Date.UTC(2024, i, 1)).toLocaleDateString('en-US', { month: 'short', timeZone: 'UTC' }))
    // The scale stays the same from year to year, so lengths can be compared.
    const longest = Math.max(120, ...span.map(r => r.minutes)), columns: Column[] = one ? names.map((name, i) => ({ from: Date.UTC(one, i, 1), to: Date.UTC(one, i + 1, 1), name, pick: () => pickMonth(i + 1) })) : years.map(y => ({ from: Date.UTC(y, 0, 1), to: Date.UTC(y + 1, 0, 1), name: String(y), pick: () => set({ year: y, month: 0 }) }))
    const pickMonth = (k: number) => set(mine.month === k ? { month: 0, year: years.length === 1 ? 0 : one } : { year: one, month: k }), halves = one && inner < 620 ? [columns.slice(0, 6), columns.slice(6)] : [columns], now = state.source.today
    const pickYear = years.length > 1 ? h('div', { class: 'pills rides-pills rides-years', role: 'group', 'aria-label': 'Year' }, button('y0', inner < 500 ? 'All' : 'All years', shown.length, !mine.year, () => set({ year: 0, month: 0 })), ...[...years].reverse().map(y => button(`y${y}`, String(y), inYear(y).length, mine.year === y, () => set({ year: y, month: 0 })))) : h('b', {}, String(first))
    const views = h('div', { class: 'rides-views', role: 'group', 'aria-label': 'Picture' }, ...VIEWS.map(([k, name]) => h('button', { type: 'button', 'data-key': `v-${k}`, 'aria-pressed': String(view === k), click: () => { view = k; try { localStorage.setItem(VIEW_KEY, k) } catch { /* a blocked store only forgets the choice */ } drawPicture() } }, name)))
    const monthly = (cols: Column[], half: number) => h('div', { class: 'rides-months', role: 'group', 'aria-label': 'Month', style: `grid-template-columns:repeat(${cols.length},1fr)` }, ...cols.map((c, i) => { const k = half * 6 + i + 1, n = shown.filter(r => r.date.startsWith(`${one}-${String(k).padStart(2, '0')}`)).length; return c.from > Date.parse(now) ? h('span') : button(`m${k}`, c.name, n, mine.month === k, c.pick) }))
    const kinds = (['easy', 'workout', 'race'] as Kind[]).map(k => h('li', {}, s('svg', { width: 14, height: 14, 'aria-hidden': 'true' }, s('path', { class: `rides-dots ${k}`, d: SHAPE[k](7, 7, 4) })), KIND[k]))
    if (view === 'intensity') {
      const now = shown.filter(inTime), ok = now.filter(r => shareOf(r) > 0), period = mine.month ? columns[mine.month - 1]! : null, from = (period ?? columns[0]!).from, to = (period ?? columns.at(-1)!).to
      const { el, odd } = intensityPlots(ok.map(r => ({ href: go(`ride/${r.id}`), name: r.name, date: day(r.date, true), at: when(r), kind: kindOf(r), indoor: r.indoor, minutes: r.facts!.secs / 60, share: shareOf(r), above: r.facts!.above / 60 })), from, to, inner)
      return swap(picture, views, h('div', { class: 'rides-top' }, pickYear, h('ul', { class: 'key rides-key' }, ...kinds)), ...(one ? halves.map((cols, half) => monthly(cols, half)) : []), el,
        h('p', { class: 'note rides-about' }, [INTENSITY, odd && `${odd === 1 ? 'One ride of 40 minutes or more is' : `${odd} rides of 40 minutes or more are`} over 110%, so the estimated FTP was too low then. ${odd === 1 ? 'It is' : 'They are'} at the top edge and not part of the line.`, now.length > ok.length && `${plural(now.length - ok.length, 'ride')} without power or an FTP ${now.length - ok.length === 1 ? 'is' : 'are'} left out.`].filter(Boolean).join(' ')))
    }
    swap(picture, views, h('div', { class: 'rides-top' }, pickYear, h('ul', { class: 'key rides-key' }, ...kinds, h('li', {}, 'Higher means longer'))),
      ...(one ? halves.map((cols, half) => monthly(cols, half)) : []), strip(shown, columns, longest, one && mine.month ? mine.month - 1 : -1, inner, width < 500 ? 196 : 290))
  }

  function drawList() {
    const rows = all.filter(r => fits(r)), value: Record<Sort, (r: RideSummary) => number> = { new: () => 0, old: () => 0, long: r => -(r.facts ? r.facts.secs : 60 * r.minutes), far: r => -(distanceOf(r) || 0), power: r => -(r.facts?.np ?? 0), effort: r => -(shareOf(r) || 0) }, timed = mine.sort === 'new' || mine.sort === 'old'
    if (mine.sort === 'old') rows.reverse(); else if (mine.sort !== 'new') rows.sort((a, b) => value[mine.sort](a) - value[mine.sort](b))
    const races = rows.filter(r => r.race).length, more = mine.small ? 0 : all.filter(r => fits(r, 'small')).length - rows.length, on = mine.type !== 'all' || mine.where !== 'all' || !!mine.text.trim() || !!mine.year
    swap(totals, figures([rows.length.toLocaleString('en-US'), rows.length === 1 ? 'ride' : 'rides'], [Math.round(sum(rows.map(r => r.minutes)) / 60).toLocaleString('en-US'), 'hours'], [Math.round(fromMiles(sum(rows.map(r => distanceOf(r) || 0)))).toLocaleString('en-US'), measure().farLong], [String(races), races === 1 ? 'race' : 'races']))
    const period = mine.year ? ` in ${mine.month ? month(`${mine.year}-${String(mine.month).padStart(2, '0')}-01`) : mine.year}` : ''
    swap(status, (on || !rows.length) && h('b', {}, rows.length ? `${plural(rows.length, 'ride')}${period}` : `No rides fit these choices${period}`), on && h('button', { type: 'button', class: 'button quiet rides-clear', click: () => { const { sort, small } = mine; mine = { ...fresh(), sort, small }; search.value = ''; update(); search.focus({ preventScroll: true }) } }, 'Clear all choices'))
    swap(small, more > 0 || mine.small ? h('label', { class: 'rides-small' }, h('input', { type: 'checkbox', 'data-key': 'small', checked: mine.small, change: () => set({ small: !mine.small }) }), mine.small ? 'Including rides under 20 minutes' : `Include ${plural(more, 'ride')} under 20 minutes`) : null)
    const part = rows.slice(0, mine.limit), groups = timed ? [...groupBy(part, r => r.date.slice(0, 7))] : [['', part] as const], whole = timed ? groupBy(rows, r => r.date.slice(0, 7)) : null
    swap(list, ...(part.length ? groups.map(([k, g]) => h('section', {}, h('div', { class: 'rides-head' }, h('h2', {}, timed ? month(g[0]!.date) : SORTS.find(v => v[0] === mine.sort)![2]), whole && h('span', { class: 'note' }, `${plural(whole.get(k)!.length, 'ride')}, ${hours(sum(whole.get(k)!.map(r => r.minutes)))}`)), h('div', { class: 'rides-list' }, ...g.map(r => rideRow(r, !timed))))) : []),
      rows.length > mine.limit && h('div', { class: 'rides-more' }, h('button', { type: 'button', class: 'button quiet', 'data-key': 'more', click: () => { const next = rows[mine.limit]!.id; mine.limit += PORTION; drawList(); list.querySelector<HTMLElement>(`[data-ride="${CSS.escape(next)}"]`)?.focus({ preventScroll: true }) } }, `Show ${Math.min(PORTION, rows.length - mine.limit)} more`), h('span', { class: 'note' }, `${mine.limit} of ${rows.length.toLocaleString('en-US')} are listed. Select a year and month above to go straight to them.`)))
    list.querySelectorAll<HTMLElement>('[data-ride]').forEach(a => a.addEventListener('click', () => { last = a.dataset.ride!; scrolled = scrollY }))
  }

  function update() {
    drawPicture(); drawList()
    swap(types, ...TYPES.map(([k, name]) => button(k, name, all.filter(r => fits(r, 'type') && (k === 'all' || kindOf(r) === k)).length, mine.type === k, () => set({ type: k }))))
    swap(places, ...PLACES.map(([k, name]) => button(k, name, all.filter(r => fits(r, 'where') && (k === 'all' || r.indoor === (k === 'in'))).length, mine.where === k, () => set({ where: k }))))
  }
  update()
  // Coming back from a ride, the list opens where it was left. The page itself scrolls to the top first.
  if (back) setTimeout(() => { const row = list.querySelector<HTMLElement>(`[data-ride="${CSS.escape(last)}"]`); if (!row) return scrollTo(0, scrolled); row.classList.add('rides-last'); row.scrollIntoView({ block: 'center' }); row.focus({ preventScroll: true }) })
  return { hero: hero('ink', h('div', { class: 'rides-title' }, h('h1', {}, 'Rides and races'), totals), all.some(r => !r.indoor && r.facts?.trace.track || r.basics?.trace.track) && h('p', { class: 'rides-to-map' }, h('a', { class: 'button', href: go('map') }, 'See them on a map'))), body: [picture,
    h('div', { class: 'rides-controls' }, types, places, h('span', { class: 'rides-break' }), h('label', { class: 'rides-search' }, h('span', { class: 'rides-label' }, 'Search'), search), h('label', { class: 'rides-sort' }, h('span', { class: 'rides-label' }, 'Order'), order), small), status, list] }
}
