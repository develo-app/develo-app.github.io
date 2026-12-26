// Every road the rider has been on, in one picture. Roads ridden more often stand out more.
import { trackOf, wayOfRide } from '../calc/routes.ts'
import type { RideSummary } from '../calc/evaluate.ts'
import type { Way } from '../calc/track.ts'
import { latAt, lngAt } from '../calc/tiles.ts'
import { day, month } from '../words.ts'
import { climbLink } from './climb-links.ts'
import { h } from './dom.ts'
import { clock, distance, height, hours, measure, watts } from './format.ts'
import { flatMap, inUnit, lineOf, startOf, X, Y, type Line } from './flat-map.ts'
import { knownRoutes, routeCards } from './routes.ts'
import { figures, go, hero, note, pills, plural, type Page } from './shared.ts'
import { fastest, loaded, state, type Road } from './state.ts'
import type { Box } from './streets.ts'

interface Drawn extends Line { ride: RideSummary; way: Way }
const drawn = (rides: RideSummary[], mid: [number, number]): Drawn[] => rides.flatMap(ride => { const way = wayOfRide(ride); return way ? [{ ride, way, ...lineOf(way, mid) }] : [] })
/** All roads in one drawing for each step of how often they were ridden. A road that many rides share is drawn a few times and not hundreds of times. */
const STEPS: [least: number, dark: string, light: string, wide: number][] = [[1, '#8a5a3c', '#a970d8', 1.3], [2, '#b8743a', '#9552cd', 1.5], [4, '#e0923a', '#7f37bd', 1.8], [8, '#ffb52e', '#6922a6', 2.1], [16, '#ffd566', '#52128a', 2.5], [32, '#fff0b8', '#3d096c', 2.9], [64, '#ffffff', '#28044b', 3.3]]
function heat(all: Drawn[], mid: [number, number]): { fine: Path2D; rough: Path2D }[] {
  const size = 0.001, key = (a: number, b: number) => Math.floor((a + 90) / size) * 1e6 + Math.floor((b + 180) / size), count = new Map<number, number>(), had = new Map<string, number>()
  for (const { way } of all) { const mine = new Set<number>(); for (let i = 0; i < way.lat.length; i++) if (!Number.isNaN(way.lat[i]!)) mine.add(key(way.lat[i]!, way.lng[i]!)); for (const k of mine) count.set(k, (count.get(k) ?? 0) + 1) }
  const out = STEPS.map(() => ({ fine: new Path2D(), rough: new Path2D() })), step = (n: number) => { let i = STEPS.length - 1; while (i && STEPS[i]![0] > n) i--; return i }
  for (const { way } of all) for (let i = 1; i < way.lat.length; i++) {
    const a = way.lat[i - 1]!, b = way.lng[i - 1]!, c = way.lat[i]!, d = way.lng[i]!; if (Number.isNaN(a) || Number.isNaN(c)) continue
    const k = key(c, d), at = step(count.get(k)!), id = `${key(a, b)},${k}`, times = had.get(id) ?? 0; if (times > 11) continue; had.set(id, times + 1)
    for (const p of times ? [out[at]!.fine] : [out[at]!.fine, out[at]!.rough]) { p.moveTo(...inUnit(X(b), Y(a), mid)); p.lineTo(...inUnit(X(d), Y(c), mid)) }
  }
  return out
}
/** Rides that start near each other, the largest group first. A holiday far away gets a view of its own. */
function regions(all: Drawn[]): Drawn[][] {
  // An hour's drive or more, in shares of the width of the world.
  const far = 0.0022, out: { x: number; y: number; rides: Drawn[] }[] = []
  for (const d of all) { const x = (d.box[0] + d.box[2]) / 2, y = (d.box[1] + d.box[3]) / 2, had = out.find(g => Math.hypot(g.x - x, g.y - y) < far); if (had) had.rides.push(d); else out.push({ x, y, rides: [d] }) }
  return out.sort((a, b) => b.rides.length - a.rides.length).map(g => g.rides)
}

