import type { DurationPoint, FitnessProfile, Peak } from '../calc/fitness-profile.ts'
import { day } from '../words.ts'
import { h, s } from './dom.ts'
import { span, watts } from './format.ts'
import { go, plural } from './shared.ts'

const label = (seconds: number) => seconds < 60 ? [String(seconds), 's'] : [String(seconds / 60), 'min']
export const durationName = (seconds: number) => seconds < 60 ? `${seconds}-second` : `${seconds / 60}-minute`
export const rideUrl = (id: string, part = '') => go(`ride/${encodeURIComponent(id)}/profile${part ? '/' + part : ''}`)

function effortLink(v: Peak, year: boolean) {
  return h('a', { href: rideUrl(v.ride.id, String(v.secs)), title: v.ride.name,
    'aria-label': `Show ${span(v.secs)} on ${day(v.ride.date, true)} at ${watts(v.watts)}` },
    h('span', {}, day(v.ride.date, year)), h('b', {}, watts(v.watts)), h('span', { 'aria-hidden': 'true' }, '↗'))
}

function inspect(point: DurationPoint, today: string, from: string) {
  const { seconds, best, recent, near } = point, peak = recent[0]
  const heading = h('h3', {}, `${durationName(seconds)} power`)
  if (!peak || !best) return [heading, h('p', {}, `No recent rides with ${span(seconds)} of recorded power.`),
    ...(best ? [h('h4', {}, 'Earlier best'), effortLink(best, true)] : [])]
  const same = best.ride === peak.ride
  const diff = Math.round(best.watts) - Math.round(peak.watts)
  const description = same ? `Best since ${day(from, true)}` : diff ? `${watts(diff)} below best` : 'Level with best'
  return [heading, h('div', { class: 'fp-value' }, h('b', {}, watts(peak.watts)), h('span', {}, description)),
    h('p', {}, `You came within 5% of your best on ${near} of ${plural(recent.length, 'day')} with power.`),
    h('h4', {}, 'Top recent days'), ...recent.slice(0, 3).map(v => effortLink(v, v.ride.date.slice(0, 4) !== today.slice(0, 4))),
    ...(near > 3 ? [h('details', {}, h('summary', {}, `${near - 3} more within 5%`),
      ...recent.slice(3, near).map(v => effortLink(v, true)))] : []),
    ...(!same ? [h('h4', {}, `Best since ${day(from, true)}`), effortLink(best, true)] : [])]
}

