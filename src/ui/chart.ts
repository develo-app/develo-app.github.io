// Weekly power at the reference heart rate, and the shared way to explore dots in a picture.
import { isBase, isRecent, mondayOf, type Rule } from '../calc/answer.ts'
import type { Comparison, Period, Result } from '../calc/evaluate.ts'
import { mean } from '../calc/stats.ts'
import { day, WEEK_REASON } from '../words.ts'
import { h, s } from './dom.ts'
import { AXIS, timeAxis } from './time-axis.ts'

/** One thing in a picture that can be pointed at. `el` gets the keyboard focus. */
export interface Spot { x: number; y: number; el: SVGElement; tip: (Node | string)[]; pick?: () => void }

/** Pointing anywhere finds the nearest spot, so small dots work on a phone. The keyboard has one stop, and arrows move along. */
export function explore(svg: SVGElement, spots: Spot[], width: number, start = spots.length - 1): HTMLElement {
  const tip = h('div', { class: 'tip', hidden: true })
  let at: Spot | null = null
  const hide = () => { tip.hidden = true; at?.el.classList.remove('near'); at = null }
  const show = (p: Spot) => {
    if (p === at) return
    hide(); at = p; p.el.classList.add('near'); tip.replaceChildren(...p.tip); tip.hidden = false
    tip.style.left = `${Math.min(Math.max(p.x, 90), width - 90)}px`
    // The picture may sit below a key or a title in the same box.
    const top = svg.getBoundingClientRect().top - svg.parentElement!.getBoundingClientRect().top, above = p.y - tip.offsetHeight - 14
    tip.style.top = `${top + (above > -40 ? above : p.y + 16)}px`
  }
  const nearest = (e: PointerEvent | MouseEvent) => {
    const r = svg.getBoundingClientRect(), k = width / r.width, x = (e.clientX - r.left) * k, y = (e.clientY - r.top) * k
    return spots.reduce((a, p) => Math.hypot(p.x - x, (p.y - y) / 3) < Math.hypot(a.x - x, (a.y - y) / 3) ? p : a)
  }
  spots.forEach((p, i) => {
    p.el.setAttribute('tabindex', i === start ? '0' : '-1')
    p.el.addEventListener('focus', () => show(p)); p.el.addEventListener('blur', hide)
    p.el.addEventListener('keydown', (e: KeyboardEvent) => {
      const to = { ArrowRight: i + 1, ArrowUp: i + 1, ArrowLeft: i - 1, ArrowDown: i - 1, Home: 0, End: spots.length - 1 }[e.key]
      if (to !== undefined) { e.preventDefault(); const q = spots[to]; if (q) { p.el.setAttribute('tabindex', '-1'); q.el.setAttribute('tabindex', '0'); q.el.focus() } }
      else if (p.pick && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); p.pick() }
    })
  })
  if (spots.length) {
    for (const k of ['pointermove', 'pointerdown'] as const) svg.addEventListener(k, e => show(nearest(e)))
    svg.addEventListener('pointerleave', hide); svg.addEventListener('click', e => nearest(e).pick?.())
  }
  return tip
}

const periodOf = (w: number, now: number, rule: Rule): Period => isRecent(w, now, rule) ? 'recent' : isBase(w, now, rule) ? 'base' : 'other'
export const PERIOD = { recent: 'Recent', base: 'Earlier', other: 'Not compared' }

/** The first and last day of a compared period, as in "Nov 10, 2025 to Aug 9, 2026". */
export function dates(c: Comparison, k: 'base' | 'recent') {
  const now = c.answer.now, { recent, gap, base } = c.rule, [from, to] = k === 'recent' ? [now - recent + 1, now] : [now - recent - gap - base + 1, now - recent - gap]
  const a = mondayOf(from), b = new Date(Date.parse(mondayOf(to + 1)) - 864e5).toISOString().slice(0, 10)
  return `${day(a, a.slice(0, 4) !== b.slice(0, 4))} to ${day(b, true)}`
}

