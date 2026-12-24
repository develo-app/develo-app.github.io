// The training calendar and the best-power curve.
import type { RideSummary } from '../calc/evaluate.ts'
import { EFFORTS } from '../calc/facts.ts'
import { groupBy } from '../calc/stats.ts'
import { day } from '../words.ts'
import { h, s } from './dom.ts'
import type { Kind } from './draw.ts'
import { explore } from './draw-now.ts'
import { KIND, kindOf } from './draw.ts'
import { hours, span } from './format.ts'
import { rideNote } from './plots.ts'
import { go } from './shared.ts'

/** Six weeks, Monday to Sunday. A bigger circle is a longer day, and the color is the hardest kind of ride. */
export function calendar(rides: RideSummary[], today: string): HTMLElement {
  const end = Date.parse(today), dow = (new Date(end).getUTCDay() + 6) % 7, monday = end - dow * 864e5, since = new Date(monday - 35 * 864e5).toISOString().slice(0, 10), near = rides.filter(r => r.date >= since && r.date <= today), order: Kind[] = ['race', 'workout', 'easy']
  const sumOf = (x: RideSummary[]) => x.reduce((a, r) => a + r.minutes, 0), longest = Math.max(60, ...[...groupBy(near, r => r.date).values()].map(sumOf))
  const rows = Array.from({ length: 6 }, (_, k) => monday - (5 - k) * 7 * 864e5).map((m, k) => {
    const days = Array.from({ length: 7 }, (_, d) => { const date = new Date(m + d * 864e5).toISOString().slice(0, 10), x = near.filter(r => r.date === date); return { date, x, min: sumOf(x) } }), total = `${(days.reduce((a, d) => a + d.min, 0) / 60).toFixed(1)} h`
    return h('tr', { class: k === 5 ? 'now-this' : '' }, h('th', { scope: 'row' }, day(days[0]!.date), h('span', { class: 'now-under' }, total)), ...days.map(d => {
      const css = d.date === today ? 'now-today' : ''
      if (!d.x.length) return h('td', { class: css }, d.date <= today && h('span', { class: 'off' }))
      const main = [...d.x].sort((a, b) => order.indexOf(kindOf(a)) - order.indexOf(kindOf(b)) || b.minutes - a.minutes)[0]!, kind = kindOf(main), size = Math.round(14 + 22 * Math.sqrt(d.min / longest)), what = `${day(d.date)}: ${hours(Math.round(d.min))}. ${KIND[kind]}: ${main.name}${d.x.length > 1 ? `, and ${d.x.length - 1} more` : ''}`
      return h('td', { class: css }, h('a', { href: go(`ride/${main.id}`), title: what, 'aria-label': what, class: 'now-day' }, h('span', { class: `day ${kind}`, style: `width:${size}px;height:${size}px` }, kind === 'race' ? 'R' : kind === 'workout' ? 'W' : '')))
    }), h('td', { class: 'now-total' }, total))
  })
  return h('table', { class: 'now-calendar' }, h('thead', {}, h('tr', {}, h('th', {}, h('span', { class: 'hide' }, 'Week of')), ...['M', 'T', 'W', 'T', 'F', 'S', 'S'].map(d => h('th', { scope: 'col' }, d)), h('th', { class: 'now-total', scope: 'col' }, 'Total'))), h('tbody', {}, ...rows))
}

/** Best power by how long it was held. Points lead to the ride. */
export interface Curve { name: string; css: string; points: { secs: number; watts: number; href?: string; note: string; /** Where it was ridden. */ indoor?: boolean }[] }

const held = (secs: number) => secs < 60 ? `${secs} s` : `${secs / 60} min`
/** Durations along the bottom, evenly spaced. On a narrow screen the unit goes on its own line. */
function durations(svg: Element, secs: number[], X: (secs: number) => number, y: number, room: number) {
  for (const v of secs) if (room >= 54) svg.append(s('text', { x: X(v), y, class: 'tick', 'text-anchor': 'middle' }, held(v))); else held(v).split(' ').forEach((t, i) => svg.append(s('text', { x: X(v), y: y + i * 14 - 8, class: 'tick', 'text-anchor': 'middle' }, t)))
}

/** Equal steps up the side are equal percentages, so long efforts stay as readable as sprints.
 *  With two lines, the first is the older one: dashed gold with open dots, against solid blue. Each is named at its end. */
