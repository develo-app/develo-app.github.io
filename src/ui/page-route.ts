// One route and every time it was ridden. The rider picks some of those rides, and they start together on the map.
import { movingOf, wayOfRide } from '../calc/routes.ts'
import type { RideSummary } from '../calc/evaluate.ts'
import { partsOf, placeOf, raceOf, standing, timeAt, type Race } from '../calc/route-race.ts'
import { day, month } from '../words.ts'
import './css/route.css'
import { h, s } from './dom.ts'
import { bpm, clock, distance, fromMiles, measure, speed, watts } from './format.ts'
import { flatMap, lineOf, startOf } from './flat-map.ts'
import { isTimed } from './page-rides.ts'
import { drawDot, placeAt } from './ride-map.ts'
import { ridePlay } from './ride-play.ts'
import { knownRoutes, quickest, routeName } from './routes.ts'
import { figures, go, hero, note, part, pills, table, type Page } from './shared.ts'
import type { Box } from './streets.ts'

/** Colors for dark and light maps. A color stays with a ride for as long as it is chosen. The number says the same, for whoever cannot tell two colors apart. */
const DARK = ['#338ced', '#e76624', '#00a888', '#d28e05', '#e24d8b', '#0aac23', '#9887ef', '#eb6263'], LIGHT = ['#257de0', '#f47230', '#00b894', '#f2a600', '#ee7fac', '#008a17', '#6a4ce2', '#ec4647'], MOST = DARK.length, YELLOW = 3
/** The chosen rides by route, each in the slot of its color. A route is known by its oldest ride. */
const chosen = new Map<string, (string | null)[]>()
const badge = (slot: number) => h('span', { class: `route-badge r${slot + 1}` }, String(slot + 1))
const PARTS = 5