/** One dot per week, a line at each period's average, and a small cross for a week that could not be used. */
export function chart(r: Result, c: Comparison, width: number, picked: number | null, onPick: (week: number) => void): HTMLElement {
  const now = c.answer.now, pts = r.weeks.map(w => ({ ...w, ok: w.status === 'ok', period: periodOf(w.week, now, c.rule) })), good = pts.filter(p => p.ok), box = h('div', { class: 'chart' })
  if (!good.length) return box
  const small = width < 600, H = small ? 360 : 430, m = { l: 46, r: 14, t: small ? 44 : 62, b: AXIS + 22 }
  const x0 = Math.min(...pts.map(p => p.week)) - 1, x1 = Math.max(...pts.map(p => p.week), now) + 1, ys = good.map(p => p.power)
  const step = [5, 10, 20, 50].find(k => (Math.max(...ys) - Math.min(...ys)) / k <= 6) ?? 100, y0 = Math.floor((Math.min(...ys) - 2) / step) * step, y1 = Math.ceil((Math.max(...ys) + 2) / step) * step
  const X = (w: number) => m.l + (w - x0) / (x1 - x0) * (width - m.l - m.r), Y = (v: number) => H - m.b - (v - y0) / (y1 - y0) * (H - m.t - m.b), floor = H - AXIS, low = floor - 9
  const svg = s('svg', { viewBox: `0 0 ${width} ${H}`, width, height: H, role: 'group', 'aria-label': `Power at ${r.hrRef} bpm by week. Use the arrow keys to move between weeks.` })
  const { recent, gap, base } = c.rule
  for (const [k, from, to] of [['base', now - recent - gap - base + 1, now - recent - gap], ['recent', now - recent + 1, now]] as const) {
    const a = Math.max(m.l, X(from - 0.5)), b = X(to + 0.5)
    if (b > a) svg.append(s('rect', { x: a, width: b - a, y: m.t, height: floor - m.t, class: `better-band ${k}` }), s('line', { x1: a, x2: b, y1: m.t, y2: m.t, class: `better-cap ${k}` }))
  }
  for (let v = y0; v <= y1; v += step) svg.append(s('line', { x1: m.l, x2: width - m.r, y1: Y(v), y2: Y(v), class: 'grid' }), s('text', { x: m.l - 8, y: Y(v) + 4, class: 'tick', 'text-anchor': 'end' }, String(v)))
  svg.append(s('text', { x: 4, y: 12, class: 'tick' }, `Watts at ${r.hrRef} bpm`))
  const time = (w: number) => Date.parse(mondayOf(Math.round(w))), week = (t: number) => (t / 864e5 - 4) / 7
  // No year bands here, because the compared periods are shaded.
  svg.append(timeAxis(time(x0), time(x1), t => X(week(t)), m.t, floor, false))
  for (const k of ['base', 'recent'] as const) {
    const p = good.filter(v => v.period === k); if (p.length < (k === 'base' ? c.rule.minBase : c.rule.minRecent)) continue
    const avg = mean(p.map(v => v.power)), a = X(Math.min(...p.map(v => v.week)) - 0.5), b = X(Math.max(...p.map(v => v.week)) + 0.5)
    svg.append(s('line', { x1: a, x2: b, y1: Y(avg), y2: Y(avg), class: `avg ${k}` }), // On a phone the two periods are narrow and close, so the earlier one is named at its left.
      ...(small ? [s('text', { x: k === 'recent' ? b : a > 110 ? a - 6 : a, y: m.t - 8, class: 'avglabel', 'text-anchor': k === 'recent' || a > 110 ? 'end' : 'start' }, `${PERIOD[k]}: ${Math.round(avg)} W`)]
      : [[`${PERIOD[k]}: ${Math.round(avg)} W`, m.t - 24, 'avglabel'], [dates(c, k), m.t - 8, 'tick']].map(([text, y, css]) => s('text', { x: k === 'recent' ? b : a, y, class: css, 'text-anchor': k === 'recent' ? 'end' : 'start' }, String(text)))))
  }
  const choose = (w: number) => { svg.querySelector('.picked')?.classList.remove('picked'); spots.find(p => p.week === w)?.el.classList.add('picked'); onPick(w) }
  const spots = pts.map(p => {
    const x = X(p.week), y = p.ok ? Y(p.power) : low, when = `Week of ${day(mondayOf(p.week), true)}`, rides = `${p.nRides} steady ${p.nRides === 1 ? 'ride' : 'rides'}`, why = p.status === 'ok' ? '' : WEEK_REASON[p.status]
    const el = s('g', { class: `better-week ${p.ok ? p.period : 'skipped'}${p.week === picked ? ' picked' : ''}`, role: 'button', 'aria-label': p.ok ? `${when}, ${Math.round(p.power)} watts. ${PERIOD[p.period]}. Show rides.` : `${when}. ${why}. Show rides.` },
      p.ok ? s('circle', { cx: x, cy: y, r: p.period === 'recent' ? 5 : 4 }) : s('path', { d: `M${x - 3},${y - 3}l6,6m0,-6l-6,6` }))
    svg.append(el)
    return { x, y, el, week: p.week, pick: () => choose(p.week), tip: p.ok ? [h('b', {}, when), h('br'), `${Math.round(p.power)} W at ${r.hrRef} bpm`, h('br'), `${rides}. ${PERIOD[p.period]}.`] : [h('b', {}, when), h('br'), 'Not used', h('br'), why] }
  })
  box.append(svg, explore(svg, spots, width)); return box
}
