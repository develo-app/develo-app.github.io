// The experiment belongs to the open comparison. None of the simulated data enters the rider's history.
import { bestTarget, paceClimb, pacingBounds, type PacingMode, type PacingResult } from '../calc/climb-pacing.ts'
import { climbSplits, sectionStats } from '../calc/climb-splits.ts'
import type { Climb } from '../calc/climbs.ts'
import type { Time } from './climb-links.ts'
import { clock, distance, watts } from './format.ts'
import { h, s } from './dom.ts'

type Mode = Exclude<PacingMode, 'best'>
export interface Scenario { source: string; mode: Mode; values: Partial<Record<Mode, number>>; expanded: boolean }
export const initialPace = (t: Time): Scenario => ({ source: t.id, mode: 'watts', values: {}, expanded: false })
export const usableForPacing = (t: Time) => !!t.ride.facts && pacingBounds(t.climb, 'watts').ok

interface Controls {
  times: Time[]; source: Time; best: Time; choice: Scenario
  label(t: Time): string
  change(focus: string): void
  pause(): void
  race(): void
  jump(share: number): void
}

const scenarios: [Mode, string, string][] = [
  ['watts', 'Adjust power', 'M2 13H26M2 7H26M22 3l4 4-4 4'],
  ['target', 'Target time', 'M14 1a8 8 0 1 0 .01 0M14 4v5l4 2'],
  ['start', 'Easier start', 'M2 14h7V9h8V5h9'],
  ['steep', 'Push on steeper parts', 'M2 15l7-7 4 4 8-10 5 7'],
]
const elapsed = (c: Climb) => c.detail!.secs.at(-1)! - c.detail!.secs[0]!
const delta = (v: number) => (v > 0 ? '+' : v < 0 ? '−' : '') + watts(Math.abs(v))
const changeText = (v: number) => {
  const gap = Math.round(Math.abs(v))
  return gap ? `${gap < 60 ? gap + ' s' : clock(gap)} ${v > 0 ? 'faster' : 'slower'}` : 'Same time'
}

export function readTarget(value: string) {
  const parts = value.trim().split(':')
  if (parts.length < 2 || parts.length > 3 || !/^\d+$/.test(parts[0]!) ||
    !parts.slice(1).every(v => /^[0-5]\d$/.test(v))) return NaN
  return parts.reduce((t, n) => t * 60 + Number(n), 0)
}

function resultView(result: PacingResult, base: Time, best: Time, mode: Mode) {
  if (!result.ok) return h('p', { class: 'pace-unavailable' }, result.reason)
  const start = elapsed(base.climb), finish = elapsed(result.climb), target = mode === 'target'
  const row = (name: string, css: string, time: number, kj: number) => h('div', {},
    h('span', {}, h('i', { class: `climbs-swatch ${css}` }), name),
    h('b', {}, clock(time)), h('b', {}, watts(kj * 1000 / time)), h('b', {}, Math.round(kj) + ' kJ'))
  const gap = Math.round(start) - Math.round(finish)
  const diff = Math.round(result.climb.watts) - Math.round(base.climb.watts)
  const powerChange = diff || gap === 0 ? delta(diff) : gap > 0 ? 'Under 1 W more' : 'Under 1 W less'
  return h('div', { class: 'pace-output' },
    h('div', { class: 'pace-total' }, h('span', {}, target ? 'Estimated average power needed' : 'Estimated finish'),
      h('strong', {}, target ? watts(result.climb.watts) : clock(finish)),
      h('b', {}, target ? powerChange : changeText(gap))),
    h('div', { class: 'pace-comparison' },
      h('div', {}, h('span', {}, 'Ride'), h('span', {}, 'Time'), h('span', {}, 'Avg. power'), h('span', {}, 'Work')),
      row('Recorded', base === best ? 'gold' : 'plain', start, result.baseKJ),
      row('Virtual', 'easy', finish, result.workKJ)),
    (Math.abs(gap) <= 2 && gap !== 0 || target && finish === bestTarget(best.climb)) && h('p', { class: 'pace-target' }, 'The model can’t reliably distinguish a few seconds at the finish.'))
}

