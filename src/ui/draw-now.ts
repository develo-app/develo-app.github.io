// Pictures for the Now page: the headline, this week against a usual one, and recent highlights.
import { isBase, isRecent, mondayOf } from '../calc/answer.ts'
import type { Comparison, Result, RideSummary } from '../calc/evaluate.ts'
import { mean, sum } from '../calc/stats.ts'
import { day } from '../words.ts'
import { h, s } from './dom.ts'
import { kindOf } from './draw.ts'
import { hours } from './format.ts'
import { go } from './shared.ts'
import { AXIS, timeAxis } from './time-axis.ts'

export const DAYS = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday']
export const dated = (ms: number) => new Date(ms).toISOString().slice(0, 10)
/** Whole minutes first, so an average never reads as "9 h 60 min". */
export const time = (min: number) => hours(Math.round(min))

export interface Spot { x: number; y: number; title: string; note: string; href?: string }

/** Shows the nearest spot for a mouse, a finger, or the arrow keys. With a finger, the second tap opens it. */
export function explore(svg: Element, spots: Spot[], width: number): HTMLElement {
  const tip = h('div', { class: 'tip', role: 'status', hidden: true }), ring = s('circle', { r: 9, class: 'now-ring', visibility: 'hidden' }); let at = -1, ready = false
  const show = (i: number) => { const p = spots[i]!; at = i; ring.setAttribute('cx', String(p.x)); ring.setAttribute('cy', String(p.y)); ring.setAttribute('visibility', 'visible'); tip.replaceChildren(h('b', {}, p.title), h('br'), p.note); tip.hidden = false; tip.style.left = `${Math.min(Math.max(p.x, 88), width - 88)}px`; tip.style.top = p.y > 96 ? `${p.y - 14}px` : `${p.y + 16}px`; tip.classList.toggle('now-above', p.y > 96); svg.classList.toggle('now-opens', !!p.href) }
  const hide = () => { at = -1; tip.hidden = true; ring.setAttribute('visibility', 'hidden') }, open = () => { const to = spots[at]?.href; if (to) location.hash = to }
  const near = (e: PointerEvent) => { const b = svg.getBoundingClientRect(), k = width / b.width, x = (e.clientX - b.left) * k, y = (e.clientY - b.top) * k; return spots.reduce((a, p, i) => { const d = Math.hypot(p.x - x, (p.y - y) / 3); return d < a[1] ? [i, d] as [number, number] : a }, [0, Infinity] as [number, number])[0] }
  if (!spots.length) return tip
  svg.append(ring); svg.setAttribute('tabindex', '0')
  const on = (type: string, f: (e: any) => void) => svg.addEventListener(type, f)
  on('pointermove', (e: PointerEvent) => { if (e.pointerType === 'mouse') show(near(e)) }); on('pointerdown', (e: PointerEvent) => { const i = near(e); ready = e.pointerType === 'mouse' || i === at; show(i) }); on('click', () => { if (ready) open() })
  on('pointerleave', (e: PointerEvent) => { if (e.pointerType === 'mouse') hide() }); on('blur', hide); on('focus', () => { if (at < 0 && svg.matches(':focus-visible')) show(spots.length - 1) })
  on('keydown', (e: KeyboardEvent) => { const to = { ArrowRight: at + 1, ArrowLeft: at - 1, Home: 0, End: spots.length - 1 }[e.key]; if (to !== undefined) { e.preventDefault(); show(Math.min(Math.max(to, 0), spots.length - 1)) } else if (e.key === 'Enter') open(); else if (e.key === 'Escape') hide() })
  return tip
}

/** The calendar under weeks, where each dot stands at the Monday of its week. */
const weekAxis = (from: number, to: number, X: (week: number) => number, top: number, floor: number) => { const at = (week: number) => Date.parse(mondayOf(0)) + week * 6048e5; return timeAxis(at(from), at(to), t => X((t - at(0)) / 6048e5), top, floor) }

