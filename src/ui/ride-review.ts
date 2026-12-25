import type { RideSummary } from '../calc/evaluate.ts'
import { modelEfforts } from '../calc/power-estimates.ts'
import { afterWork, WORK_STEP, type Durable } from '../calc/durability.ts'
import { kjText, lateWork } from './late-work.ts'
import { reviewRide, rideSplits } from '../calc/ride-review.ts'
import { median } from '../calc/stats.ts'
import { day } from '../words.ts'
import { h, unseen } from './dom.ts'
import type { RideControl, Stretch } from './draw-ride.ts'
import { bpm, clock, hours, watts } from './format.ts'
import { rideEndurance } from './ride-endurance.ts'
import { go, place, plural } from './shared.ts'
import './css/ride-review.css'

const difference = (v: number) => v === 0 ? 'Even' : `${v > 0 ? '+' : '−'}${Math.abs(v)} W`

export function rideReview(r: RideSummary, rides: RideSummary[], stretches: Stretch[], control: RideControl) {
  const f = r.facts
  if (!f) return null
  const { splits, matches, heart } = reviewRide(r, rides)
  const blocks = stretches.filter(k => k.kind === 'block'), efforts = stretches.filter(k => k.kind === 'best')
  const work = lateWork(), late = afterWork(r)[work / WORK_STEP]
  const fromProfile = efforts.some(e => e.workKj)
  if (late && !fromProfile) efforts.push({ ...late, kind: 'best', workKj: work, name: `5 min after ${kjText(work)}`, hr: NaN })
  if (!splits.length && !efforts.length && !heart) return null
  const sets = blocks.some(k => k.label), unit = blocks.length ? sets ? 'set' : 'interval' : 'quarter'
  const parts: Stretch[] = splits.map((v, i) => blocks[i] ?? { ...v, kind: 'best', name: `Quarter ${i + 1}`, hr: NaN })
  const change = parts.length > 1 ? Math.round(parts.at(-1)!.watts) - Math.round(parts[0]!.watts) : null
  const heading = sets ? 'Power on the hard efforts' : blocks.length ? 'Interval power' : 'Power by quarter'
  const intro = change === null ? '' : change === 0 ? `You averaged the same watts in the first and last ${unit}.` :
    `You averaged ${watts(Math.abs(change))} ${change > 0 ? 'more' : 'less'} in the last ${unit} than in the first.`
  const benchmarks = matches.map(v => ({ ride: v, splits: rideSplits(v) }))
  const typical = matches.length >= 3
  const select = h('select', { 'aria-label': 'Compare this ride with', change: draw },
    typical && h('option', { value: 'all' }, `Median of ${matches.length} similar rides`),
    ...matches.map((v, i) => h('option', { value: i }, `${day(v.date, true)} · ${hours(v.minutes)}`)))
  const content = h('div'), buttons = new Map<Stretch, HTMLButtonElement>()
  let selected: Stretch | undefined
  control.changed = k => {
    selected = k
    for (const [v, b] of buttons) b.setAttribute('aria-pressed', String(v === k))
  }
  function draw() {
    buttons.clear()
    const one = benchmarks[Number(select.value)], compare = one ? [one] : benchmarks
    function reference(values: number[]) {
      const ok = values.filter(Number.isFinite)
      return ok.length >= (one ? 1 : 3) ? Math.round(median(ok)) : NaN
    }
    const baselines = parts.map((_, i) => reference(compare.map(v => v.splits[i]?.watts ?? NaN)))
    const scale = Math.max(1, ...parts.map(v => v.watts), ...baselines.filter(Number.isFinite))
    function row(k: Stretch, name: string, base: number, bar: boolean) {
      const diff = Number.isFinite(base) ? difference(Math.round(k.watts) - base) : ''
      const b = h('button', { type: 'button', class: 'review-row', 'aria-pressed': String(k === selected),
        title: `${clock(k.start)} to ${clock(k.start + k.secs)}${diff ? ` · Compared with ${watts(base)}` : ''}`,
        click: () => control.select?.(k) },
        h('span', {}, name), bar && h('span', { class: 'review-bar' }, h('i', { style: `width:${100 * k.watts / scale}%` }),
          !!diff && h('i', { class: 'review-tick', style: `left:${100 * base / scale}%` })),
        h('b', {}, watts(k.watts)), matches.length > 0 && h('span', { class: 'review-delta' }, diff || unseen('No comparison')))
      buttons.set(k, b)
      return b
    }
    const list = parts.map((v, i) => row(v, `${unit === 'quarter' ? 'Q' : unit === 'set' ? 'Set ' : '#'}${i + 1}`, baselines[i]!, true))
    const best = efforts.map(k => row(k, k.name.replace(/^Best /, ''), reference(compare.map(v =>
      (k.workKj ? afterWork(v.ride, k.secs as Durable)[k.workKj / WORK_STEP] :
        v.ride.facts!.efforts.find(e => e.secs === k.secs) ?? modelEfforts(v.ride).find(e => e.secs === k.secs))?.watts ?? NaN)), false))
    content.replaceChildren(...(one ? [h('a', { class: 'review-source', href: go(`ride/${one.ride.id}`) }, `Open ${one.ride.name} ↗`)] : []),
      ...(list.length ? [h('h4', {}, heading), h('div', { class: 'review-bars' }, ...list)] : []),
      ...(best.length ? [h('h4', {}, 'Best power'), ...best] : []))
  }
  draw()
  const pacing = h('div', {},
    h('h3', {}, 'Pacing'), intro && h('p', {}, intro),
    matches.length > 0 && h('label', {}, 'Compare with', select),
    content,
    h('p', { class: 'review-hint' }, 'Select once to highlight, again to zoom in.'),
    matches.length > 0 && h('details', {}, h('summary', {}, 'Which rides count?'),
      h('p', {}, `Up to 12 earlier ${r.race ? 'races' : blocks.length ? 'workouts' : r.commute ? 'commutes' : 'rides'} ${place(r)} in the prior year, within 25% of this ride’s length.${blocks.length ? ' The format, number of efforts and their length must also match.' : ''}${typical ? ' A median needs at least three readings.' : ''} The marks and differences use the comparison above.`)),
    heart && h('div', { class: 'review-steady' }, h('h4', {}, `Steady riding near ${watts(heart.watts)}`),
      h('p', {}, `Your median heart rate was ${bpm(heart.hr)}. Across ${plural(heart.count, 'earlier ride')} ${place(r)} in the previous 90 days, it was ${bpm(heart.typical)}. Each ride had at least three steady stretches within 5 W.`)),
    r.race && h('a', { href: go('plan/event') }, 'Plan your next race'))
  return h('aside', { class: 'review-side', 'aria-label': 'Ride comparisons' }, rideEndurance(r, matches, control, pacing))
}
