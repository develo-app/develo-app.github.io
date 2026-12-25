// Pictures of one kind of fitness: where it stands, and how it went over time. Indoors is always a blue dot, outdoors a gold diamond.
import { day } from '../words.ts'
import { explore } from './chart.ts'
import { low, monthOf, round, setting, type Key, type Side, type Span, type Value } from './dimensions.ts'
import { h, s } from './dom.ts'
import { AXIS, timeAxis } from './time-axis.ts'

const WINDOW = 42 * 864e5,
  /** A test stands on its own day. Six weeks without one stand in their middle. */
  middle = (v: Span) => v.v ? Date.parse(v.v.date) : Date.parse(v.from) + WINDOW / 2
const runs = (spans: Span[]) => { const out: Span[][] = [[]]; for (const p of spans) if (p.v) out.at(-1)!.push(p); else if (out.at(-1)!.length) out.push([]); return out.filter(r => r.length) }
const look = (d: Side) => d.key !== 'easy' && !d.now.indoor ? 'out' : 'in'
/** Open when the value is old. */
export const mark = (x: number, y: number, r: number, css: string, old = false) => css === 'out' ? s('path', { d: `M${x},${y - r * 1.2}l${r * 1.2},${r * 1.2}l${-r * 1.2},${r * 1.2}l${-r * 1.2},${-r * 1.2}z`, class: `mk out${old ? ' old' : ''}` }) : s('circle', { cx: x, cy: y, r, class: `mk in${old ? ' old' : ''}` })

/** A line from the rider's own low to their best in one setting, with the latest value on it. */
export function range(d: Side, width: number): SVGElement {
  const H = 42, a = 10, b = width - 10, lo = low(d), hi = d.best.value, X = (v: number) => hi > lo ? a + (v - lo) / (hi - lo) * (b - a) : b, y = 12, best = `Best ${round(d.best)} W, ${monthOf(d.best.date)}`
  return s('svg', { viewBox: `0 0 ${width} ${H}`, width, height: H, class: 'better-range', role: 'img', 'aria-label': `Low ${Math.round(lo)} W. ${best}. Latest ${round(d.now)} W.` },
    s('line', { x1: a, x2: b, y1: y, y2: y, class: 'track' }), s('line', { x1: a, x2: a, y1: y - 6, y2: y + 6, class: 'track' }), s('line', { x1: b, x2: b, y1: y - 9, y2: y + 9, class: 'top' }), mark(X(d.now.value), y, 7, look(d), !d.current),
    width < 180 ? null : s('text', { x: 0, y: 38, class: 'tick' }, `Low ${Math.round(lo)}`), s('text', { x: width, y: 38, class: 'tick', 'text-anchor': 'end' }, best))
}

/** Each kind as a block of work: how wide is how long, how tall is how hard. Late-ride power comes after a long stretch of work. */
export function emblem(key: Key): SVGElement {
  const W = 56, H = 44, blocks: Record<Key, [x: number, width: number, height: number][]> = { sprint: [[25, 6, 40]], oneMinute: [[22, 12, 33]], fiveMinutes: [[18, 20, 26]], threshold: [[12, 32, 20]], easy: [[3, 50, 11]], late: [[3, 37, 8], [42, 11, 24]] }
  return s('svg', { viewBox: `0 0 ${W} ${H}`, width: W, height: H, class: 'better-emblem', 'aria-hidden': 'true' }, ...blocks[key].map(([x, w, t], i) => s('rect', { x, y: H - 3 - t, width: w, height: t, rx: 2, class: key === 'late' && i === 0 ? 'before' : '' })), s('line', { x1: 0, x2: W, y1: H - 1.5, y2: H - 1.5 }))
}