/** Steady-ride power by week, with the average of the two periods that are compared. */
export function trend(r: Result, c: Comparison, width: number, named = true): HTMLElement | null {
  const weeks = r.weeks.filter(w => w.status === 'ok').sort((a, b) => a.week - b.week); if (weeks.length < 3) return null
  const now = c.answer.now, recent = weeks.filter(w => isRecent(w.week, now, c.rule)), base = weeks.filter(w => isBase(w.week, now, c.rule)), compared = Number.isFinite(c.answer.change)
  const H = width > 420 ? 188 : 226, m = { l: 48, r: 14, t: 10, b: AXIS }, v = weeks.map(w => w.power), extra = Math.max(0, 30 - (Math.max(...v) - Math.min(...v))) / 2, lo = Math.min(...v) - extra, hi = Math.max(...v) + extra, step = [10, 20, 50, 100].find(k => (hi - lo) / k <= 4.5) ?? 200, y0 = Math.floor(lo / step) * step, y1 = Math.ceil(hi / step) * step
  const a = weeks[0]!.week - 0.5, b = weeks.at(-1)!.week + 0.5, X = (w: number) => m.l + 8 + (w - a) / (b - a) * (width - m.l - m.r - 8), Y = (p: number) => H - m.b - (p - y0) / (y1 - y0) * (H - m.t - m.b)
  const svg = s('svg', { viewBox: `0 0 ${width} ${H}`, width, height: H, role: 'group', 'aria-label': `Steady-ride power at ${r.hrRef} bpm, by week. Use the arrow keys to read each week.` })
  for (let p = y0; p <= y1; p += step) svg.append(s('line', { x1: m.l, x2: width - m.r, y1: Y(p), y2: Y(p), class: 'grid' }), s('text', { x: m.l - 8, y: Y(p) + 4, class: 'tick', 'text-anchor': 'end' }, `${p} W`))
  svg.prepend(weekAxis(a, b, X, m.t, H - m.b))
  const small = weeks.length * 7 > width, part = (w: number) => !compared || isRecent(w, now, c.rule) ? 'recent' :  isBase(w, now, c.rule) ? 'earlier' : 'rest'
  svg.append(s('polyline', { points: weeks.map(w => `${X(w.week).toFixed(1)},${Y(w.power).toFixed(1)}`).join(' '), class: 'joined' }))
  for (const w of [...weeks].sort((p, q) => Number(part(p.week) === 'recent') - Number(part(q.week) === 'recent'))) svg.append(s('circle', { cx: X(w.week), cy: Y(w.power), r: small ? 3.4 : 5, class: `now-week ${part(w.week)}` }))
  const average = (x: typeof weeks, css: string) => s('line', { x1: X(x[0]!.week) - 5, x2: X(x.at(-1)!.week) + 5, y1: Y(mean(x.map(w => w.power))), y2: Y(mean(x.map(w => w.power))), class: `now-average ${css}` })
  if (compared) svg.append(average(base, 'earlier'), average(recent, 'recent'))
  const tip = explore(svg, weeks.map(w => ({ x: X(w.week), y: Y(w.power), title: `${Math.round(w.power)} W at ${r.hrRef} bpm`, note: `Week of ${day(mondayOf(w.week), true)}`, href: go('better/easy') })), width)
  const key = (css: string, name: string, x: typeof weeks) => h('li', {}, h('i', { class: `dot now-week ${css}` }), h('span', {}, name, h('b', {}, ` ${Math.round(mean(x.map(w => w.power)))} W`)))
  const span = `${c.rule.recent} weeks to ${day(dated(Date.parse(mondayOf(now)) + 6 * 864e5))}`, long = (w: number) => new Date(mondayOf(w) + 'T00:00:00Z').toLocaleDateString('en-US', { month: 'short', year: 'numeric', timeZone: 'UTC' })
  return h('div', { class: 'now-trend' }, named && h('p', { class: 'now-label' }, `Steady-ride power at ${r.hrRef} bpm, by week`), h('div', { class: 'chart' }, svg, tip),
    h('ul', { class: 'key' }, ...(compared ? [key('earlier', `${long(base[0]!.week)} to ${long(base.at(-1)!.week)}:`, base), key('recent', `${span}:`, recent), h('li', {}, h('i', { class: 'dot now-week rest' }), 'Other weeks')] : [h('li', {}, h('i', { class: 'dot now-week recent' }), 'Each dot is one week')])))
}