// Time follows the replay clock above. Here, each column compares the same stretch of road.
function impactChart(jump: Controls['jump'], byTime: boolean) {
  const el = h('div', { class: 'pace-impact' })
  let current = 0, buttons: HTMLButtonElement[] = []
  const info = h('span')
  function mark(share: number) {
    current = share
    const i = Math.min(buttons.length - 1, Math.floor(share * buttons.length))
    if (buttons[i]?.hasAttribute('aria-current')) return
    buttons.forEach(b => b.removeAttribute('aria-current'))
    const active = buttons[i]
    if (active) {
      active.setAttribute('aria-current', 'location')
      info.textContent = active.title
    }
  }
  function draw(result: PacingResult) {
    el.hidden = !result.ok
    if (!result.ok) { el.replaceChildren(); buttons = []; return }
    const { climb, reference } = result
    const parts = climbSplits(reference, climb).map(r => {
      const a = sectionStats(reference, r), b = sectionStats(climb, r, true)
      const diff = byTime ? -r.gained : Math.round(b.watts) - Math.round(a.watts)
      const range = `${distance(r.from * climb.meters, 2)} to ${distance(r.to * climb.meters, 2)}`
      return { ...r, diff, title: `${range} · ${a.grade.toFixed(1)}% gradient · ${watts(a.watts)} → ${watts(b.watts)} · ${changeText(-r.gained)}` }
    })
    const high = Math.max(1, ...parts.map(p => Math.abs(p.diff)))
    const label = (v: number) => byTime ? `${v > 0 ? '+' : v < 0 ? '−' : ''}${Math.abs(v)} s` : delta(v)
    buttons = parts.map(p => h('button', { type: 'button', class: `pace-bar ${p.diff < 0 ? 'less' : 'more'}`,
      title: p.title, 'aria-label': `Go to ${p.title}`, style: `--amount:${Math.abs(p.diff) / high * 38}%`,
      click: () => jump((p.from + p.to) / 2) }, h('i'), h('b', {}, label(p.diff))))
    el.replaceChildren(h('div', { class: 'pace-impact-head' }, h('b', {}, byTime ? 'Time gained (+) or lost (−) by section' : 'Power change by distance'), info),
      h('div', { class: 'pace-bars' }, ...buttons),
      h('div', { class: 'pace-axis' }, h('span', {}, 'Start'), h('span', {}, 'Select a section to see it on the climb.'), h('span', {}, 'Finish')))
    mark(current)
  }
  return { el, mark, draw }
}

