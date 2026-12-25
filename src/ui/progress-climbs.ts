import { climbDates, climbPeriod, passValue, timedPass, type ClimbMeasure } from '../calc/progress-climbs.ts'
import type { Dates } from '../calc/progress.ts'
import { day } from '../words.ts'
import { climbLink, type Time } from './climb-links.ts'
import { h } from './dom.ts'
import { clock, daysBetween, watts } from './format.ts'
import type { Measured } from './progress-dashboard.ts'
import { go, note, plural } from './shared.ts'
import type { Road } from './state.ts'

export const dateLabel = ({ from, to }: Dates) => `${day(from, from.slice(0, 4) !== to.slice(0, 4))} to ${day(to, true)}`
const signed = (v: number) => `${Math.round(v) > 0 ? '+' : ''}${watts(v)}`
const format = (metric: ClimbMeasure, v: number) => !Number.isFinite(v) ? 'No reading' : metric === 'time' ? clock(v) : metric === 'power' ? watts(v) : signed(v)
const titles = { time: 'Time', power: 'Power', pacing: 'Pacing' }
const meaning = {
  time: 'Elapsed time over the shared stretch. Lower times are faster.',
  power: 'Average power over the shared stretch.',
  pacing: 'Average power in the second half minus the first, split by distance. A positive value means you finished at higher power.',
}
const label = (t: Time) => `${day(t.ride.date, true)} · ${clock(t.climb.secs)}`

/** The fastest times on one road. A road ridden in both training blocks comes first. */
export function climbMeasure(roads: Road[], indoor: boolean | null, recent: Dates, prior: Dates, choice: { road?: string }, changed: () => void): Measured {
  const options = roads.filter(r => indoor === null || r.indoor === indoor).map(r => {
    const a = climbPeriod(r.times, recent, 'time'), b = climbPeriod(r.times, prior, 'time')
    return { r, a, b, both: Math.min(a.all.length, b.all.length) }
  }).filter(v => v.a.all.length || v.b.all.length)
    .sort((a, b) => b.both - a.both || b.a.all.length - a.a.all.length || b.b.all.length - a.b.all.length)
  const now = () => options.find(v => v.r.id === choice.road) ?? options[0], named = (r: Road) => indoor === null ? r.name + (r.indoor ? ' · Indoors' : ' · Outdoors') : r.name
  return { id: 'climb', name: 'Climb time', about: () => now()?.r.name ?? 'fastest on the same road', some: options.length > 0,
    read: () => {
      const v = now(), [x, y] = [v?.a.fastest, v?.b.fastest].map(t => t ? Math.round(t.climb.secs) : null) as [number | null, number | null], gap = x !== null && y !== null ? x - y : null
      return [x === null ? 'no time' : clock(x), y === null ? 'no time' : clock(y), gap === null ? '' : `${gap > 0 ? '+' : gap < 0 ? '−' : ''}${clock(Math.abs(gap))}`]
    },
    open: () => {
      if (!options.length) return h('div', {}, h('h4', {}, 'Climb time'), note('No timed climbs in these weeks.'), h('a', { href: go('climbs') }, 'All climbs'))
      const body = h('div', { 'aria-live': 'polite' }), show = () => {
        const { r, a, b } = now()!, first = a.fastest, second = b.fastest
        body.replaceChildren(note(`The fastest time on the same road in each block. ${plural(a.all.length, 'recent attempt')} and ${b.all.length} earlier.`), h('a', { href: climbLink(r, first ?? second, first && second) }, first && second ? 'Replay both fastest attempts' : 'Open climb'))
      }
      show()
      return h('div', {}, h('div', { class: 'progress-heading' }, h('h4', {}, 'Climb time'), h('select', { 'aria-label': 'Climb to compare', change: (e: Event) => { choice.road = options[(e.target as HTMLSelectElement).selectedIndex]!.r.id; show(); changed() } },
        ...options.map(v => h('option', { selected: v === now() }, named(v.r))))), body)
    } }
}