export interface WeekSoFar { mine: number[]; usual: number[]; earlier: number[][]; upTo: number; rides: RideSummary[][]; total: number }
/** Riding time added up from Monday. A usual week is the average of the last four, or fewer for a new rider. */
export function weekSoFar(rides: RideSummary[], today: string): WeekSoFar {
  const t = Date.parse(today), dow = (new Date(t).getUTCDay() + 6) % 7, monday = t - dow * 864e5, first = rides.length ? Math.min(...rides.map(r => Date.parse(r.date))) : t, full = Math.min(4, Math.max(0, Math.ceil((monday - first) / 6048e5)))
  const of = (start: number) => DAYS.map((_, d) => { const at = dated(start + d * 864e5); return rides.filter(r => r.date === at) }), add = (w: RideSummary[][]) => w.map((_, d) => sum(w.slice(0, d + 1).flat().map(r => r.minutes)))
  const own = of(monday), mine = add(own), earlier = Array.from({ length: full }, (_, k) => add(of(monday - (k + 1) * 6048e5)))
  // Today only counts once there is a ride, since the day may not be over.
  return { mine, rides: own, earlier, usual: full ? DAYS.map((_, d) => mean(earlier.map(w => w[d]!))) : [], upTo: own[dow]!.length ? dow : dow - 1, total: mine[6]! }
}

export function weekChart(w: WeekSoFar, width: number): HTMLElement {
  const H = 250, m = { l: 40, r: 14, t: 18, b: 28 }, n = w.earlier.length, top = Math.max(60, ...w.mine, ...w.earlier.flat()) / 60, step = [0.5, 1, 2, 5, 10].find(k => top / k <= 4.5) ?? 20, hi = Math.ceil(top / step) * step
  const X = (d: number) => m.l + (d + 0.5) / 7 * (width - m.l - m.r), Y = (min: number) => H - m.b - min / 60 / hi * (H - m.t - m.b), line = (v: number[]) => v.map((y, d) => `${X(d).toFixed(1)},${Y(y).toFixed(1)}`).join(' ')
  const svg = s('svg', { viewBox: `0 0 ${width} ${H}`, width, height: H, role: 'group', 'aria-label': `Riding time added up from Monday. This week: ${time(w.total)}.${n ? ` A usual week: ${time(w.usual[6]!)}.` : ''} Use the arrow keys to read each day.` })
  for (let v = 0; v <= hi + 1e-9; v += step) svg.append(s('line', { x1: m.l, x2: width - m.r, y1: Y(v * 60), y2: Y(v * 60), class: 'grid' }), s('text', { x: m.l - 8, y: Y(v * 60) + 4, class: 'tick', 'text-anchor': 'end' }, `${v} h`))
  DAYS.forEach((d, i) => svg.append(s('text', { x: X(i), y: H - 7, class: 'tick', 'text-anchor': 'middle' }, d.slice(0, 3))))
  for (const e of w.earlier) svg.append(s('polyline', { points: line(e), class: 'now-past' }))
  if (n) { svg.append(s('polyline', { points: line(w.usual), class: 'now-usual' })); w.usual.forEach((v, d) => svg.append(s('circle', { cx: X(d), cy: Y(v), r: 3, class: 'now-usual-dot' }))) }
  const mine = w.mine.slice(0, w.upTo + 1)
  svg.append(s('polyline', { points: line(mine), class: 'curve easy' })); mine.forEach((v, d) => svg.append(s('circle', { cx: X(d), cy: Y(v), r: 6, class: 'spot easy' })))
  const spots = DAYS.map((name, d): Spot => {
    const r = w.rides[d]!, main = [...r].sort((a, b) => b.minutes - a.minutes)[0], mineHere = d <= w.upTo, usual = n ? `Usual by then: ${time(w.usual[d]!)}` : ''
    return { x: X(d), y: Y(mineHere ? w.mine[d]! : w.usual[d] ?? 0), title: mineHere ? `${time(w.mine[d]!)} by ${name}` : name, note: usual || 'No earlier weeks to compare', href: main ? go(`ride/${main.id}`) : undefined }
  })
  return h('div', { class: 'chart' }, h('ul', { class: 'key' }, h('li', {}, h('i', { class: 'line easy' }), 'This week'), n > 0 && h('li', {}, h('i', { class: 'now-dash' }), n === 1 ? 'Last week' : 'Usual week'), n > 1 && h('li', {}, h('i', { class: 'line faint' }), `Last ${n} weeks`)), svg, explore(svg, spots, width))
}

