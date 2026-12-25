// Pictures of interval workouts, and the gauge for the size of a change.
import type { Block } from '../calc/workouts.ts'
import { explore } from './chart.ts'
import { h, s } from './dom.ts'
import { AXIS, timeAxis } from './time-axis.ts'

/** A workout's main set in miniature: wide blocks for long intervals, a comb of thin ones for 30 seconds on and 15 off. */
export function shape(blocks: Block[]): SVGElement {
  const W = 150, H = 34, t0 = blocks[0]!.start, end = blocks.at(-1)!, all = end.start + end.secs - t0, X = (t: number) => (t - t0) / all * W
  const bars = blocks.flatMap(b => b.reps > 1 ? Array.from({ length: b.reps }, (_, i) => [b.start + i * b.secs / b.reps, b.secs / b.reps * 0.6]) : [[b.start, b.secs]]) as [number, number][]
  return s('svg', { viewBox: `0 0 ${W} ${H}`, preserveAspectRatio: 'none', class: 'workouts-shape', 'aria-hidden': 'true' }, s('rect', { x: 0, y: H - 7, width: W, height: 7, class: 'rest' }), ...bars.map(([t, secs]) => s('rect', { x: X(t), y: 0, width: Math.max(1.6, X(t + secs) - X(t)), height: H, rx: secs > 45 ? 2 : 0 })))
}

/** The distance between the numbers on an axis. A short axis that would show a single number gets steps of half the size. */
export function axisStep(lo: number, hi: number, ticks: number): number {
  const step = [5, 10, 20, 50, 100].find(k => (hi - lo) / k <= ticks) ?? 200
  return step > 5 && Math.floor(hi / step) - Math.ceil(lo / step) < 1 ? step / 2 : step
}
/** The name under the middle of a gauge, for the room in pixels between its middle and the next label. */
export const middleName = (room: number) => room < 56 ? '0' : 'No change'

/** `y` is the power of each interval, `hr` the highest heart rate in each, and `end` a short name written where the line ends. */
export interface Line { name: string; css: 'easy' | 'earlier' | 'faint'; end?: string; y: number[]; hr?: number[] }

/** The main line has solid round dots. The one it is compared with is dashed with open squares, so color is never the only cue. */
const marker = (x: number, y: number, css: Line['css']) => css === 'earlier' ? s('path', { d: `M${x - 5},${y - 5}h10v10h-10z`, class: 'workouts-square' }) : s('circle', { cx: x, cy: y, r: css === 'faint' ? 2.5 : 5, class: `spot ${css}` })

