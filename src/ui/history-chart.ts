import type { Facts } from '../calc/facts.ts'
import { FINE, unpack } from '../calc/lines.ts'
import { h, s } from './dom.ts'
import { clock, watts } from './format.ts'

// The recorded timeline has its own time and watt axes. Moving over a brief
// effort reads the stored sample, without smoothing it into its neighbors.
export function recordedChart(facts: Facts, width: number) {
  const { trace, secs } = facts
  const values = trace.fine ? unpack(trace.fine) : trace.watts
  const step = trace.fine ? FINE : trace.step
  const height = width < 460 ? 164 : 185, left = 54, right = width - 8, bottom = height - 25
  const peak = Math.max(1, ...values.filter(Number.isFinite))
  const x = (t: number) => left + t / secs * (right - left)
  const y = (v: number) => bottom - (bottom - 24) * v / peak
  const svg = s('svg', { viewBox: `0 0 ${width} ${height}`, width, height, tabindex: 0, role: 'slider',
    'aria-label': 'Recorded power', 'aria-valuemin': 0, 'aria-valuemax': values.length - 1 })
  const tick = [50, 100, 200, 250, 500, 1000].find(n => peak / n <= 4) ?? 2000
  for (let n = 0; n <= peak; n += tick) {
    svg.append(s('line', { x1: left, x2: right, y1: y(n), y2: y(n), class: 'grid' }),
      s('text', { x: left - 7, y: y(n) + 4, class: 'tick', 'text-anchor': 'end' }, watts(n)))
  }
  for (const t of [0, secs / 2, secs]) svg.append(s('text', { x: x(t), y: height - 6, class: 'tick',
    'text-anchor': t === 0 ? 'start' : t === secs ? 'end' : 'middle' }, clock(t)))
  let path = '', pen = false
  values.forEach((v, i) => {
    if (!Number.isFinite(v)) { pen = false; return }
    path += `${pen ? 'L' : 'M'}${x(i * step).toFixed(2)},${y(v).toFixed(2)}H${x(Math.min((i + 1) * step, secs)).toFixed(2)}`
    pen = true
  })
  const cursor = s('line', { y1: 10, y2: bottom, stroke: 'var(--ink)' })
  const dot = s('circle', { r: 5, fill: 'var(--gold)', stroke: 'var(--ink)' })
  svg.append(s('path', { d: path, fill: 'none', stroke: 'var(--easy)', 'stroke-width': 1.4 }), cursor, dot)
  const time = h('b'), power = h('b'), duration = h('span')
  let at = 0
  function pick(i: number) {
    at = Math.min(values.length - 1, Math.max(0, i))
    const v = values[at]!, from = at * step, until = Math.min(secs, from + step), px = String(x((from + until) / 2))
    cursor.setAttribute('x1', px); cursor.setAttribute('x2', px)
    dot.setAttribute('cx', px); dot.setAttribute('cy', String(Number.isFinite(v) ? y(v) : bottom))
    dot.setAttribute('visibility', Number.isFinite(v) ? 'visible' : 'hidden')
    time.textContent = `${clock(from)} to ${clock(until)}`
    power.textContent = Number.isFinite(v) ? watts(v) : 'No power'
    duration.textContent = `${until - from} s average`
    svg.setAttribute('aria-valuenow', String(at))
    svg.setAttribute('aria-valuetext', `${time.textContent}, ${power.textContent}`)
  }
  const pointer = (e: PointerEvent) => {
    const rect = svg.getBoundingClientRect()
    pick(Math.floor(((e.clientX - rect.left) / rect.width * width - left) / (right - left) * secs / step))
  }
  svg.addEventListener('pointerdown', e => { svg.setPointerCapture(e.pointerId); pointer(e) })
  svg.addEventListener('pointermove', e => { if (e.pointerType === 'mouse' || svg.hasPointerCapture(e.pointerId)) pointer(e) })
  svg.addEventListener('keydown', e => {
    const positions: Record<string, number> = { ArrowLeft: at - 1, ArrowRight: at + 1, Home: 0, End: values.length - 1 }
    if (Object.hasOwn(positions, e.key)) { e.preventDefault(); pick(positions[e.key]!) }
  })
  const block = facts.workout?.blocks[0]
  pick(Math.floor((block ? block.start + 10 : secs / 2) / step))
  return h('div', { class: 'hr-trace' }, h('div', { class: 'profile-step' }, time, power, h('span', {}, 'Recorded power'), duration), svg)
}