/** About two years of one measure as a small line for a tile, ending in the latest value. */
export function spark(d: Side, width: number): SVGElement {
  const H = 40, tests = d.spans.filter(v => v.v), late = d.spans.slice(-17).filter(v => v.v), p = late.length ? late : tests.slice(-1), v = p.map(x => x.v!.value), svg = s('svg', { viewBox: `0 0 ${width} ${H}`, width, height: H, class: 'better-spark', 'aria-hidden': 'true' }); if (!p.length) return svg
  const lo = Math.min(...v), hi = Math.max(...v, lo + 1), t0 = middle(p[0]!), t1 = Math.max(middle(p.at(-1)!), t0 + 1), X = (t: number) => 5 + (t - t0) / (t1 - t0) * (width - 10), Y = (w: number) => H - 6 - (w - lo) / (hi - lo) * (H - 12), end = p.at(-1)!
  svg.append(s('polyline', { points: p.map(x => `${X(middle(x)).toFixed(1)},${Y(x.v!.value).toFixed(1)}`).join(' ') }), s('circle', { cx: X(middle(end)), cy: Y(end.v!.value), r: 4 })); return svg
}

/** `extra` is added height, for a block with room to spare. Both settings over the years in one picture, on the same years in every block. Breaks are six weeks without a real test. */
export function strip(sides: Side[], width: number, t0: number, t1: number, extra = 0): SVGElement {
  const top = 24, floor = 102 + extra, H = floor + AXIS, right = 70, v = sides.flatMap(d => d.spans.flatMap(p => p.v ? [p.v.value] : [])), lo = Math.min(...v), hi = Math.max(...v, lo + 10), X = (t: number) => 8 + (t - t0) / (t1 - t0 || 1) * (width - 16 - right), Y = (w: number) => floor - 6 - (w - lo) / (hi - lo) * (floor - 6 - top)
  const svg = s('svg', { viewBox: `0 0 ${width} ${H}`, width, height: H, class: 'better-strip', role: 'img', 'aria-label': `Best of every six weeks since ${monthOf(new Date(t0).toISOString())}` }, timeAxis(t0, t1, X, top - 8, floor), s('line', { x1: 8, x2: width - 8 - right, y1: floor, y2: floor, class: 'floor' }))
  for (const d of sides) {
    const css = look(d), end = d.spans.findLast(p => p.v)
    for (const r of runs(d.spans)) svg.append(s('polyline', { points: r.map(p => `${X(middle(p))},${Y(p.v!.value)}`).join(' '), class: css }))
    for (const p of d.spans) if (p.v) svg.append(mark(X(middle(p)), Y(p.v.value), p === end ? 5 : 2.6, css, p === end && !d.current))
  }
  // The best of each setting, ringed and with its watts. The lower one gives way when the two would touch.
  const taken: { x: number; y: number }[] = []
  for (const d of [...sides].sort((a, b) => b.best.value - a.best.value)) {
    const p = d.spans.find(q => q.v && q.v.rideId === d.best.rideId && q.v.value === d.best.value); if (!p) continue
    const x = X(middle(p)), y = Y(d.best.value), at = { x: Math.min(Math.max(x, 22), width - right - 18), y: y - 12 }; svg.append(s('circle', { cx: x, cy: y, r: 9, class: 'ring' }))
    if (taken.some(q => Math.abs(q.x - at.x) < 50 && Math.abs(q.y - at.y) < 15)) continue
    taken.push(at); svg.append(s('text', { ...at, class: 'peak-value', 'text-anchor': 'middle' }, `${round(d.best)} W`))
  }
  const names = sides.map(d => ({ d, y: Y(d.spans.findLast(p => p.v)?.v?.value ?? d.now.value) + 4 })).sort((a, b) => a.y - b.y)
  if (names.length === 2 && names[1]!.y - names[0]!.y < 16) { const mid = Math.min(floor - 12, Math.max(top + 10, (names[0]!.y + names[1]!.y) / 2)); names[0]!.y = mid - 8; names[1]!.y = mid + 8 }
  for (const n of names) if (n.d.key !== 'easy') svg.append(s('text', { x: width - right + 4, y: n.y, class: `name ${look(n.d)}` }, n.d.now.indoor ? 'Indoors' : 'Outdoors'))
  return svg
}