/** Power of each interval, and heart rate below it when known. The last line is the one with numbers. */
export function intervals(lines: Line[], width: number, unit: string): HTMLElement {
  const n = Math.max(...lines.map(l => l.y.length)), w = Math.min(width, 260 + n * 150), tall = w > 640 ? 70 : 0, m = { l: 46, r: lines.some(l => l.end) ? 74 : 14 }, main = lines.filter(l => l.css !== 'faint'), others = lines.filter(l => l.css === 'faint'), top = main.at(-1)!
  const beats = main.filter(l => l.hr?.some(Number.isFinite)), X = (i: number) => m.l + (i + 0.5) / n * (w - m.l - m.r), upper = { a: 40, b: 200 + tall }, lower = { a: 244 + tall, b: 314 + tall * 1.4 }, H = beats.length ? lower.b + 28 : upper.b + 42   // room for a value under the lowest dot
  const svg = s('svg', { viewBox: `0 0 ${w} ${H}`, width: w, height: H, role: 'group', 'aria-label': `Power${beats.length ? ' and heart rate' : ''} of each ${unit}. Use the arrow keys to move along.` })
  const scale = (all: number[], least: number, p: { a: number; b: number }, ticks: number) => {
    const lo0 = Math.min(...all), hi0 = Math.max(...all), half = Math.max(least, (hi0 - lo0) / 2 * 1.12), lo = (lo0 + hi0) / 2 - half, hi = (lo0 + hi0) / 2 + half, step = axisStep(lo, hi, ticks), Y = (v: number) => p.b - (v - lo) / (hi - lo) * (p.b - p.a)
    for (let v = Math.ceil(lo / step) * step; v <= hi; v += step) svg.append(s('line', { x1: m.l, x2: w - m.r, y1: Y(v), y2: Y(v), class: 'grid' }), s('text', { x: m.l - 8, y: Y(v) + 4, class: 'tick', 'text-anchor': 'end' }, String(v)))
    return Y
  }
  const draw = (l: Line, y: number[], Y: (v: number) => number) => {
    const at = y.flatMap((v, i) => Number.isFinite(v) ? [[X(i), Y(v)] as const] : [])
    svg.append(s('polyline', { points: at.map(p => p.join()).join(' '), class: `curve ${l.css}${l.css === 'earlier' ? ' workouts-dash' : ''}` }), ...at.map(([cx, cy]) => marker(cx, cy, l.css)))
  }
  svg.append(s('text', { x: 4, y: 12, class: 'tick' }, 'Watts'))
  const Y = scale(lines.flatMap(l => l.y), 15, upper, 5)
  if (others.length > 5) {
    // Many sessions: the range they cover reads better than a tangle of lines.
    const at = Array.from({ length: n }, (_, i) => others.flatMap(l => i < l.y.length ? [l.y[i]!] : [])).flatMap((v, i) => v.length > 1 ? [{ x: X(i), lo: Y(Math.min(...v)), hi: Y(Math.max(...v)) }] : [])
    svg.append(s('polygon', { points: [...at.map(p => `${p.x},${p.hi}`), ...at.reverse().map(p => `${p.x},${p.lo}`)].join(' '), class: 'workouts-range' }))
  } else others.forEach(l => draw(l, l.y, Y))
  main.forEach(l => draw(l, l.y, Y))
  const second = main.length > 1 ? main[0]! : null
  top.y.forEach((v, i) => { const u = second?.y[i], gap = u === undefined ? Infinity : Y(u) - Y(v), low = (top.y[i - 1] ?? v) > v && Y(v) - Y(top.y[i - 1]!) > 12 && !((top.y[i + 1] ?? v) < v), under = gap < 0 && gap > -30 || low && !(gap >= 0 && gap < 30); svg.append(s('text', { x: X(i), y: Y(v) + (under ? 21 : -11), class: 'value', 'text-anchor': 'middle' }, String(Math.round(v)))) })
  const ends = main.filter(l => l.end).map(l => ({ l, x: X(l.y.length - 1) + 11, y: Y(l.y.at(-1)!) + 4 })).sort((a, b) => a.y - b.y)
  if (ends.length === 2 && ends[0]!.x === ends[1]!.x && ends[1]!.y - ends[0]!.y < 16) { const mid = (ends[0]!.y + ends[1]!.y) / 2; ends[0]!.y = mid - 8; ends[1]!.y = mid + 8 }
  ends.forEach(e => svg.append(s('text', { x: e.x, y: e.y, class: `workouts-end ${e.l.css}` }, e.l.end!)))
  if (beats.length) {
    svg.append(s('text', { x: 4, y: lower.a - 14, class: 'tick' }, 'Highest heart rate, bpm'))
    const B = scale(beats.flatMap(l => l.hr!.filter(Number.isFinite)), 8, lower, 3); beats.forEach(l => draw(l, l.hr!, B))
  }
  for (let i = 0; i < n; i++) svg.append(s('text', { x: X(i), y: H - 6, class: 'tick', 'text-anchor': 'middle' }, `${unit === 'set' ? 'Set ' : ''}${i + 1}`))
  const word = unit === 'set' ? 'Set' : 'Interval', spots = Array.from({ length: n }, (_, i) => {
    const say = [...main].reverse().flatMap(l => l.y[i] === undefined ? [] : [`${l.name}: ${Math.round(l.y[i]!)} W${Number.isFinite(l.hr?.[i]) ? `, ${Math.round(l.hr![i]!)} bpm` : ''}`]), el = s('g', { class: 'workouts-column', role: 'img', 'aria-label': `${word} ${i + 1}. ${say.join('. ')}` }, s('line', { x1: X(i), x2: X(i), y1: upper.a - 8, y2: H - 24 }))
    svg.prepend(el); return { x: X(i), y: upper.a + 10, el, tip: [h('b', {}, `${word} ${i + 1}`), ...say.flatMap(t => [h('br'), t])] }
  })
  const named = [...main].reverse(), box = h('div', { class: 'chart workouts-intervals' }, h('ul', { class: 'key' }, ...named.map(l => h('li', {}, h('i', { class: `line ${l.css}${l.css === 'earlier' ? ' workouts-dashed' : ''}` }), l.name)), others.length > 0 && h('li', {}, h('i', { class: others.length > 5 ? 'workouts-range' : 'line faint' }), others.length > 5 ? `Range of ${others.length} others` : 'Others')), svg)
  box.append(explore(svg, spots, w, 0)); return box
}