// Columns are the measured durations. The dashed line and diamonds remain
// visible behind a recent best even when the two curves coincide.
export function powerByDuration(profile: FitnessProfile, width: number, initial: number, change: (seconds: number) => void) {
  const { curve, from, today } = profile
  const panel = h('div', { class: 'fp-detail', 'aria-live': 'polite', 'aria-atomic': 'true' })
  const left = width < 500 ? 33 : 47, step = (width - left) / curve.length
  const x = (i: number) => left + step * (i + .5)
  const top = 12, height = width < 500 ? 167 : 223, bottom = top + height
  const maximum = Math.max(1, ...curve.map(p => p.best?.watts ?? 0))
  const unit = [25, 50, 100, 150, 200, 250, 300, 400, 500, 750].find(u => u * 5 >= maximum) ?? 1000
  const ticks = Math.ceil(maximum / unit), y = (w: number) => bottom - height * w / (ticks * unit)
  const plot = s('svg', { viewBox: `0 0 ${width} ${bottom + 3}`, width, class: 'fp-plot', 'aria-hidden': 'true' })
  const column = s('rect', { width: step, height: bottom, rx: 6, class: 'fp-column' })
  plot.append(column)
  for (let j = 0; j <= ticks; j++) {
    const v = j * unit
    plot.append(s('line', { x1: left, x2: width, y1: y(v), y2: y(v), class: 'fp-grid' }),
      s('text', { x: left - 5, y: y(v) + 4, 'text-anchor': 'end' }, String(v)))
  }
  for (const recent of [false, true]) {
    const group = s('g', { class: recent ? 'fp-recent' : 'fp-history' })
    let path = '', pen = false
    curve.forEach((p, i) => {
      const v = recent ? p.recent[0] : p.best
      if (!v) { pen = false; return }
      const a = x(i), b = y(v.watts)
      path += `${pen ? 'L' : 'M'}${a},${b}`
      pen = true
      group.append(recent ? s('circle', { cx: a, cy: b, r: 4.8 }) :
        s('rect', { x: a - 5, y: b - 5, width: 10, height: 10, transform: `rotate(45 ${a} ${b})` }))
    })
    group.prepend(s('path', { d: path }))
    plot.append(group)
  }
  const stem = s('line', { y1: 2, y2: bottom, class: 'fp-stem' })
  plot.insertBefore(stem, plot.querySelector('g'))
  const tip = h('div', { class: 'fp-tip', hidden: true })
  const frame = h('div', { class: 'fp-frame' }, plot, tip)
  const choices = h('div', { class: 'fp-durations', role: 'group', 'aria-label': 'Select power duration',
    style: `padding-left:${left}px;grid-template-columns:repeat(${curve.length},1fr)` })
  const buttons = curve.map((p, i) => h('button', {
    type: 'button', 'aria-label': `${span(p.seconds)}, recent ${watts(p.recent[0]?.watts ?? NaN)}, best ${watts(p.best?.watts ?? NaN)}, ${p.near} days within 5%`,
    click: () => choose(i), keydown: (e: KeyboardEvent) => {
      const next = e.key === 'ArrowLeft' ? Math.max(i - 1, 0) : e.key === 'ArrowRight' ? Math.min(i + 1, curve.length - 1)
        : e.key === 'Home' ? 0 : e.key === 'End' ? curve.length - 1 : -1
      if (next < 0) return
      e.preventDefault(); choose(next); buttons[next]!.focus()
    }
  }, h('b', {}, ...label(p.seconds).map(t => h('span', {}, t))), h('span', { class: p.near >= 2 ? 'repeated' : '' }, p.recent.length ? String(p.near) : '')))
  choices.append(...buttons)

  function choose(i: number) {
    tip.hidden = true
    const p = curve[i]!
    buttons.forEach((b, j) => b.setAttribute('aria-pressed', String(j === i)))
    column.setAttribute('x', String(x(i) - step / 2))
    stem.setAttribute('x1', String(x(i))); stem.setAttribute('x2', String(x(i)))
    panel.replaceChildren(...inspect(p, today, from))
    change(p.seconds)
  }
  function index(e: MouseEvent) {
    const bounds = plot.getBoundingClientRect()
    return Math.min(curve.length - 1, Math.max(0, Math.floor(((e.clientX - bounds.left) * width / bounds.width - left) / step)))
  }
  plot.addEventListener('click', e => choose(index(e)))
  plot.addEventListener('pointermove', e => {
    if (e.pointerType === 'touch') return
    const i = index(e), p = curve[i]!
    tip.replaceChildren(h('b', {}, span(p.seconds)), h('span', {}, `Recent · ${watts(p.recent[0]?.watts ?? NaN)}`),
      h('span', {}, `Best · ${watts(p.best?.watts ?? NaN)}`))
    tip.hidden = false
    tip.style.left = `${100 * (x(i) + (i >= curve.length / 2 ? -10 : 10)) / width}%`
    tip.style.transform = i >= curve.length / 2 ? 'translateX(-100%)' : ''
  })
  plot.addEventListener('pointerleave', () => { tip.hidden = true })
  choose(Math.max(0, curve.findIndex(p => p.seconds === initial)))
  const key = h('div', { class: 'fp-legend' }, h('b', {}, 'Watts'),
    h('span', {}, h('i', {}), 'Recent best'),
    h('span', {}, h('i', {}), `Best since ${day(from, true)}`))
  const figure = h('div', { class: 'fp-chart' }, key, frame, choices,
    h('p', { class: 'note' }, 'Numbers below each duration count days within 5% of your best. Choose a duration to see the rides.'))
  return { element: h('div', { class: 'fp-power' }, figure, panel), select: (secs: number) => {
    const i = curve.findIndex(p => p.seconds === secs)
    if (i >= 0) {
      choose(i)
      buttons[i]!.focus({ preventScroll: true })
      if (panel.getBoundingClientRect().bottom > innerHeight) frame.scrollIntoView({ block: 'start' })
    }
  } }
}
