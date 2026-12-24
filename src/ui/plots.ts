// Values by date. Shared by every page.
import { day } from '../words.ts'
import { h, s } from './dom.ts'
import { AXIS, timeAxis } from './time-axis.ts'

export interface Point { date: string; y: number; title: string; note: string; href?: string; strong?: boolean; best?: boolean; /** Not finished, so not joined to the line. */ open?: boolean }

export function byDate(points: Point[], width: number, o: { title: string; label: string; format: (v: number) => string; zero?: boolean; steps?: number[]; /** Smallest range to show, so a tiny change does not look large. */ range?: number }): HTMLElement {
  const box = h('div', { class: 'chart' }), p = points.filter(v => Number.isFinite(v.y)).sort((a, b) => a.date.localeCompare(b.date)); if (!p.length) return box
  const H = 226, m = { l: 52, r: 16, t: 30, b: AXIS }, ts = p.map(v => Date.parse(v.date)), pad = Math.max((ts.at(-1)! - ts[0]!) * 0.02, 3 * 864e5), t0 = ts[0]! - pad, t1 = ts.at(-1)! + pad
  const least = Math.min(...p.map(v => v.y)), most = Math.max(...p.map(v => v.y)), extra = Math.max(0, (o.range ?? 0) - (most - least)) / 2, lo = o.zero ? 0 : least - extra, hi = o.zero ? most : most + extra, step = (o.steps ?? [1, 2, 5, 10, 20, 50, 100, 200]).find(k => (hi - lo) / k <= 4) ?? 500
  const y0 = Math.floor(lo / step) * step, y1 = Math.max(y0 + step, Math.ceil((hi + step * 0.05) / step) * step), X = (t: number) => m.l + (t - t0) / (t1 - t0) * (width - m.l - m.r), Y = (v: number) => H - m.b - (v - y0) / (y1 - y0) * (H - m.t - m.b)
  const svg = s('svg', { viewBox: `0 0 ${width} ${H}`, width, height: H, role: 'group', 'aria-label': o.label }), tip = h('div', { class: 'tip', hidden: true })
  svg.append(s('text', { x: 4, y: 12, class: 'tick' }, o.title))
  for (let v = y0; v <= y1 + step / 1e6; v += step) svg.append(s('line', { x1: m.l, x2: width - m.r, y1: Y(v), y2: Y(v), class: 'grid' }), s('text', { x: m.l - 8, y: Y(v) + 4, class: 'tick', 'text-anchor': 'end' }, o.format(v)))
  svg.insertBefore(timeAxis(t0, t1, X, m.t, H - m.b), svg.firstChild)
  svg.append(s('polyline', { points: p.flatMap((v, i) => v.open ? [] : [`${X(ts[i]!)},${Y(v.y)}`]).join(' '), class: 'joined' }))
  p.forEach((v, i) => {
    const at = { cx: X(ts[i]!), cy: Y(v.y) }, go = () => { if (v.href) location.hash = v.href }
    const show = () => { tip.replaceChildren(h('b', {}, v.title), h('br'), v.note); tip.hidden = false; tip.style.left = `${Math.min(Math.max(at.cx, 84), width - 84)}px`; tip.style.top = `${at.cy > 100 ? at.cy - 70 : at.cy + 14}px` }, hide = () => { tip.hidden = true }
    svg.append(s('g', { class: `dot ${v.best ? 'gold' : v.strong === false ? 'other' : 'recent'}`, tabindex: 0, role: v.href ? 'link' : 'img', 'aria-label': `${v.title}. ${v.note}`, pointerenter: show, pointerleave: hide, focus: show, blur: hide, click: go, keydown: (e: KeyboardEvent) => { if (e.key === 'Enter') go() } }, s('circle', { ...at, r: 11, class: 'hit' }), s('circle', { ...at, r: v.best ? 7 : 4.5, class: 'mark' })))
  })
  box.append(svg, tip); return box
}

export const rideNote = (date: string, name: string) => `${day(date, true)}, ${name}`