function historyPlot(points: { t: Time; value: number }[], road: Road, metric: ClimbMeasure, dates: [Dates, Dates], medians: number[]) {
  const [recent, prior] = dates, low = Math.min(...points.map(p => p.value)), high = Math.max(...points.map(p => p.value))
  const y = (v: number) => high === low ? 50 : 90 - 80 * (v - low) / (high - low)
  const n = daysBetween(prior.from, recent.to) + 1
  const xs = points.map(({ t }) => (daysBetween(prior.from, t.ride.date) + .5) / n * 100)
  const row = h('div', { class: 'progress-read' }), focus = h('i', { class: 'progress-pin' })
  const plot = h('div', { class: 'progress-plot', tabindex: 0, role: 'slider', 'aria-label': `${titles[metric]} by attempt`, 'aria-valuemin': 1, 'aria-valuemax': points.length },
    ...medians.map((v, i) => Number.isFinite(v) && h('i', { class: 'progress-median', style: `top:${y(v)}%;left:${i ? 0 : 50}%` })),
    ...points.map(({ t, value }, i) => h('i', { class: t.ride.date < recent.from ? 'progress-dot earlier' : 'progress-dot', style: `top:${y(value)}%;left:${xs[i]}%` })), focus)
  let chosen = -1
  const step = (direction: number, text: string) => h('button', { type: 'button', 'aria-label': text, click: () => show(chosen + direction) }, direction < 0 ? '←' : '→')
  const previous = step(-1, 'Earlier attempt'), next = step(1, 'Later attempt')
  function show(index: number) {
    const i = Math.max(0, Math.min(index, points.length - 1))
    if (i === chosen) return
    chosen = i
    const { t, value } = points[i]!, text = `${day(t.ride.date, true)} · ${format(metric, value)}`
    focus.style.left = `${xs[i]}%`; focus.style.top = `${y(value)}%`
    plot.setAttribute('aria-valuenow', String(i + 1)); plot.setAttribute('aria-valuetext', text)
    previous.disabled = !i; next.disabled = i === points.length - 1
    const best = points.filter(p => p.t !== t).sort((a, b) => a.t.climb.secs - b.t.climb.secs)[0]?.t
    row.replaceChildren(h('b', {}, text), h('a', { href: climbLink(road, t, best), 'aria-label': `Replay ${label(t)}` }, 'Replay attempt'))
  }
  const point = (e: PointerEvent) => {
    const rect = plot.getBoundingClientRect(), x = 100 * (e.clientX - rect.left) / rect.width
    const distance = (i: number) => Math.hypot((xs[i]! - x) / 100 * rect.width, .25 * (y(points[i]!.value) / 100 * rect.height - (e.clientY - rect.top)))
    show(xs.reduce((best, _, i) => distance(i) < distance(best) ? i : best, 0))
  }
  plot.addEventListener('pointermove', point); plot.addEventListener('pointerdown', point)
  plot.addEventListener('keydown', e => {
    const target = { ArrowLeft: chosen - 1, ArrowDown: chosen - 1, ArrowRight: chosen + 1, ArrowUp: chosen + 1, Home: 0, End: points.length - 1 }[e.key]
    if (target !== undefined) { e.preventDefault(); show(target) }
  })
  show(points.length - 1)
  return h('div', {}, h('div', { class: 'progress-graph' }, h('div', {}, h('span', {}, format(metric, high)), low !== high && h('span', {}, format(metric, low))), plot),
    h('div', { class: 'progress-axis' }, h('span', {}, day(prior.from, true)), h('span', {}, day(recent.to, true))),
    h('div', { class: 'progress-step' }, previous, row, next))
}

/** Every attempt in the selected date range. The road stores attempts newest first. */
export function climbHistory(road: Road): HTMLElement | null {
  const times = road.times.filter(timedPass)
  if (times.length < 2) return null
  const first = times.at(-1)!.ride.date, last = times[0]!.ride.date
  const body = h('div', { class: 'progress-history-body' })
  const metric = h('select', { 'aria-label': 'Climb measure', change: draw },
    ...(Object.keys(titles) as ClimbMeasure[]).filter(key => times.some(t => Number.isFinite(passValue(t, key)))).map(key => h('option', { value: key }, titles[key])))
  const period = h('select', { 'aria-label': 'Climb history range', change: draw },
    h('option', { value: 0 }, 'All attempts'), h('option', { value: 42 }, 'Two 6-week blocks'),
    h('option', { value: 90 }, 'Two 90-day blocks'), h('option', { value: 365 }, 'Two years'))
  function draw() {
    const key = metric.value as ClimbMeasure, dates = climbDates(first, last, Number(period.value))
    const recent = climbPeriod(times, dates[0], key), earlier = climbPeriod(times, dates[1], key)
    const points = [...recent.rows, ...earlier.rows].reverse()
    const a = recent.fastest, b = earlier.fastest
    body.replaceChildren(note(`${meaning[key]} Each dot is one attempt. The dashed lines show the medians.`),
      h('div', { class: 'progress-history-values' }, ...[earlier, recent].map((block, i) =>
        h('div', {}, h('small', {}, dateLabel(block.dates)), h('b', {}, format(key, block.typical)),
          h('span', {}, `${plural(block.rows.length, 'attempt')}${i ? ' · recent' : ' · earlier'}`)))),
      points.length ? historyPlot(points, road, key, dates, [recent.typical, earlier.typical]) : note('No readings in these weeks.'),
      ...(a && b ? [h('a', { class: 'progress-replay', href: climbLink(road, a, b) },
        `Replay the fastest times · ${clock(a.climb.secs)} and ${clock(b.climb.secs)}`)] : []))
  }
  draw()
  return h('section', { class: 'progress-history' }, h('div', { class: 'progress-heading' },
    h('h2', {}, 'Climb history'), h('div', { class: 'progress-controls' }, metric, period)), body)
}
