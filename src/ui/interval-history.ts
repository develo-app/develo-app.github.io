import type { RideSummary } from '../calc/evaluate.ts'
import { tagOnly } from '../calc/interval-tags.ts'
import { workoutPower } from '../calc/workouts.ts'
import { day } from '../words.ts'
import { h } from './dom.ts'
import { hours, watts } from './format.ts'
import { go, note, place } from './shared.ts'
import './css/interval-history.css'

function entry(r: RideSummary) {
  const w = r.facts?.workout
  return h('li', {}, h('a', { href: go('ride/' + encodeURIComponent(r.id)) },
    h('span', {}, h('b', {}, day(r.date, true)), h('small', {}, `${place(r)} · ${hours(r.minutes)}`)),
    h('span', {}, h('b', {}, w?.label ?? r.intervalTag), h('small', {}, r.name)),
    h('span', {}, h('b', {}, w ? watts(workoutPower(w)) : 'Tag only'),
      h('small', {}, w ? r.intervalTag ? `Tagged · ${r.intervalTag}` : 'From power' : 'Intervals.icu')),
    h('span', { 'aria-hidden': 'true' }, '→')))
}

export function intervalHistory(all: RideSummary[]) {
  const tagged = all.filter(tagOnly), measured = all.length - tagged.length
  const choices = [
    ['All', all], ['Measured repeats', all.filter(r => r.facts?.workout)], ['Tag only', tagged]
  ] as const
  const list = h('ul', {}), more = h('button', { class: 'more', type: 'button', click: () => show(true) })
  let rows = all
  const buttons = choices.filter(([, rides]) => rides.length).map(([title, rides]) =>
    h('button', { type: 'button', 'aria-pressed': String(rows === rides), click: (event: MouseEvent) => {
      rows = rides
      buttons.forEach(b => b.setAttribute('aria-pressed', String(b === event.currentTarget)))
      show(false)
    } }, `${title} · ${rides.length}`))
  function show(extend: boolean) {
    const start = extend ? list.children.length : 0
    if (!extend) list.replaceChildren()
    const next = rows.slice(start, start + 8).map(entry)
    list.append(...next)
    if (extend) next[0]?.querySelector('a')?.focus({ preventScroll: true })
    more.hidden = list.children.length === rows.length
    more.textContent = `Show more (${rows.length - list.children.length})`
  }
  show(false)
  return h('details', { class: 'interval-history', open: !measured },
    h('summary', {}, 'Workout history', h('span', {}, `${measured} with measured repeats · ${tagged.length} by tag only`)),
    note('Power comparisons use the repeats Develo can measure, which may cover only part of a ride. An Intervals.icu tag alone sets no target and does not count as a hard day.'),
    buttons.length > 1 && h('div', { class: 'pills', role: 'group', 'aria-label': 'Filter workout history' }, ...buttons), list, more)
}
