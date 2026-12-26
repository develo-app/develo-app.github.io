// Routes that were ridden more than once, on the page of a ride and below the map.
import { movingOf, newRoads, repeatedRoutes, trackOf, wayOfRide, type Route } from '../calc/routes.ts'
import type { RideSummary } from '../calc/evaluate.ts'
import { day } from '../words.ts'
import { h, s } from './dom.ts'
import { strip } from './draw-now.ts'
import { bpm, clock, distance, fromMiles, speed, watts } from './format.ts'
import { go, note, part, plural, table } from './shared.ts'
import { loaded, type Loaded } from './state.ts'

interface Known { routes: Route[]; of: Map<string, Route>; fresh: Map<string, number> }
const kept = new WeakMap<Loaded, Known>()
/** Worked out once for the rides on screen, when a page first needs it. */
export function knownRoutes(): Known {
  const all = loaded(); let v = kept.get(all)
  if (!v) { const routes = repeatedRoutes(all.rides); kept.set(all, v = { routes, of: new Map(routes.flatMap(r => r.rides.map(x => [x.id, r] as const))), fresh: newRoads(all.rides) }) }
  return v
}
export const quickest = (r: Route) => r.rides.reduce((a, b) => movingOf(b) < movingOf(a) ? b : a)
const nth = (n: number) => `${n}${n % 100 > 10 && n % 100 < 14 ? 'th' : ['th', 'st', 'nd', 'rd'][n % 10] ?? 'th'}`
/** The name most of its rides have, and the newest one when none is used twice. */
export function routeName(r: Route): string {
  const count = new Map<string, number>(); for (const x of r.rides) count.set(x.name.trim(), (count.get(x.name.trim()) ?? 0) + 1)
  return [...count].sort((a, b) => b[1] - a[1])[0]![0] || 'Route'
}
/** The shape of a route, seen from above. */
export function routeShape(r: RideSummary, size: number): SVGElement | null {
  const w = wayOfRide(r); if (!w) return null
  const at: [number, number][] = [], step = Math.max(1, Math.floor(w.lat.length / 220)); for (let i = 0; i < w.lat.length; i += step) if (!Number.isNaN(w.lat[i]!)) at.push([w.lng[i]! * Math.cos(w.lat[0]! * Math.PI / 180), -w.lat[i]!])
  const x = at.map(p => p[0]), y = at.map(p => p[1]), x0 = Math.min(...x), y0 = Math.min(...y), long = Math.max(Math.max(...x) - x0, Math.max(...y) - y0) || 1, k = (size - 8) / long, dx = (size - (Math.max(...x) - x0) * k) / 2, dy = (size - (Math.max(...y) - y0) * k) / 2
  return s('svg', { viewBox: `0 0 ${size} ${size}`, width: size, height: size, class: 'route-shape', 'aria-hidden': 'true' }, s('polyline', { points: at.map(p => `${((p[0] - x0) * k + dx).toFixed(1)},${((p[1] - y0) * k + dy).toFixed(1)}`).join(' ') }))
}

/** How this ride did among all rides of the same route. Null when the route was ridden once. */
export function routePart(r: RideSummary, width: number): HTMLElement | null {
  const route = knownRoutes().of.get(r.id); if (!route) return null
  const ranked = [...route.rides].sort((a, b) => movingOf(a) - movingOf(b)), best = ranked[0]!, rank = ranked.indexOf(r) + 1, n = ranked.length, gap = Math.round(movingOf(r) - movingOf(best)), next = ranked[1]!
  const lead = rank === 1 ? `Your fastest of ${n} times, by ${clock(movingOf(next) - movingOf(r))}.` : `Your ${rank === n ? 'slowest' : `${nth(rank)} fastest`} of ${n} times, ${clock(gap)} slower than your best on ${day(best.date, true)}.`
  const rows = ranked.slice(0, 5); if (!rows.includes(r)) rows.push(r)
  const line = (v: RideSummary) => { const d = v.facts ?? v.basics, name = day(v.date, true); return [v === r ? h('b', {}, `${name}, this ride`) : h('a', { href: go(`ride/${v.id}`) }, name), h('b', {}, clock(movingOf(v))), d && d.miles > 0 ? speed(fromMiles(d.miles) / (movingOf(v) / 3600)) : 'None', v.facts ? watts(v.facts.watts) : 'None', d ? bpm(d.hr) : 'None'] }
  return part('This route', h('p', {}, h('b', {}, lead), ` The route is ${distance(route.meters)} long.`), h('p', {}, h('a', { class: 'button', href: go(`route/${r.id}`) }, 'Race these rides on the map')),
    strip(route.rides.map(v => ({ date: v.date, y: movingOf(v) / 60, title: `${clock(movingOf(v))}, ${day(v.date, true)}`, mark: v === r })), 'climb', Math.min(width, 760), `Every time on this route. ${lead}`, rank === 1, 'Minutes', [0.5, 1, 2, 5, 10, 20, 30, 60]),
    table(['Ride', 'Riding time', 'Speed', 'Power', 'Heart rate'], rows.map(line)),
    note('Stops do not count. Wind and group riding change the speed from day to day, so compare the power as well.'))
}

/** The routes ridden most often. */
export function routeCards(width: number, most = 12): HTMLElement | null {
  const all = knownRoutes().routes.filter(r => r.rides.length > 2); if (!all.length) return null
  const cols = width > 1000 ? 3 : width > 640 ? 2 : 1
  return part('Routes you ride again and again', h('p', {}, 'Open a route to race your rides on it against each other.'), h('div', { class: 'route-cards', style: `grid-template-columns: repeat(${cols}, minmax(0, 1fr))` }, ...all.slice(0, most).map(r => {
    const best = quickest(r), last = r.rides[0]!, gap = Math.round(movingOf(last) - movingOf(best))
    return h('a', { class: 'route-card', href: go(`route/${last.id}`) }, routeShape(best, 76), h('span', {}, h('b', {}, routeName(r)), h('span', {}, `${distance(r.meters)}, ${plural(r.rides.length, 'time')}`), h('span', {}, `Best ${clock(movingOf(best))}, ${day(best.date, true)}`), h('span', {}, gap ? `Latest ${clock(gap)} slower, ${day(last.date, true)}` : 'Your latest was your best')))
  })))
}
/** What the summary of a ride may say about its roads. */
export function roadFacts(r: RideSummary, rides: readonly RideSummary[]): { route: { meters: number; earlier: number[]; secs: number } | null; fresh: number; share: number } | null {
  if (r.indoor || !trackOf(r)) return null
  const { of, fresh } = knownRoutes(), route = of.get(r.id), at = route ? route.rides.indexOf(r) : -1, long = wayOfRide(r)!.far.at(-1) || 1, mine = fresh.get(r.id) ?? 0
  // The first rides are all on new roads, which says nothing.
  const enough = rides.filter(v => !v.indoor && v.date < r.date && trackOf(v)).length >= 10
  return { route: route ? { meters: route.meters, earlier: route.rides.slice(at + 1).map(movingOf), secs: movingOf(r) } : null, fresh: enough ? mine : 0, share: mine / long }
}
