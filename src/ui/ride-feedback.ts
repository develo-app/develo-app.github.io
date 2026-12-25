// Feedback belongs to a particular recording, even when a more recent ride is on screen.
import { LIBRARY } from '../calc/library.ts'
import { titleOf } from '../calc/plan.ts'
import { day } from '../words.ts'
import { h } from './dom.ts'
import type { askAfter, Said } from './plan-choices.ts'

export function scale(id: string, name: string, from: number, to: number, low: string, high: string, pick: (v: number) => void) {
  return h('fieldset', { class: 'plan-scale' }, h('legend', {}, name),
    h('div', { class: 'plan-numbers' }, ...Array.from({ length: to - from + 1 }, (_, i) => h('label', {},
      h('input', { type: 'radio', name: id, value: from + i, change: () => pick(from + i) }), h('span', {}, String(from + i))))),
    h('div', { class: 'plan-ends' }, h('span', {}, `${from} · ${low}`), h('span', {}, `${to} · ${high}`)))
}

export function rateRide(x: NonNullable<ReturnType<typeof askAfter>>, prefix: string, keep: (s: Said) => void) {
  const { date } = x.ride
  let effort: number | undefined, why: Said['why']
  const save = h('button', { type: 'button', class: 'button', id: prefix + '-rated', disabled: true, click: () => keep({ date, effort, why }) }, 'Save')
  const skip = h('button', { type: 'button', class: 'more', id: prefix + '-rate-skip', click: () => keep({ date, skip: true }) }, 'Skip')
  const reasons = [['tooHard', 'Too hard'], ['other', 'I ran out of time or had to stop for another reason']] as const
  const name = titleOf(x.type).replace('Threshold, ', '')
  return h('div', { class: `plan-notice plan-rate${prefix === 'review' ? '' : ' wide'}`, role: 'group', 'aria-label': 'After the workout' },
    h('p', {}, h('b', {}, `How hard did the ${name} workout feel on ${day(date)}?`),
      LIBRARY[x.type].increment ? ' Your answer helps set the next target.' : ' Your answer helps choose the next workout.'),
    scale(prefix + '-effort', 'Effort', 0, 10, 'no effort', 'as hard as possible', v => { effort = v; save.disabled = false }),
    x.cut && h('fieldset', { class: 'plan-cut' }, h('legend', {}, 'Why did you stop early?'),
      ...reasons.map(([v, label]) => h('label', {}, h('input', { type: 'radio', name: prefix + '-why', value: v,
        change: () => { why = v; save.disabled = false } }), label))),
    h('div', { class: 'plan-row' }, save, skip))
}