const diamond = (x: number, y: number, r: number) => s('path', { d: `M${x},${y - r}l${r},${r}l${-r},${r}l${-r},${-r}z`, class: 'body' })

/** Average power of every session of one kind, by date. Selecting a dot compares it with the latest. */
export interface Session { id: string; date: string; watts: number; tip: (Node | string)[]; label: string; role: 'latest' | 'picked' | 'other'; best: boolean; indoor: boolean }

export function sessions(all: Session[], width: number, pick: (id: string) => void): HTMLElement {
  const p = [...all].sort((a, b) => a.date.localeCompare(b.date)), H = width > 640 ? 330 : 270, m = { l: 46, r: 22, t: 44, b: AXIS }, ts = p.map(v => Date.parse(v.date)), span = Math.max(ts.at(-1)! - ts[0]!, 30 * 864e5), t0 = ts[0]! - span * 0.05, t1 = ts.at(-1)! + span * 0.05
  const lo0 = Math.min(...p.map(v => v.watts)), hi0 = Math.max(...p.map(v => v.watts)), half = Math.max(15, (hi0 - lo0) / 2 * 1.1), lo = (lo0 + hi0) / 2 - half, hi = (lo0 + hi0) / 2 + half, step = [5, 10, 20, 50, 100].find(k => (hi - lo) / k <= 5) ?? 200
  const X = (t: number) => m.l + (t - t0) / (t1 - t0) * (width - m.l - m.r), Y = (v: number) => H - m.b - (v - lo) / (hi - lo) * (H - m.t - m.b), svg = s('svg', { viewBox: `0 0 ${width} ${H}`, width, height: H, role: 'group', 'aria-label': 'Average power by date. Use the arrow keys to move between sessions.' })
  svg.append(s('text', { x: 4, y: 12, class: 'tick' }, 'Average watts'))
  for (let v = Math.ceil(lo / step) * step; v <= hi; v += step) svg.append(s('line', { x1: m.l, x2: width - m.r, y1: Y(v), y2: Y(v), class: 'grid' }), s('text', { x: m.l - 8, y: Y(v) + 4, class: 'tick', 'text-anchor': 'end' }, String(v)))
  svg.prepend(timeAxis(t0, t1, X, m.t - 24, H - m.b))
  // Indoors and outdoors are joined apart: dots are indoors and diamonds outdoors, as on the progress page.
  for (const inside of [true, false]) svg.append(s('polyline', { points: p.filter(v => v.indoor === inside).map(v => `${X(Date.parse(v.date))},${Y(v.watts)}`).join(' '), class: 'joined' }))
  const latest = p.find(v => v.role === 'latest')!
  const spots = p.map((v, i) => {
    const x = X(ts[i]!), y = Y(v.watts), el = s('g', { class: `workouts-dot ${v.indoor ? 'in' : 'out'} ${v.role}${v.best ? ' best' : ''}`, 'data-key': `dot-${v.id}`, role: v.role === 'latest' ? 'img' : 'button', 'aria-pressed': v.role === 'latest' ? undefined : String(v.role === 'picked'), 'aria-label': v.label }, v.role === 'other' ? null : s('circle', { cx: x, cy: y, r: 12, class: 'ring' }), v.indoor ? s('circle', { cx: x, cy: y, r: v.role === 'other' && !v.best ? 4.5 : 6.5, class: 'body' }) : diamond(x, y, v.role === 'other' && !v.best ? 5.5 : 7.5))
    svg.append(el); return { x, y, el, tip: v.tip, pick: v.role === 'latest' ? undefined : () => pick(v.id) }
  })
  // Names next to the dots that matter. The strongest goes above its dot and the latest below unless it is the same one.
  const name = (v: Session, text: string, dy: number) => { const x = X(Date.parse(v.date)); svg.append(s('text', { x, y: Y(v.watts) + dy, class: 'value', 'text-anchor': x > width - 70 ? 'end' : x < 90 ? 'start' : 'middle' }, text)) }
  const best = p.find(v => v.best)!
  const where = p.some(v => v.indoor !== latest.indoor) ? latest.indoor ? ' indoors' : ' outdoors' : ''
  if (best === latest) name(best, `Latest and strongest${where}`, -18); else { name(best, `Strongest${where}`, -18); name(latest, 'Latest', Y(latest.watts) > H - m.b - 34 ? -18 : 28) }
  const start = Math.max(0, p.findIndex(v => v.role === 'picked')), box = h('div', { class: `chart workouts-sessions${where ? ' apart' : ''}` }, p.some(v => v.indoor !== latest.indoor) && h('ul', { class: 'key' }, h('li', {}, h('i', { class: 'workouts-in' }), 'Indoors'), h('li', {}, h('i', { class: 'workouts-out' }), 'Outdoors')), svg); box.append(explore(svg, spots, width, start)); return box
}

