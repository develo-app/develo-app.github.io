import { enduranceReview, type PowerRange, type StretchReading } from '../calc/endurance.ts'
import type { RideSummary } from '../calc/evaluate.ts'
import { median } from '../calc/stats.ts'
import { h } from './dom.ts'
import type { RideControl, Stretch } from './draw-ride.ts'
import { bpm, clock, watts } from './format.ts'
import { go, note, plural } from './shared.ts'

const powerText = (v: PowerRange) => `${v.low}–${watts(v.high)}`
const share = (v: number) => `${Math.round(100 * v)}%`
const duration = (secs: number) => secs && secs < 60 ? `${secs} s` : `${secs / 60} min`

/** Power targets here are a local, retrospective question. They never overwrite
 * the FTP setting, weekly totals, a future workout or the saved ride. */
export function rideEndurance(r: RideSummary, matches: RideSummary[], control: RideControl, pacing: HTMLElement) {
  const initial = enduranceReview(r)
  if (!initial) return pacing
  const base = initial
  const normal = matches.map(m => enduranceReview(m)).flatMap(x => x && x.total >= .9 * (x.total + x.missing) ? [x.inside / x.total] : [])
  const panel = h('div', { class: 'end-ride' }), results = h('div')
  const lower = h('input', { type: 'number', required: true, min: 1, max: 1999, value: base.range.low, 'aria-label': 'Low watts' })
  const upper = h('input', { type: 'number', required: true, min: 2, max: 2000, value: base.range.high, 'aria-label': 'High watts' })
  const custom = h('summary'), form = h('details', {}, custom,
    h('form', { submit: (e: Event) => {
      e.preventDefault()
      if (upper.valueAsNumber <= lower.valueAsNumber) {
        upper.setCustomValidity('Enter a higher number than the low end.'); upper.reportValidity(); return
      }
      const next = enduranceReview(r, { low: lower.valueAsNumber, high: upper.valueAsNumber })
      if (next) update(next)
    } }, h('label', {}, 'Low W', lower), h('label', {}, 'High W', upper),
    h('button', { type: 'submit' }, 'Apply'), h('button', { type: 'button', click: () => update(base) }, 'Reset')),
    note('This ride only. The default is 55% to under 75% of the threshold before the ride.'))
  for (const el of [lower, upper]) el.addEventListener('input', () => upper.setCustomValidity(''))
  const targets = new Map<Stretch, HTMLButtonElement>()
  let current = base
  const inform = control.changed
  control.changed = (k, zoomed) => {
    inform?.(k, zoomed)
    for (const [v, button] of targets) button.setAttribute('aria-pressed', String(v === k))
  }
  function button(v: StretchReading, name: string) {
    const k: Stretch = { ...v, name, kind: 'best' }
    const row = h('button', { type: 'button', class: 'review-row', 'aria-pressed': 'false', click: () => control.select?.(k) },
      h('span', {}, name, h('small', {}, `${clock(v.start)} – ${clock(v.start + v.secs)} · ${watts(v.watts)}`)), h('b', {}, duration(v.secs)))
    targets.set(k, row)
    return row
  }
  function update(x: typeof base) {
    const { range, inside, above, below, total, longest, high, pulse } = x
    if (targets.size) control.select?.()
    current = x; targets.clear()
    const defaultRange = base.range.low === range.low && base.range.high === range.high
    lower.value = String(range.low); upper.value = String(range.high); upper.setCustomValidity('')
    custom.textContent = `Endurance range · ${powerText(range)}`
    form.open = false
    control.band = [range.low, range.high]
    control.setBand?.(control.band)
    const groups = [below, inside, above], words = ['Below', 'In range', 'Above']
    const track = h('div', { class: 'end-track', 'aria-hidden': 'true' }, ...groups.map(v => h('i', { style: `width:${100 * v / total}%` })))
    const amounts = h('div', { class: 'end-amounts' }, ...groups.map((v, i) => h('div', {},
      h('span', {}, h('i'), words[i]!), h('b', {}, duration(v)))))
    const typical = defaultRange && normal.length >= 3 && x.total >= .9 * (x.total + x.missing) &&
      note(`Your median was ${share(median(normal))} across ${plural(normal.length, 'similar ride')} at the same percentage of threshold.`)
    const rate = h('div', { class: 'end-rate' }, h('h4', {}, 'Heart rate at similar power'))
    if (pulse) {
      const { first, last, difference, pairs } = pulse
      rate.append(h('div', { class: 'end-rate-sides' }, ...[first, last].map((v, i) => h('div', {},
        h('span', {}, i ? 'Later' : 'Earlier'), h('b', {}, bpm(v.hr)), h('span', {}, `at ${watts(v.watts)}`)))),
        h('p', {}, difference ? `Heart rate averaged ${bpm(Math.abs(difference))} ${difference > 0 ? 'higher' : 'lower'} later in the ride.` : 'Average heart rate held steady.'),
        h('details', {}, h('summary', {}, `See ${plural(pairs.length, 'matched pair')}`),
          ...pairs.flatMap((p, i) => [button(p.early, `Pair ${i + 1} · ${bpm(p.early.hr)}`), button(p.late, `Pair ${i + 1} · ${bpm(p.late.hr)}`)])))
    } else rate.append(note(!Number.isFinite(r.facts!.hr) ? 'No heart rate recorded.' : !x.paired ? 'This file lacks paired heart-rate samples.' :
      'Too few comparable stretches. A comparison needs two pairs of steady three-minute efforts.'))
    const text = h('div', {}, h('div', { class: 'end-total' }, h('b', {}, share(inside / total)), ' of recorded time in range'),
      track, amounts, typical, x.missing > 0 && note(`${clock(x.missing)} left out for missing or partial readings.`),
      longest && button(longest, 'Longest in range'), high && button(high, 'Longest above range'),
      (longest || high) && h('p', { class: 'review-hint' }, 'Select once to highlight, again to zoom in.'),
      rate, h('details', {}, h('summary', {}, 'How this is measured'),
        note('The green band shows your chosen watts. Complete 30-second averages count toward time in range, including warm-up and cool-down. A gap breaks a stretch. Power zones below use individual seconds.'),
        note('After the first ten minutes, Develo divides the remaining three-minute stretches into two equal groups and drops any extra stretch at the end. Each stretch stays in range with at most 15 W between its highest and lowest averages. Matched stretches differ by at most 5 W.')),
      h('a', { href: go('better') }, 'See endurance over time'))
    results.replaceChildren(text)
  }
  update(base); panel.append(form, results)
  const tabs = ['Endurance', 'Pacing'].map((name, i) => h('button', { type: 'button', 'aria-pressed': String(i === 0), click: () => {
    if ((i === 0) === !panel.hidden) return
    panel.hidden = i === 1; pacing.hidden = !panel.hidden
    tabs.forEach((tab, j) => tab.setAttribute('aria-pressed', String(i === j)))
    control.setBand?.(i === 0 ? [current.range.low, current.range.high] : undefined)
  } }, name))
  pacing.hidden = true
  return h('div', {}, h('div', { class: 'pills end-tabs', role: 'group', 'aria-label': 'Review focus' }, ...tabs), panel, pacing)
}