export function pacingPanel(o: Controls) {
  const { source, choice, times, best } = o
  const base = source.climb, mode = choice.mode, target = mode === 'target'
  const history = times.filter(t => t !== source && t.ride.facts).map(t => t.climb)
  const usable = new Set(times.filter(usableForPacing))
  const unavailable = { ok: false as const, reason: 'This ride has no power data. Pacing needs a recording with power throughout the climb.' }
  const bounds = source.ride.facts ? pacingBounds(base, mode, history) : unavailable
  const min = bounds.ok ? bounds.min : 0, max = bounds.ok ? bounds.max : 0
  const pb = bestTarget(best.climb)
  const initial = target ? Math.round(elapsed(base)) - Math.min(60, Math.round(elapsed(base) * .05)) : 10
  const value = Math.max(min, Math.min(max, choice.values[mode] ?? initial))
  const run = (v: number): PacingResult => !bounds.ok ? bounds
    : paceClimb(base, target ? { mode, targetSeconds: v, history } : { mode, watts: v, history })
  const result = run(value)
  const impact = impactChart(o.jump, mode === 'watts' || target)
  impact.draw(result)
  const switchRide = (id: string) => {
    choice.source = id
    choice.values = {}
    o.change('.pace-source select')
  }
  const select = h('select', { 'aria-label': 'Recorded ride for pacing', change: () => switchRide(select.value) }, ...times.map(t => h('option', { value: t.id, selected: source === t },
    `${o.label(t)} · ${clock(elapsed(t.climb))} · ${!t.ride.facts ? 'No power' : usable.has(t) ? watts(t.climb.watts) : 'Unavailable'}`)))
  const modes = h('div', { class: 'pace-modes', role: 'group', 'aria-label': 'Pacing strategy' },
    ...scenarios.map(([id, title, d]) => h('button', {
      type: 'button', 'aria-pressed': String(mode === id), click: () => {
        if (mode === id) return
        choice.mode = id
        o.change('.pace-modes [aria-pressed=true]')
      },
    }, s('svg', { viewBox: '0 0 28 19', 'aria-hidden': 'true' }, s('path', { d })), title)))
  const metric = mode === 'watts' ? 'Power change throughout' : mode === 'start' ? 'Power reduction at the start'
    : mode === 'steep' ? 'Extra power at the steepest point' : 'Finish time'
  const print = (v: number) => target ? clock(v) : mode === 'watts' ? delta(v) : watts(v)
  const amount = h('b', {}, print(value))
  const help = h('p', { class: 'note pace-explain' })
  function explain(r: PacingResult) {
    if (!r.ok) { help.textContent = ''; return }
    const diff = r.climb.detail!.watts.map((v, i) => v - r.reference.detail!.watts[i]!)
    const later = Math.round(Math.max(...diff)), less = Math.round(-Math.min(...diff))
    help.textContent = target ? 'The estimate changes power by the same amount over the whole climb.'
      : mode === 'watts' ? 'Add or subtract the same number of watts along the entire climb.'
      : mode === 'start' ? `Ease off for the first ${distance(base.meters / 4, 2)}, then add about ${watts(later)} for the rest. Total work stays the same.`
      : `Push harder on steeper pitches and ease off by up to ${watts(less)} on gentler ones. Total work stays the same.`
  }
  explain(result)
  const display = h('div', { class: 'pace-result', role: 'status' }, resultView(result, source, best, mode))
  const launch = h('button', { type: 'button', class: 'pace-race', hidden: !result.ok, click: o.race },
    s('svg', { viewBox: '0 0 16 16', 'aria-hidden': 'true' }, s('path', { d: 'M3 2L14 8 3 14Z' })), 'Replay both rides')
  const commit = (v: number, focus: string) => {
    choice.values[mode] = v
    o.change(focus)
  }
  const error = h('span', { class: 'pace-error', role: 'alert' })
  const field = h('input', { type: 'text', 'aria-label': 'Target finish time', value: clock(value), autocomplete: 'off', maxlength: 9 })
  // Keep an edited time from being mistaken for the result of the previous simulation.
  field.addEventListener('input', () => {
    o.pause()
    const pending = readTarget(field.value) !== value
    error.textContent = pending ? 'Select Set time to update the estimate.' : ''
    field.removeAttribute('aria-invalid')
    launch.hidden = display.hidden = impact.el.hidden = pending
  })
  const entry = h('form', { class: 'pace-time', submit: (e: Event) => {
    e.preventDefault()
    const v = readTarget(field.value)
    if (!(v >= min && v <= max)) {
      error.textContent = `Enter a time between ${clock(min)} and ${clock(max)}. Use minutes and seconds, or hours, minutes and seconds.`
      field.setAttribute('aria-invalid', 'true')
      field.focus(); return
    }
    commit(v, '.pace-time input')
  } }, h('label', {}, 'Finish time', field), h('button', { type: 'submit' }, 'Set time'),
    pb >= min && pb <= max && h('button', { type: 'button', class: 'pace-best', click: () => commit(pb, '.pace-best') }, 'Beat my best'), error)
  const slider = h('input', {
    type: 'range', min, max, step: 1, value, 'aria-label': metric, 'aria-valuetext': print(value),
    input: () => {
      o.pause()
      const v = slider.valueAsNumber
      amount.textContent = print(v)
      slider.setAttribute('aria-valuetext', print(v))
      if (target) { field.value = clock(v); error.textContent = ''; field.removeAttribute('aria-invalid') }
      const preview = run(v)
      display.replaceChildren(resultView(preview, source, best, mode))
      display.hidden = false
      launch.hidden = !preview.ok
      impact.draw(preview); explain(preview)
    },
    change: () => commit(slider.valueAsNumber, '.pace-adjust input'),
  })
  const alternate = !usable.has(source) && [...usable][0]
  const controls = h('div', { class: 'pace-controls' },
    h('label', { class: 'pace-source' }, 'Start with a recorded ride', select), usable.has(source) && modes,
    bounds.ok && target && entry,
    bounds.ok && h('label', { class: 'pace-adjust' }, !target && h('span', {}, metric, amount), slider,
      h('span', { class: 'pace-limits' }, h('small', {}, print(min)), h('small', {}, print(max)))),
    target && bounds.ok && h('p', { class: 'pace-pb' }, `Best time ${clock(best.climb.secs)}. `,
      pb < min ? 'Beating it would take a larger power increase than this model allows.' :
      value === pb ? 'The target is just under your best.' : ''),
    help)
  const detail = h('details', { class: 'pace-about', open: choice.expanded, toggle: () => { choice.expanded = detail.open } },
    h('summary', {}, 'How the estimate works'),
    h('p', {}, 'The model starts with your time and average power on each stretch of road. It estimates how a power change affects speed using the gradient and air resistance.'),
    result.ok && h('p', {}, result.comparisons
      ? `${result.comparisons} other ${result.comparisons === 1 ? 'ride helps' : 'rides help'} estimate the effect of drag on this climb.`
      : 'This estimate uses the selected ride alone.'),
    h('p', {}, 'The reference rider and bike weigh 85 kg together. The model uses a rolling resistance coefficient of 0.005 and scales resistance to match your recorded speed and power.'),
    h('p', {}, 'Wind, drafting and fatigue can change the result. Treat small time differences cautiously. Equal work in kilojoules can feel different depending on where you make the effort.'),
    h('p', {}, 'Both power lines use the climb’s averaged samples. Timing at the first and last samples can differ from the ride summary by a second. Virtual rides have no heart rate and never count as personal bests.'))
  return { result, value, impact, el: h('div', { class: 'pace-panel' }, controls,
    h('div', { class: 'pace-outcome' }, display, launch,
      alternate && h('button', { type: 'button', class: 'pace-race', click: () => switchRide(alternate.id) }, `Try ${o.label(alternate)}`), detail)) }
}