export function powerCurve(curves: Curve[], width: number, places = false): HTMLElement {
  const H = 300, m = { l: 46, r: 12, t: 26, b: 44 }, shown = curves.map((c, i) => ({ ...c, css: curves.length < 2 ? c.css : i ? 'easy' : 'gold now-older', points: c.points.filter(p => p.watts > 0) })), two = shown.filter(c => c.points.length).length > 1, all = shown.flatMap(c => c.points); if (!all.length) return h('p', { class: 'note' }, 'There are no rides with power to show.')
  const secs = [...new Set(all.map(v => v.secs))].sort((x, y) => x - y), room = (width - m.l - m.r) / secs.length, lo = Math.log(Math.min(...all.map(p => p.watts)) * (two ? 0.72 : 0.88)), hi = Math.log(Math.max(...all.map(p => p.watts)) * 1.1)
  const X = (v: number) => m.l + (secs.indexOf(v) + 0.5) * room, Y = (v: number) => H - m.b - (Math.log(v) - lo) / (hi - lo || 1) * (H - m.t - m.b), svg = s('svg', { viewBox: `0 0 ${width} ${H}`, width, height: H, role: 'group', 'aria-label': 'Best power by duration' }), tip = h('div', { class: 'tip', hidden: true })
  let last = Infinity
  for (const v of [25, 50, 75, 100, 150, 200, 250, 300, 400, 600, 800, 1000, 1500, 2000]) { if (Math.log(v) < lo || Math.log(v) > hi || last - Y(v) < 24) continue; last = Y(v); svg.append(s('line', { x1: m.l, x2: width - m.r, y1: Y(v), y2: Y(v), class: 'grid' }), s('text', { x: m.l - 8, y: Y(v) + 4, class: 'tick', 'text-anchor': 'end' }, v.toLocaleString('en-US'))) }
  durations(svg, secs, X, H - 14, room)
  for (const c of shown) svg.append(s('polyline', { points: c.points.map(p => `${X(p.secs)},${Y(p.watts)}`).join(' '), class: `curve ${c.css}` }))
  for (const c of shown) for (const p of c.points) {
    const x = X(p.secs), y = Y(p.watts), show = () => { tip.replaceChildren(h('b', {}, `${Math.round(p.watts)} W for ${span(p.secs)}`), h('br'), p.note); tip.hidden = false; tip.style.left = `${Math.min(Math.max(x, 90), width - 90)}px`; tip.style.top = `${y > 100 ? y - 72 : y + 14}px` }, hide = () => { tip.hidden = true }, open = () => { if (p.href) location.hash = p.href }
    svg.append(s('g', { class: `pt ${c.css}`, tabindex: 0, role: p.href ? 'link' : 'img', 'aria-label': `${c.name}: ${Math.round(p.watts)} watts for ${span(p.secs)}. ${p.note}`, pointerenter: show, pointerleave: hide, focus: show, blur: hide, click: open, keydown: (e: KeyboardEvent) => { if (e.key === 'Enter') open() } }, s('circle', { cx: x, cy: y, r: 12, class: 'hit' }), s('circle', { cx: x, cy: y, r: 4.5 })))
    // The higher of two values is written above its dot and the lower one below.
    const others = shown.filter(o => o !== c).flatMap(o => o.points.filter(q => q.secs === p.secs).map(q => q.watts)), under = others.some(w => w > p.watts)
    if (!others.some(w => w === p.watts) || c === shown[0]) svg.append(s('text', { x, y: under ? y + 20 : y - 11, class: 'value now-halo', 'text-anchor': 'middle' }, `${Math.round(p.watts)}`))
    if (places) svg.append(s('text', { x, y: y + 22, class: 'tick now-halo', 'text-anchor': 'middle' }, setting(p.indoor, room)))
  }
  if (two) {
    const ends = shown.filter(c => c.points.length).map(c => ({ c, p: c.points.at(-1)! })).sort((a, b) => b.p.watts - a.p.watts || b.p.secs - a.p.secs)
    ends.forEach(({ c, p }, i) => { const longest = p.secs === secs.at(-1), name = c.name.split(',')[0]!, from = longest ? width - m.r - name.length * 7.6 : X(p.secs) - name.length * 3.8, ys = c.points.filter(q => q === p || X(q.secs) > from - 16).map(q => Y(q.watts)); svg.append(s('text', { x: longest ? width - m.r : X(p.secs), y: i ? Math.max(...ys) + 38 : Math.min(...ys) - 29, class: `now-end now-halo ${c.css}`, 'text-anchor': longest ? 'end' : 'middle' }, name)) })
  }
  return h('div', { class: 'chart' }, h('ul', { class: 'key' }, ...shown.map(c => h('li', {}, h('i', { class: `line ${c.css}` }), c.name)), h('li', { class: 'unit' }, 'Watts')), svg, tip)
}

const setting = (indoor: boolean | undefined, room = 99) => room >= 54 ? indoor ? 'indoors' : 'outdoors' : indoor ? 'in' : 'out'

