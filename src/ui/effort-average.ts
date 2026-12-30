import type { Averages, Mean } from '../calc/effort-average.ts'
import { h, s } from './dom.ts'
import { bpm, clock, watts } from './format.ts'

type Mode = 'to' | 'from' | 'range' | 'part'
export interface Selection { mode: Mode; start: number; end: number }
interface Series {
  name: string; css: string; finish?: number
  read(start: number, end: number): Averages
}
interface Chart {
  start: number; end: number; top: number; bottom: number
  x(value: number): number; powerY?(value: number): number; pulseY?(value: number): number
  series: Series[]; source: string; samples?: number; distance?(share: number): string
  marker(): number; pause(): void
  change?(value?: Selection): void
}

const text = (node: Element, value: string) => { if (node.textContent !== value) node.textContent = value }
const attr = (node: Element, key: string, value: number) => node.setAttribute(key, String(value))
const duration = (seconds: number) => seconds < .5 ? '<1 s' : clock(seconds)

/** The time chart, road profile and ride chart supply their own axes and data.
 * Keep a selection separate from the changing values under the live cursor. */
export function averageBand(o: Chart) {
  let selection: Selection | undefined
  const bound = (v: number) => Math.max(o.start, Math.min(o.end, v))
  const wash = s('rect', { class: 'average-wash', y: o.top, height: o.bottom - o.top })
  const edges = [0, 1].map(() => s('line', { class: 'average-edge', y1: o.top, y2: o.bottom }))
  const grips = [0, 1].map(() => s('line', { class: 'average-grip', y1: o.top + 2, y2: o.top + 10 }))
  const cases = s('g')
  const layer = s('g', { class: 'average-layer', 'aria-hidden': 'true', display: 'none' }, wash, ...edges, ...grips, cases)
  const span = h('span', { class: 'average-span' })
  const output = h('div', { class: 'average-output', role: 'status', 'aria-atomic': 'true', hidden: true }, span)
  const differentLengths = (end: number) => o.series.some(row => row.finish !== undefined && row.finish < end)
  const rows = o.series.map((series, i) => {
    const row = h('span', { class: 'average-row' })
    const tone = (heart: boolean) => heart && series.css === 'power' ? 'hr' : series.css
    const label = h('span', { class: 'average-name', title: series.name }, series.name)
    if (series.name) row.append(h('i', { class: 'average-key ' + series.css }), label)
    const metric = (heart: boolean, y?: (value: number) => number) => {
      if (!y) return
      // A narrow rim keeps the average legible where it crosses the trace.
      // Offset alternating dashes so equal averages still show both colors.
      const rim = s('line', { class: 'average-rim', 'stroke-dashoffset': i ? 8 : 0 })
      const dash = s('line', { class: 'average-dash ' + tone(heart), 'stroke-dashoffset': i ? 8 : 0 })
      cases.append(rim); layer.append(dash)
      const value = h('b'), part = h('small')
      const unit = h('span', { class: 'average-metric' },
        !series.name && h('i', { class: 'average-key ' + tone(heart) }), value, part)
      row.append(unit)
      return (a: number, b: number, seconds: number, m?: Mean) => {
        const valid = m && Number.isFinite(m.value)
        for (const line of [rim, dash]) line.setAttribute('visibility', valid ? 'visible' : 'hidden')
        unit.hidden = !(seconds > 0)
        text(value, valid ? (heart ? bpm : watts)(m.value) : heart ? 'No HR' : 'No power')
        text(part, valid && seconds - m.seconds > .01 ? o.samples ? 'Partial' : `${duration(m.seconds)} recorded` : '')
        if (!valid) return
        const height = y(m.value)
        for (const line of [rim, dash]) {
          attr(line, 'x1', o.x(a)); attr(line, 'x2', o.x(b))
          attr(line, 'y1', height); attr(line, 'y2', height)
        }
      }
    }
    const power = metric(false, o.powerY), pulse = metric(true, o.pulseY)
    const note = h('small')
    row.append(note); output.append(row)
    return (a: number, b: number) => {
      const end = Math.min(b, series.finish ?? b), result = series.read(a, end)
      row.hidden = !(b > a)
      power?.(a, end, result.seconds, result.power)
      pulse?.(a, end, result.seconds, result.pulse)
      text(note, result.seconds <= 0 ? end <= a ? 'Finished' : 'No elapsed time'
        : o.distance || differentLengths(b) ? duration(result.seconds) : '')
    }
  })
  const source = h('small', { class: 'average-source' }, o.source)
  output.append(source)
  const buttons = (['to', 'from', 'range'] as const).map((mode, i) => {
    const label = ['To marker', 'From marker', 'Range'][i]!
    const title = ['Average up to the marker', 'Average from the marker to the end',
      'Drag between two points, or use Shift with the arrow keys on the chart'][i]!
    const button = h('button', { type: 'button', title, 'aria-pressed': 'false', click: () => {
      o.pause()
      const at = bound(o.marker())
      if (mode === 'range') choose(mode, selection?.start ?? at, selection?.end ?? at)
      else choose(mode, mode === 'to' ? o.start : at, mode === 'to' ? at : o.end)
    } }, label)
    return { mode, button }
  })
  const reset = h('button', { type: 'button', class: 'average-reset', hidden: true, 'aria-label': 'Clear average', click: () => {
    const active = buttons.find(b => b.mode === selection?.mode)
    clear(); active?.button.focus({ preventScroll: true })
  } }, 'Clear')
  const controls = h('div', { class: 'average-controls' },
    h('div', { class: 'average-tools', role: 'group', 'aria-label': o.distance ? 'Average by distance' : o.samples ? 'Sample averages' : 'Average by time' },
      h('b', {}, 'Average'), ...buttons.map(b => b.button), reset), output)

  controls.addEventListener('keydown', e => {
    if (e.key === 'Escape' && selection) { e.preventDefault(); reset.click() }
  })

  function render(value?: Selection) {
    selection = value
    for (const { mode, button } of buttons) button.setAttribute('aria-pressed', String(mode === value?.mode))
    output.hidden = reset.hidden = !value
    layer.setAttribute('display', value && value.end > value.start ? 'inline' : 'none')
    if (!value) return
    const { mode, start, end } = value
    const left = o.x(start), right = o.x(end)
    attr(wash, 'x', left); attr(wash, 'width', Math.max(0, right - left))
    edges.forEach((_, i) => {
      const x = i ? right : left
      for (const mark of [edges[i]!, grips[i]!]) { attr(mark, 'x1', x); attr(mark, 'x2', x) }
      grips[i]!.setAttribute('visibility', mode === 'range' ? 'visible' : 'hidden')
    })
    const samples = o.samples
    const format = o.distance ?? (samples ? (v: number) => Math.round(100 * v / samples) + '%' : clock)
    const split = differentLengths(end)
    const to = split && end === o.end ? 'finish' : format(end)
    const length = o.distance || samples || split || start === 0 ? '' : ' · ' + duration(end - start)
    const prompt = mode === 'range' ? 'Drag across the chart or use Shift + arrows.'
      : mode === 'to' ? 'Move the marker right.' : 'Move the marker left.'
    text(span, end > start ? `${format(start)} to ${to}${length}` : prompt)
    source.hidden = !(end > start)
    for (const row of rows) row(start, end)
  }

  function choose(mode: Mode, a: number, b: number) {
    const value = { mode, start: bound(Math.min(a, b)), end: bound(Math.max(a, b)) }
    o.change?.(value)
    render(value)
  }
  function clear() { o.change?.(); render() }
  function marker(v: number) {
    if (selection?.mode === 'from') choose('from', v, o.end)
    else choose('to', o.start, v)
  }
  // Re-grab either edge, or begin a new interval anywhere else on the chart.
  function anchor(at: number, radius: number) {
    if (selection?.mode !== 'range') return at
    const a = Math.abs(at - selection.start), b = Math.abs(at - selection.end)
    if (Math.min(a, b) > radius) return at
    return a <= b ? selection.end : selection.start
  }
  const range = (a: number, b: number) => choose('range', a, b)
  return { layer, controls, render, clear, marker, range, anchor, get selection() { return selection } }
}