export function routePage(id: string, width: number): Page {
  const route = knownRoutes().of.get(id), back = h('a', { class: 'back', href: go('map') }, 'Your map'), all = route ? route.rides.filter(r => isTimed(r) && wayOfRide(r)) : []
  if (!route || all.length < 2) return { hero: hero('ink', back, h('h1', {}, 'No other ride on this route'), h('p', { class: 'lead' }, 'A route needs two rides over the same roads, in the same direction, that were recorded every second.')), body: [] }
  const name = routeName(route), best = quickest({ ...route, rides: all }), key = route.rides.at(-1)!.id, opened = all.find(r => r.id === id)
  const ranked = [...all].sort((a, b) => movingOf(a) - movingOf(b)), byYear = [...new Set(all.map(r => r.date.slice(0, 4)))].map(y => ranked.find(r => r.date.startsWith(y))!)
  const pick = (rides: (RideSummary | undefined)[]) => { const ids = [...new Set(rides.flatMap(r => r ? [r.id] : []))].slice(0, MOST), was = chosen.get(key) ?? [], out: (string | null)[] = Array.from({ length: MOST }, (_, i) => was[i] && ids.includes(was[i]!) ? was[i]! : null); for (const v of ids) if (!out.includes(v)) out[out.indexOf(null)] = v; chosen.set(key, out) }
  // A ride that brought the rider here is part of the race. The first time, the best and the latest ride are its rivals.
  const slots = () => chosen.get(key)!, count = () => slots().filter(Boolean).length
  if (!chosen.has(key)) pick([opened, best, all[0], ranked[1], ranked[2]].filter((r, i, x) => r && x.indexOf(r) === i).slice(0, 3)); else if (opened && !slots().includes(id) && count() < MOST) slots()[slots().indexOf(null)] = id

  let race: Race, slotOf: number[] = [], now: number | null = null, hands: ReturnType<typeof ridePlay> | null = null, chart: ReturnType<typeof gapChart> | null = null
  const wideEnough = width >= 900, side = wideEnough ? 330 : 0, W = side ? width - side - 24 : width, H = Math.round(Math.min(540, Math.max(320, W * .58)))
  const lead = wayOfRide(best)!, mid = startOf(lead), ways = new Map(all.map(r => [r.id, lineOf(wayOfRide(r)!, mid)])), box = [...ways.values()].reduce<Box>((b, l) => [Math.min(b[0], l.box[0]), Math.min(b[1], l.box[1]), Math.max(b[2], l.box[2]), Math.max(b[3], l.box[3])], [Infinity, Infinity, -Infinity, -Infinity])
  const map = flatMap(W, H, {
    mid, box, calm: true, label: `Map of ${name}`,
    tracks(g, look) { const street = look === 'street'; for (const r of race.rides) map.line(g, ways.get(r.id)!, street ? '#ffffff' : '#10122a', 7.5); for (const r of race.rides) map.line(g, ways.get(r.id)!, street ? '#59628a' : '#bcc7f7', 3) },
    over(g, look) {
      const second = now ?? 0, colors = look === 'street' ? LIGHT : DARK, order = standing(race, second).reverse()
      // The first rider is drawn last and lies on top.
      for (const v of order) { const p = placeAt(race.ways[v.index]!, Math.min(second, race.times[v.index]!.at(-1)!)), slot = slotOf[v.index]!; if (p) drawDot(map, g, p, colors[slot]!, '#ffffff', 11, String(slot + 1), slot === YELLOW ? '#12142b' : '#ffffff') }
    }
  })

  const tower = h('ol', { class: 'route-tower' }), title = h('div', { class: 'route-now' }), play = h('div', { class: 'route-play' }), side2 = h('div', { class: 'route-side' }, title, tower), gaps = h('div', { class: 'route-gaps' }), parts = h('div'), list = h('div', { class: 'route-list' }), quick = h('div', { class: 'route-quick' })
  let rows: HTMLElement[] = []; const ROW = 58
  const gapText = (v: number) => v < .5 ? 'Even' : `+${clock(v)}`
  function tell() {
    const end = now === null || now >= race.last, order = standing(race, end ? race.last : now!), n = race.places.length - 1
    title.replaceChildren(h('b', {}, end ? 'Finish' : clock(now!)), h('span', {}, end ? `${distance(route!.meters)}` : `${distance(route!.meters * order[0]!.place / n)} of ${distance(route!.meters)}`))
    order.forEach((v, i) => { const el = rows[v.index]!, done = v.place >= n; el.style.transform = `translateY(${i * ROW}px)`; el.lastElementChild!.replaceChildren(h('b', {}, i ? gapText(v.behind) : end ? clock(race.times[v.index]!.at(-1)!) : 'First'), h('span', {}, done && !end ? 'finished' : i && end ? clock(race.times[v.index]!.at(-1)!) : i ? 'behind' : '')) })
  }
  function moment(second: number | null, moving = false) {
    now = second
    if (moving && map.el.isConnected) { const first = standing(race, second!)[0]!, p = placeAt(race.ways[first.index]!, second!); if (p) map.follow(...p) }
    if (map.el.isConnected) map.show(); tell(); chart?.at(second)
  }

  function update() {
    const picked = slots().flatMap((v, slot) => { const r = v && all.find(x => x.id === v); return r ? [{ r, slot }] : [] }); race = raceOf(picked.map(p => p.r))!; slotOf = picked.map(p => p.slot); now = null; hands?.pause()
    rows = race.rides.map((r, i) => h('li', {}, badge(slotOf[i]!), h('a', { href: go(`ride/${r.id}`) }, h('b', {}, day(r.date, true)), h('span', {}, r.name)), h('div', { class: 'route-gap' }))); tower.style.height = `${rows.length * ROW}px`; tower.replaceChildren(...rows)
    hands = ridePlay(0, Math.ceil(race.last), 1, title, () => {}, () => moment(null), i => moment(i, true)); play.replaceChildren(hands.el)
    chart = gapChart(race, slotOf, route!.meters, width, second => hands!.seek(second), () => hands!.playing()); gaps.replaceChildren(chart.el)
    const time = partsOf(race, PARTS), long = route!.meters / PARTS, unit = measure().per, least = time[0]!.map((_, i) => Math.min(...time.map(t => t[i]!)))
    parts.replaceChildren(table(['Ride', ...time[0]!.map((_, i) => `${(long * i / unit).toFixed(1)} to ${distance(long * (i + 1))}`)], race.rides.map((r, i) => [h('span', { class: 'route-who' }, badge(slotOf[i]!), day(r.date, true)), ...time[i]!.map((v, k) => h('span', { class: Math.round(v) === Math.round(least[k]!) ? 'route-best' : '' }, clock(v), Math.round(v) === Math.round(least[k]!) ? race.rides.length > 1 && h('small', {}, 'fastest') : h('small', {}, `+${clock(v - least[k]!)}`)))])))
    drawList(); tell(); if (map.el.isConnected) map.draw()
  }
  const same = (rides: RideSummary[]) => rides.length === count() && rides.every(r => slots().includes(r.id))
  let shown = 25
  function drawList() {
    const sets: [string, RideSummary[]][] = [['Fastest three', ranked.slice(0, 3)], ['Latest three', all.slice(0, 3)], ...(byYear.length > 1 ? [['Best of each year', byYear.slice(0, MOST)] as [string, RideSummary[]]] : [])], full = count() >= MOST, focus = (document.activeElement as HTMLElement | null)?.dataset.ride
    quick.replaceChildren(pills('Which rides', sets.find(v => same(v[1]))?.[0] ?? '', sets.filter(v => v[1].length > 1).map(v => [v[0], v[0]]), k => { pick(sets.find(v => v[0] === k)![1]); update() }), h('button', { type: 'button', class: 'more', click: () => { const at = list.closest('section')!; at.scrollIntoView({ behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' }); list.querySelector('input')?.focus({ preventScroll: true }) } }, 'Choose rides'), h('span', { class: 'note', role: 'status' }, full ? `${MOST} is the most at once. Take one out to add another.` : `${count()} of ${all.length} chosen, up to ${MOST} at once.`))
    list.replaceChildren(table(['', 'Ride', 'Riding time', 'To your best', 'Speed', 'Power', 'Heart rate'], ranked.slice(0, shown).map(r => {
      const slot = slots().indexOf(r.id), on = slot >= 0, f = r.facts ?? r.basics, gap = movingOf(r) - movingOf(best)
      return [h('label', { class: 'route-pick' }, h('input', { type: 'checkbox', 'data-ride': r.id, checked: on, disabled: on ? count() < 2 : full, 'aria-label': `${day(r.date, true)}, ${clock(movingOf(r))}`, change: () => { if (on) slots()[slot] = null; else slots()[slots().indexOf(null)] = r.id; update() } }), on ? badge(slot) : h('span', { class: 'route-badge' })),
        h('span', {}, h('a', { href: go(`ride/${r.id}`) }, day(r.date, true)), h('small', {}, r.name)), h('b', {}, clock(movingOf(r))), gap >= .5 ? `+${clock(gap)}` : 'Your best', f && f.miles > 0 ? speed(fromMiles(f.miles) / (movingOf(r) / 3600)) : 'None', r.facts ? watts(r.facts.watts) : 'None', f ? bpm(f.hr) : 'None']
    })), ranked.length > shown ? h('button', { type: 'button', class: 'button quiet', click: () => { shown = Infinity; drawList() } }, `Show all ${ranked.length}`) : '')
    if (focus) list.querySelector<HTMLElement>(`[data-ride="${CSS.escape(focus)}"]`)?.focus({ preventScroll: true })
  }
  update()

  return { title: name, hero: hero('ink', back, h('div', { class: 'rides-title' }, h('h1', {}, name), figures([String(all.length), 'times'], [clock(movingOf(best)), `best, ${month(best.date)}`], [distance(route.meters), 'long']))), body: [
    quick, h('div', { class: 'route-race', style: side ? `grid-template-columns: minmax(0, 1fr) ${side}px` : '' }, h('div', {}, map.el, play), side2),
    part('Where the gaps opened', h('p', {}, 'The flat line is the fastest of the chosen rides. A line that falls is losing time to it, and a line that rises is winning time back. Move along the chart to see that place on the map.'), gaps),
    part('Part by part', h('p', {}, 'The route in five equal parts. The fastest time on each part is marked.'), parts),
    part('Every time you rode it', h('p', {}, 'Choose the rides to compare.'), list),
    note('Rides count as the same route when they start near each other and follow the same roads in the same direction. Stops do not count. Wind and group riding change the speed from day to day, so compare the power as well. GPS positions can be off by a few seconds.')] }
}

/** How far each ride was behind or ahead of the fastest one, along the route. */
function gapChart(race: Race, slotOf: number[], long: number, width: number, seek: (second: number) => void, playing: () => boolean): { el: HTMLElement; at(second: number | null): void } {
  const m = { l: 66, r: 30, t: 14, b: 26 }, H = 300, n = race.places.length - 1, base = race.times[race.best]!, wide = width - m.l - m.r
  // A little smoothing, because a position is kept every five seconds only.
  const gap = race.times.map(t => { const g = t.map((v, i) => base[i]! - v); return g.map((_, i) => { const k = Math.min(3, i, n - i); let sum = 0; for (let j = i - k; j <= i + k; j++) sum += g[j]!; return sum / (2 * k + 1) }) })
  const all = gap.flat(), high = Math.max(...all), low = Math.min(...all), step = [5, 10, 15, 30, 60, 120, 300, 600, 900, 1800, 3600].find(v => (high - low) / v <= 5) ?? 7200, hi = Math.max(0, Math.ceil(high / step - .05) * step), lo = Math.min(hi - step, Math.floor(low / step + .05) * step)
  const x = (p: number) => m.l + p / n * wide, y = (v: number) => m.t + (hi - v) / (hi - lo) * (H - m.t - m.b), svg = s('svg', { viewBox: `0 0 ${width} ${H}`, width, height: H, class: 'route-chart', tabindex: 0, role: 'img', 'aria-label': `Gaps to the fastest ride along the route. At the finish: ${race.rides.map((r, i) => `${day(r.date, true)}, ${i === race.best ? 'fastest' : `${clock(-gap[i]![n]!)} behind`}`).join('; ')}.` })
  // The hills of the route lie behind the lines, where the fastest ride has them.
  const f = race.rides[race.best]!.facts ?? race.rides[race.best]!.basics, feet = f?.trace.feet ?? [], land = race.places.map((_, i) => feet[Math.min(feet.length - 1, Math.floor(base[i]! / (f?.trace.step ?? 1)))] ?? NaN), known = land.filter(v => Number.isFinite(v))
  if (known.length > n * .8) { const a = Math.min(...known), b = Math.max(...known, a + 200); svg.append(s('polygon', { class: 'route-land', points: `${x(0)},${H - m.b} ${land.flatMap((v, i) => Number.isFinite(v) ? [`${x(i).toFixed(1)},${(H - m.b - 6 - (v - a) / (b - a) * (H - m.t - m.b) * .42).toFixed(1)}`] : []).join(' ')} ${x(n)},${H - m.b}` })) }
  for (let v = hi; v >= lo; v -= step) svg.append(s('line', { x1: m.l, x2: width - m.r, y1: y(v), y2: y(v), class: v ? 'grid' : 'route-zero' }), s('text', { x: m.l - 10, y: y(v) + 4, class: 'tick', 'text-anchor': 'end' }, v ? `${v > 0 ? '+' : '−'}${clock(Math.abs(v))}` : 'Fastest'))
  const unit = measure().per, every = [1, 2, 5, 10, 20, 50, 100].find(k => long / unit / k <= wide / 80) ?? 200; for (let k = 0; k * unit <= long; k += every) svg.append(s('text', { x: x(k * unit / long * n), y: H - 6, class: 'tick', 'text-anchor': k ? 'middle' : 'start' }, k ? `${k} ${measure().far}` : 'Start'))
  const cursor = s('line', { y1: m.t, y2: H - m.b, class: 'route-cursor', visibility: 'hidden' }); svg.append(cursor)
  const dots = race.rides.map((_, i) => { const c = `r${slotOf[i]! + 1}`; svg.append(s('polyline', { class: `route-line ${c}`, points: gap[i]!.map((v, k) => `${x(k).toFixed(1)},${y(v).toFixed(1)}`).join(' ') })); return s('g', { class: `route-dot ${c}` }, s('circle', { r: 9 }), s('text', { y: 4, 'text-anchor': 'middle' }, String(slotOf[i]! + 1))) }); svg.append(...dots)
  /** Numbers that would lie on each other are moved apart at the finish. */
  function rest() {
    cursor.setAttribute('visibility', 'hidden'); const ends = dots.map((el, i) => ({ el, y: y(gap[i]![n]!) })).sort((a, b) => a.y - b.y); ends.forEach((v, i) => { if (i) v.y = Math.max(v.y, ends[i - 1]!.y + 19) }); const over = (ends.at(-1)?.y ?? 0) - (H - m.b); if (over > 0) for (let i = ends.length - 1, most = H - m.b; i >= 0; i--, most -= 19) ends[i]!.y = Math.min(ends[i]!.y, most)
    for (const v of ends) v.el.setAttribute('transform', `translate(${x(n) + 14},${v.y.toFixed(1)})`)
  }
  function at(second: number | null) {
    if (second === null) return rest(); let first = 0
    dots.forEach((el, i) => { const p = placeOf(race.times[i]!, second), k = Math.min(n - 1, Math.floor(p)); first = Math.max(first, p); el.setAttribute('transform', `translate(${x(p).toFixed(1)},${y(gap[i]![k]! + (gap[i]![k + 1]! - gap[i]![k]!) * (p - k)).toFixed(1)})`) })
    cursor.setAttribute('x1', String(x(first))); cursor.setAttribute('x2', String(x(first))); cursor.setAttribute('visibility', 'visible')
  }
  // A place on the chart is the moment when the first of the rides got there.
  let spot = 0; const to = (p: number) => { spot = Math.max(0, Math.min(n, p)); seek(Math.min(...race.times.map(t => timeAt(t, spot)))) }, hand = (e: Event) => { const b = svg.getBoundingClientRect(); to((((e as PointerEvent).clientX - b.left) * width / b.width - m.l) / wide * n) }
  svg.addEventListener('pointerdown', hand); svg.addEventListener('pointermove', e => { const p = e as PointerEvent; if (p.buttons || p.pointerType === 'mouse' && !playing()) hand(e) })
  svg.addEventListener('keydown', e => { const k = (e as KeyboardEvent).key, by = k === 'ArrowRight' ? n / 60 : k === 'ArrowLeft' ? -n / 60 : 0; if (by) { e.preventDefault(); to(spot + by) } })
  rest(); return { el: h('div', {}, svg), at }
}