/** Every six weeks in full, both settings together. Dots open the ride, and crosses mark six weeks without a real test in either. */
export function history(sides: Side[], width: number): HTMLElement {
  const small = width < 600, H = small ? 330 : 410, m = { l: 46, r: 18, t: 46, b: AXIS + 22 }, v = sides.flatMap(d => d.spans.flatMap(p => p.v ? [p.v.value] : [])), lo0 = Math.min(...v), hi0 = Math.max(...v), half = Math.max(15, (hi0 - lo0) / 2 * 1.1), lo = (lo0 + hi0) / 2 - half, hi = (lo0 + hi0) / 2 + half, step = [5, 10, 20, 50, 100, 200, 500].find(k => (hi - lo) / k <= 6) ?? 1000
  const longest = sides.reduce((a, d) => d.spans.length > a.spans.length ? d : a).spans, t0 = Date.parse(longest[0]!.from), t1 = Date.parse(longest.at(-1)!.from) + WINDOW, X = (t: number) => m.l + (t - t0) / (t1 - t0) * (width - m.l - m.r), Y = (w: number) => H - m.b - (w - lo) / (hi - lo) * (H - m.t - m.b)
  const svg = s('svg', { viewBox: `0 0 ${width} ${H}`, width, height: H, role: 'group', 'aria-label': 'Best effort in every six weeks. Use the arrow keys to move along.' })
  svg.append(s('text', { x: 4, y: 12, class: 'tick' }, 'Watts'))
  for (let w = Math.ceil(lo / step) * step; w <= hi; w += step) svg.append(s('line', { x1: m.l, x2: width - m.r, y1: Y(w), y2: Y(w), class: 'grid' }), s('text', { x: m.l - 8, y: Y(w) + 4, class: 'tick', 'text-anchor': 'end' }, String(w)))
  svg.prepend(timeAxis(t0, t1, X, m.t - 14, H - AXIS))
  sides.forEach(d => runs(d.spans).forEach(r => svg.append(s('polyline', { points: r.map(p => `${X(middle(p))},${Y(p.v!.value)}`).join(' '), class: `better-run ${look(d)}` }))))
  const open = (p: Value) => () => { location.hash = `/ride/${encodeURIComponent(p.rideId)}` }, isBest = (p: Value) => sides.some(d => d.best.rideId === p.rideId && d.best.value === p.value)
  const points = sides.flatMap(d => d.spans.flatMap(p => p.v ? [{ t: middle(p), v: p.v }] : [])), bare = longest.filter(p => !sides.some(d => d.spans.some(q => q.v && q.from === p.from)))
  const spots = [...points.map(p => ({ ...p, from: '' })), ...bare.map(p => ({ t: middle(p), v: null, from: p.from }))].sort((a, b) => a.t - b.t).map(p => {
    const x = X(p.t), y = p.v ? Y(p.v.value) : H - AXIS - 9, when = `Six weeks from ${day(p.from || '2000-01-01', true)}`, el = s('g', { class: 'better-span', role: p.v ? 'link' : 'img', 'aria-label': p.v ? `${round(p.v)} W, ${setting(p.v)}, ${day(p.v.date, true)}` : `${when}. Not tested` },
      p.v && isBest(p.v) ? s('circle', { cx: x, cy: y, r: 12, class: 'ring' }) : null, p.v ? mark(x, y, 5.5, p.v.indoor ? 'in' : 'out') : s('path', { d: `M${x - 3.5},${y - 3.5}l7,7m0,-7l-7,7`, class: 'cross' }))
    svg.append(el); return { x, y, el, tip: p.v ? [h('b', {}, `${round(p.v)} W`), ` ${setting(p.v)}`, h('br'), day(p.v.date, true), h('br'), 'Select to open the ride'] : [h('b', {}, 'Not tested'), h('br'), when], pick: p.v ? open(p.v) : undefined }
  })
  const taken: [number, number][] = []
  // A phone has no room for names between the dots. The ring marks the best, and its watts are above the picture.
  if (!small) for (const d of [...sides].sort((a, b) => b.best.value - a.best.value)) {
    const p = d.spans.find(q => q.v && q.v.rideId === d.best.rideId && q.v.value === d.best.value); if (!p) continue
    const x = X(middle(p)), up = Y(d.best.value) - 18, y = taken.some(([a, b]) => Math.abs(a - x) < 150 && Math.abs(b - up) < 18) ? up + 48 : up; taken.push([x, y])
    svg.append(s('text', { x, y, class: 'value', 'text-anchor': x > width - 90 ? 'end' : x < 120 ? 'start' : 'middle' }, `Best ${setting(d.best)}, ${round(d.best)} W`))
  }
  return h('div', { class: 'chart better-history' }, svg, explore(svg, spots, width))
}