/** The best of the last weeks as a share of the best ever, with the watts of both written in.
 *  `where` is " indoors" or " outdoors", or empty when both are mixed. Then each best says where it was ridden. */
export function bestShare(best: Curve, recent: Curve, width: number, where: string): HTMLElement {
  if (!best.points.length) return h('p', { class: 'note' }, 'There are no rides with power to show.')
  const H = where ? 274 : 290, both = !where, up = both ? 16 : 0, m = { l: 50, r: 10, t: 44 + up, b: 44 }, room = (width - m.l - m.r) / best.points.length, wide = room >= 100, pairs = best.points.map((b, i) => { const r = recent.points.find(p => p.secs === b.secs); return { b, r, share: r ? 100 * r.watts / b.watts : NaN, x: m.l + (i + 0.5) * room } }), shares = pairs.map(p => p.share).filter(Number.isFinite)
  const lo = Math.max(0, Math.min(90, Math.floor((Math.min(100, ...shares) - 2) / 10) * 10)), step = [5, 10, 20, 25].find(k => (100 - lo) / k <= 4) ?? 50, Y = (v: number) => H - m.b - (v - lo) / (100 - lo) * (H - m.t - m.b), X = (secs: number) => pairs.find(p => p.b.secs === secs)!.x
  const svg = s('svg', { viewBox: `0 0 ${width} ${H}`, width, height: H, role: 'group', 'aria-label': `Best power of the last six weeks${where} as a share of your best ever. Use the arrow keys to read each duration.` }), num = (v: number) => Math.round(v).toLocaleString('en-US') + (wide ? ' W' : '')
  for (let v = 100; v >= lo; v -= step) svg.append(s('line', { x1: m.l, x2: width - m.r, y1: Y(v), y2: Y(v), class: v === 100 ? 'now-full' : 'grid' }), s('text', { x: m.l - 8, y: Y(v) + 4, class: 'tick', 'text-anchor': 'end' }, `${v}%`))
  durations(svg, best.points.map(p => p.secs), X, H - 14, room)
  const seen = pairs.filter(p => p.r); svg.append(s('polyline', { points: seen.map(p => `${p.x},${Y(p.share)}`).join(' '), class: 'curve easy' }))
  for (const p of pairs) {
    const top = !!p.r && p.r.watts >= p.b.watts
    svg.append(s('text', { x: p.x, y: Y(100) - 16, class: 'value', 'text-anchor': 'middle' }, num(p.b.watts)))
    if (both) svg.append(s('text', { x: p.x, y: Y(100) - 32, class: 'tick', 'text-anchor': 'middle' }, setting(p.b.indoor, room)))
    svg.append(s('circle', { cx: p.x, cy: Y(100), r: top ? 8 : 5, class: top ? 'now-mark' : 'now-open' }))
    if (p.r && !top) svg.append(s('circle', { cx: p.x, cy: Y(p.share), r: 6, class: 'now-recent' }), s('text', { x: p.x, y: Y(p.share) + 23, class: 'value now-blue now-halo', 'text-anchor': 'middle' }, num(p.r.watts)))
  }
  const tip = explore(svg, pairs.map(p => ({ x: p.x, y: p.r ? Y(p.share) : Y(100), title: `${Math.round((p.r ?? p.b).watts)} W for ${span(p.b.secs)}`, note: p.r ? p.r.watts >= p.b.watts ? `Your best${where || `, ridden ${setting(p.r.indoor)}`}. ${p.r.note}` : `${Math.round(p.share)}% of your best${where}. ${both ? `Ridden ${setting(p.r.indoor)}. ` : ''}${p.r.note}` : p.b.note, href: (p.r ?? p.b).href })), width)
  return h('div', { class: 'chart' }, h('ul', { class: 'key' }, h('li', {}, h('i', { class: 'line gold now-older' }), `Your best ever${where}`), h('li', {}, h('i', { class: 'line easy' }), `Last six weeks${where}`), h('li', {}, h('i', { class: 'dot now-mark' }), 'Best ever, set in the last six weeks'), !wide && h('li', {}, 'Values are in watts')), svg, tip)
}

export const curve = (name: string, css: string, rides: RideSummary[]): Curve => ({ name, css, points: EFFORTS.flatMap(secs => {
  let best: { r: RideSummary; w: number } | null = null
  for (const r of rides) { const w = r.facts?.efforts.find(e => e.secs === secs)?.watts; if (w && w > 0 && (!best || w > best.w)) best = { r, w } }
  return best ? [{ secs, watts: best.w, href: go(`ride/${best.r.id}`), indoor: best.r.indoor, note: rideNote(best.r.date, best.r.name) }] : []
}) })