/** Press the marker to scrub, drag across the plot to measure, or grab a
 * boundary to resize. Keyboard selection has a fixed anchor even when reversed. */
export function climbSelection(box: HTMLElement, band: ReturnType<typeof averageBand>, options: {
  at(e: PointerEvent): number; radius(e: PointerEvent): number
  marker(): number; move(v: number): void; key(key: string): number | undefined
  hover?(e: PointerEvent): void; hide?(): void
}) {
  let drag: { id: number; original: number; x: number; anchor: number; range: boolean; scrub: boolean; saved?: Selection; moved: boolean } | undefined
  let keyAnchor: number | undefined
  box.setAttribute('aria-description', 'Move the marker to show averages. Hold Shift with the arrow keys to select a range. Escape clears it.')
  const move = (e: PointerEvent) => {
    if (!drag) return
    const v = options.at(e)
    const horizontal = Math.abs(e.clientX - drag.x) > 4
    // Do not pause a replay or change a measurement on a vertical touch scroll.
    if (e.pointerType === 'touch' && !drag.moved && !horizontal && e.type !== 'pointerup') return
    drag.moved = true
    if (!drag.scrub && horizontal) drag.range = true
    if (drag.range) band.range(drag.anchor, v)
    else band.marker(v)
    options.move(v)
  }
  box.addEventListener('pointerdown', e => {
    if (!e.isPrimary || e.button !== 0 || drag) return
    options.hide?.()
    const start = options.at(e), radius = options.radius(e), saved = band.selection
    const range = saved?.mode === 'range' || e.shiftKey
    // From marker stays armed even when the rider presses away from the bar.
    const scrub = !range && (saved?.mode === 'from' || Math.abs(start - options.marker()) <= radius)
    drag = { id: e.pointerId, x: e.clientX, original: options.marker(), moved: false, saved, scrub, range,
      anchor: band.anchor(start, radius) }
    keyAnchor = undefined
    box.setPointerCapture(e.pointerId)
    move(e)
  })
  box.addEventListener('pointermove', e => {
    if (!e.isPrimary) return
    if (!drag) options.hover?.(e)
    else if (e.pointerId === drag.id) move(e)
  })
  box.addEventListener('pointerup', e => {
    if (e.pointerId !== drag?.id) return
    move(e); drag = undefined
  })
  const cancel = (e: PointerEvent) => {
    if (e.pointerId !== drag?.id) return
    if (drag.moved) {
      options.move(drag.original)
      band.render(drag.saved)
    }
    drag = undefined
  }
  box.addEventListener('pointercancel', cancel)
  box.addEventListener('lostpointercapture', cancel)
  box.addEventListener('pointerleave', () => options.hide?.())
  box.addEventListener('keydown', e => {
    if (e.key === 'Escape') { keyAnchor = undefined; band.clear(); drag = undefined; return }
    const v = options.key(e.key)
    if (v === undefined || !Number.isFinite(v)) return
    e.preventDefault()
    options.hide?.()
    if (e.shiftKey) {
      if (keyAnchor === undefined || band.selection?.mode !== 'range') keyAnchor = options.marker()
      band.range(keyAnchor, v)
    } else { keyAnchor = undefined; band.marker(v) }
    options.move(v)
  })
}