let year = 0, spot = 0, whose = ''
export function mapPage(width: number, render: () => void): Page {
  if (whose !== state.source.id) { whose = state.source.id; year = 0; spot = 0 }
  const { rides, roads } = loaded(), outside = [...rides].reverse().filter(r => !r.indoor && trackOf(r)), back = h('a', { class: 'back', href: go('rides') }, 'Rides and races')
  if (!outside.length) return { hero: hero('ink', back, h('h1', {}, 'Your map'), h('p', { class: 'lead' }, 'Outdoor rides with GPS positions appear here. There are none yet.')), body: [] }
  const { fresh } = knownRoutes(), sum = (x: number[]) => x.reduce((a, b) => a + b, 0), far = (m: number) => `${Math.round(m / measure().per).toLocaleString('en-US')}`
  const years = [...new Set(outside.map(r => r.date.slice(0, 4)))].reverse(), shown = year ? outside.filter(r => r.date.startsWith(String(year))) : outside
  const mid = startOf(wayOfRide(outside[0]!)!), all = drawn(shown, mid), places = regions(all), warm = heat(all, mid); if (spot >= places.length) spot = 0
  const total = sum(all.map(d => d.way.far.at(-1) || 0)), unique = sum(shown.map(r => fresh.get(r.id) ?? 0))

  const H = Math.round(Math.min(640, Math.max(380, width * .56))), W = width, info = h('div', { class: 'map-info', role: 'status' }), when = h('div', { class: 'map-when', hidden: true })
  let picked: Drawn | null = null, ahead: Drawn | undefined, playing = 0
  // The middle part of the rides decides, so that one very long ride does not make the others tiny.
  const group = places[spot]!, edge = (i: 0 | 1 | 2 | 3, share: number) => { const v = group.map(d => d.box[i]).sort((a, b) => a - b); return v[Math.min(v.length - 1, Math.max(0, Math.round(share * (v.length - 1))))]! }, box: Box = [edge(0, .06), edge(1, .06), edge(2, .94), edge(3, .94)]
  const seen = (d: Drawn) => { const [a, b] = map.from(-4, -4), [c, e] = map.from(W + 4, H + 4); return d.box[0] < c && d.box[2] > a && d.box[1] < e && d.box[3] > b }
  const tops = roads.filter(r => !r.indoor && r.climb.detail?.road.length).map((road: Road) => { const p = road.climb.detail!.road.at(-1)!; return { road, x: X(p[1]), y: Y(p[0]) } }).sort((a, b) => b.road.climb.gain - a.road.climb.gain)
  const map = flatMap(W, H, {
    mid, box, label: `Map of ${plural(all.length, 'ride')}`, busy: () => !!playing, touched: stop,
    tracks(g, look) {
      if (playing) return
      // On a map with other roads, an edge sets the ridden ones apart, and those ridden once are not as faint.
      const street = look === 'street', alone = look === 'rides'; if (!alone) for (const [i, d] of warm.entries()) map.line(g, d, street ? '#ffffff' : '#10122a', STEPS[i]![3] + 3.6)
      warm.forEach((d, i) => { const wide = STEPS[i]![3]; map.line(g, d, street ? STEPS[i]![2] : STEPS[alone ? i : Math.max(2, i)]![1], alone ? wide : wide + .8) })
    },
    over(g, look) { if (ahead) map.line(g, ahead, look === 'street' ? '#e4002b' : '#ffffff', 2.8); if (picked) { map.line(g, picked, look === 'street' ? '#ffffff' : '#10122a', 8); map.line(g, picked, look === 'street' ? '#e4002b' : '#7db4ff', 3.8) } },
    tags: room => tops.flatMap(({ road, x: u, y: v }, i) => {
      const [x, y] = map.at(u, v); if (i > 5 && map.sight.size * 6e-7 * road.climb.gain < 60 || x < 0 || y < 0 || x > W || y > H) return []
      const text = road.named || road.part ? road.name : `${height(road.climb.gain)} climb`, wide = 20 + 7 * text.length
      return room([x - wide / 2, y - 28, x + wide / 2, y - 2]) ? [h('a', { class: 'map-climb', href: climbLink(road), style: `left:${x.toFixed(0)}px;top:${y.toFixed(0)}px`, title: `${height(road.climb.gain)}, best ${clock(fastest(road).climb.secs)}` }, text)] : []
    }),
    tap(px, py) { stop(); map.draw(); choose(near(px, py)) }, looked: () => { stop(); if (!picked) hint() }
  })
  map.frame.append(when)

  // ---- what is under the pointer ----
  function near(px: number, py: number): Drawn[] {
    const [x, y] = map.from(px, py), reach = 12 / map.sight.size, lat = latAt(y, 0), lng = lngAt(x, 0), up = Math.abs(latAt(y + reach, 0) - lat), side = reach * 360
    return all.filter(d => { if (x < d.box[0] - reach || x > d.box[2] + reach || y < d.box[1] - reach || y > d.box[3] + reach) return false
      const { lat: A, lng: B } = d.way; for (let i = 1; i < A.length; i++) { const a0 = A[i - 1]! - lat, a1 = A[i]! - lat; if (Math.min(a0, a1) > up || Math.max(a0, a1) < -up) continue; const p = [(B[i - 1]! - lng) / side, a0 / up, (B[i]! - lng) / side, a1 / up] as const, ex = p[2] - p[0], ey = p[3] - p[1], f = Math.max(0, Math.min(1, -(p[0] * ex + p[1] * ey) / (ex * ex + ey * ey || 1))); if (Math.hypot(p[0] + ex * f, p[1] + ey * f) <= 1) return true } return false }).reverse()
  }
  const rideLine = (d: Drawn) => { const r = d.ride, f = r.facts ?? r.basics; return `${distance(d.way.far.at(-1) || 0)}, ${hours((f?.secs ?? r.minutes * 60) / 60)}${r.facts ? `, ${watts(r.facts.watts)}` : ''}` }
  const hint = () => info.replaceChildren(h('p', { class: 'note' }, `Select a road to see the rides that went over it. ${map.look === 'street' ? 'Darker' : 'Brighter'} and wider roads are the ones you ride most.`))
  function choose(found: Drawn[], i = 0) {
    picked = found[i] ?? null; when.hidden = true; map.show(); if (!picked) return hint()
    const step = (to: number, name: string, text: string) => h('button', { type: 'button', class: 'button small quiet', 'aria-label': name, disabled: !found[to], click: () => { choose(found, to); info.querySelectorAll<HTMLButtonElement>('button')[to > i ? 1 : 0]?.focus() } }, text)
    info.replaceChildren(h('div', { class: 'map-pick' }, h('div', {}, h('b', {}, found.length > 1 ? `${found.length} rides went over this road` : 'One ride went over this road'), h('p', {}, h('a', { href: go(`ride/${picked.ride.id}`) }, picked.ride.name), `, ${day(picked.ride.date, true)}. ${rideLine(picked)}`)), found.length > 1 ? h('div', { class: 'map-step' }, step(i - 1, 'Newer ride', '←'), h('span', {}, `${i + 1} of ${found.length}`), step(i + 1, 'Older ride', '→')) : null))
  }

  // ---- the map growing, ride by ride ----
  const play = h('button', { type: 'button', class: 'button small', click: () => playing ? (stop(), map.draw()) : run() }, 'Watch it grow')
  function stop() { if (!playing) return; cancelAnimationFrame(playing); playing = 0; ahead = undefined; when.hidden = true; play.textContent = 'Watch it grow' }
  function run() {
    picked = null; hint(); playing = 1; map.draw(); play.textContent = 'Stop'; when.hidden = false
    const g = map.sheet, light = all.length > 400 ? .14 : all.length > 80 ? .22 : .5, street = map.look === 'street'
    const lay = (d: Drawn) => { g.globalCompositeOperation = street ? 'multiply' : 'lighter'; g.globalAlpha = light; map.line(g, d, street ? '#9552cd' : '#ffb52e', street ? 2.2 : 1.7); g.globalAlpha = 1; g.globalCompositeOperation = 'source-over' }
    const list = all.filter(seen), secs = Math.min(16, Math.max(5, list.length / 14)); let done = 0, begin = 0, roadsSoFar = 0
    const tick = (now: number) => {
      if (!map.el.isConnected) { playing = 0; return }
      begin ||= now; const until = Math.min(list.length, Math.ceil((now - begin) / 1000 / secs * list.length)); for (; done < until; done++) { lay(list[done]!); roadsSoFar += fresh.get(list[done]!.ride.id) ?? 0 }
      ahead = list[done - 1]; map.show(); const last = ahead; if (last) { when.replaceChildren(h('b', {}, month(last.ride.date)), h('span', {}, `${plural(done, 'ride')}, ${far(roadsSoFar)} ${measure().farLong} of roads`)) }
      if (done < list.length) playing = requestAnimationFrame(tick); else { playing = 0; ahead = undefined; map.draw(); play.textContent = 'Watch it again' }
    }
    playing = requestAnimationFrame(tick)
  }

  hint()
  const elsewhere = places.length > 1 && pills<string>('Region', String(spot), places.slice(0, 7).map((g, i): [string, string] => [String(i), i ? `${plural(g.length, 'ride')}, ${month(g.at(-1)!.ride.date)}` : `Most rides, ${g.length.toLocaleString('en-US')}`]), k => { spot = Number(k); render() })
  return { title: 'Your map', hero: hero('ink', back, h('div', { class: 'rides-title' }, h('h1', {}, 'Your map'), figures([all.length.toLocaleString('en-US'), all.length === 1 ? 'outdoor ride' : 'outdoor rides'], [far(total), `${measure().farLong} ridden`], [far(unique), `${measure().farLong} of ${year ? 'new' : 'different'} roads`]))),
    body: [years.length > 1 && pills<string>('Year', String(year), [['0', 'All years'], ...years.map((y): [string, string] => [y, y])], k => { year = Number(k); spot = 0; render() }), elsewhere, map.el, h('div', { class: 'map-bar' }, play, info), routeCards(width),
      note(`A road counts once for ${year ? 'the year it was new' : 'the total'}, however often you ride it. Indoor rides and rides without GPS are left out.`)] }
}