/** A small picture for a card: every value as a dot over a simple scale, with the one in question marked. */
export function strip(points: { date: string; y: number; title: string; mark?: boolean }[], css: string, width: number, label: string, best: boolean, unit: string, steps: number[]): SVGElement {
  const H = 134, m = { l: 46, r: 12, t: 24, b: 26 }, p = [...points].sort((a, b) => a.date.localeCompare(b.date)), t = p.map(v => Date.parse(v.date)), y = p.map(v => v.y), low = Math.min(...y), high = Math.max(...y), step = steps.find(k => (high - low) / k <= 3) ?? steps.at(-1)!, lo = Math.floor(low / step) * step, hi = Math.max(lo + step, Math.ceil(high / step) * step), t0 = t[0]!, t1 = Math.max(t.at(-1)!, t0 + 864e5)
  const X = (v: number) => m.l + 8 + (v - t0) / (t1 - t0) * (width - m.l - m.r - 8), Y = (v: number) => H - m.b - (v - lo) / (hi - lo) * (H - m.t - m.b), i = p.findIndex(v => v.mark), svg = s('svg', { viewBox: `0 0 ${width} ${H}`, width, height: H, role: 'img', 'aria-label': label, class: `now-strip now-${css}` })
  svg.append(s('text', { x: 0, y: 11, class: 'tick' }, unit))
  for (let v = lo; v <= hi + step / 1e6; v += step) svg.append(s('line', { x1: m.l, x2: width, y1: Y(v), y2: Y(v), class: 'grid' }), s('text', { x: m.l - 8, y: Y(v) + 4, class: 'tick', 'text-anchor': 'end' }, String(Math.round(v * 10) / 10)))
  svg.append(s('polyline', { points: p.map((_, k) => `${X(t[k]!).toFixed(1)},${Y(y[k]!).toFixed(1)}`).join(' '), class: 'now-link' }))
  p.forEach((v, k) => { if (k !== i) svg.append(s('circle', { cx: X(t[k]!), cy: Y(y[k]!), r: 4 }, s('title', {}, v.title))) })
  if (i >= 0) svg.append(s('circle', { cx: X(t[i]!), cy: Y(y[i]!), r: 8, class: best ? 'now-mark' : 'now-chosen' }, s('title', {}, p[i]!.title)))
  const old = p[0]!.date.slice(0, 4) !== p.at(-1)!.date.slice(0, 4)
  svg.append(s('text', { x: m.l, y: H - 5, class: 'tick' }, day(p[0]!.date, old)), s('text', { x: width, y: H - 5, class: 'tick', 'text-anchor': 'end' }, day(p.at(-1)!.date, old)))
  return svg
}

/** Every full week since the first ride, for a rider who can't be compared yet. A filled dot is a week with enough steady riding. */
export function firstWeeks(weeks: { week: number; minutes: number; steady: boolean }[], width: number): HTMLElement {
  const H = 206, m = { l: 40, r: 14, t: 14, b: AXIS }, top = Math.max(60, ...weeks.map(w => w.minutes)) / 60, step = [0.5, 1, 2, 5, 10].find(k => top / k <= 3.5) ?? 20, hi = Math.ceil(top / step) * step, room = (width - m.l - m.r) / weeks.length, X = (i: number) => m.l + (i + 0.5) * room, Y = (min: number) => H - m.b - min / 60 / hi * (H - m.t - m.b)
  const svg = s('svg', { viewBox: `0 0 ${width} ${H}`, width, height: H, role: 'group', 'aria-label': 'Hours in each week so far. Use the arrow keys to read each week.' })
  for (let v = 0; v <= hi + 1e-9; v += step) svg.append(s('line', { x1: m.l, x2: width - m.r, y1: Y(v * 60), y2: Y(v * 60), class: 'grid' }), s('text', { x: m.l - 8, y: Y(v * 60) + 4, class: 'tick', 'text-anchor': 'end' }, `${v} h`))
  svg.append(s('polyline', { points: weeks.map((w, i) => `${X(i)},${Y(w.minutes)}`).join(' '), class: 'joined' }))
  weeks.forEach((w, i) => { svg.append(s('circle', { cx: X(i), cy: Y(w.minutes), r: 7, class: `now-first ${w.steady ? 'yes' : 'no'}` })) })
  svg.prepend(weekAxis(weeks[0]!.week - 0.5, weeks.at(-1)!.week + 0.5, week => X(week - weeks[0]!.week), m.t, H - m.b))
  return h('div', { class: 'chart' }, svg, explore(svg, weeks.map((w, i) => ({ x: X(i), y: Y(w.minutes), title: time(w.minutes), note: `Week of ${day(mondayOf(w.week), true)}. ${w.steady ? 'Enough' : 'Not enough'} steady riding` })), width),
    h('ul', { class: 'key' }, h('li', {}, h('i', { class: 'dot now-first yes' }), 'Enough steady riding to count'), weeks.some(w => !w.steady) && h('li', {}, h('i', { class: 'dot now-first no' }), 'Not enough')))
}
export const kindCount = (r: RideSummary[], k: 'race' | 'workout') => r.filter(v => kindOf(v) === k).length