/** The change in watts with its likely range, against the size needed for a clear answer. `reach` sets the scale, so two gauges can share one. */
export function gauge(change: number, likely: number, needed: number, width: number, clear: boolean, reach = Math.max(Math.abs(change) + likely, needed) * 1.18, range = ''): SVGElement {
  const H = 138, w = width, X = (v: number) => w / 2 + v / reach * (w / 2 - 8), y = 60, need = Math.ceil(needed), signed = `${change > 0 ? '+' : change < 0 ? '−' : ''}${Math.abs(Math.round(change))} W`
  const svg = s('svg', { viewBox: `0 0 ${w} ${H}`, width: w, height: H, class: 'better-gauge', role: 'img', 'aria-label': `The change so far is ${Math.round(change)} watts${range && `, and it is likely ${range}`}. A clear answer needs about ${need} watts either way.` })
  const a = X(-needed), b = X(needed), box = (x: number, to: number, css: string) => s('rect', { x, y: y - 18, width: Math.max(0, to - x), height: 36, class: css })
  svg.append(box(0, a - 1.5, 'down'), box(a + 1.5, b - 1.5, 'middle'), box(b + 1.5, w, 'up'), s('line', { x1: X(0), x2: X(0), y1: y - 18, y2: y + 18, class: 'zero' }))
  svg.append(s('line', { x1: X(change - likely), x2: X(change + likely), y1: y, y2: y, class: 'likely' }), s('circle', { cx: X(change), cy: y, r: 12, class: 'now' }), s('text', { x: Math.min(Math.max(X(change), 34), w - 34), y: 28, class: 'big', 'text-anchor': 'middle' }, signed))
  const under = (x: number, text: string, anchor = 'middle') => s('text', { x, y: 98, class: 'tick', 'text-anchor': anchor }, text)
  // On a phone the middle part can be too narrow for its three labels.
  const room = b - X(0), tight = room < 24
  svg.append(...[under(a, `−${need} W`, tight ? 'end' : 'middle'), under(X(0), middleName(room)), under(b, `+${need} W`, tight ? 'start' : 'middle'), s('text', { x: 0, y: 124, class: 'zone' }, '▼ Slipping'), clear ? null : s('text', { x: X(0), y: 124, class: 'zone', 'text-anchor': 'middle' }, 'Too close to call'), s('text', { x: w, y: 124, class: 'zone', 'text-anchor': 'end' }, 'Better ▲')].filter(v => v !== null))
  return svg
}

/** For a rider still collecting weeks: filled for a week that counts, open for one that does not, and the first possible answer at the end. */
export function waiting(weeks: boolean[], ahead: number, width: number): SVGElement {
  const n = weeks.length + ahead + 1, per = Math.min(n, Math.floor(width / 18.5)), rows = Math.ceil(n / per), gap = Math.min(30, width / per), H = rows * 28
  return s('svg', { viewBox: `0 0 ${width} ${H}`, width, height: H, class: 'better-waiting', role: 'img', 'aria-label': `${weeks.filter(Boolean).length} of ${weeks.length} weeks so far had enough steady riding. The first answer could come after ${ahead} more.` },
    ...Array.from({ length: n }, (_, i) => { const x = (i % per + 0.5) * gap, y = Math.floor(i / per) * 28 + 14; return i === n - 1 ? s('path', { d: `M${x - 5},${y + 9}v-18l12,5l-12,5`, class: 'flag' }) : s('circle', { cx: x, cy: y, r: 6, class: i >= weeks.length ? 'ahead' : weeks[i] ? 'yes' : 'no' }) }))
}
