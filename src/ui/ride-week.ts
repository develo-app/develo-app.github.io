import { finished } from '../calc/adapt.ts'
import type { RideSummary } from '../calc/evaluate.ts'
import { LIBRARY } from '../calc/library.ts'
import { dayOf, isoOf } from '../calc/plan.ts'
import { responseText } from '../calc/response.ts'
import { workoutId } from '../calc/workouts.ts'
import { day } from '../words.ts'
import { h } from './dom.ts'
import { planTime } from './draw-plan.ts'
import { watts } from './format.ts'
import { comingWeek, KEEP, readKept, saveKept, targetOf, workoutOn, type Coming, type Kept } from './plan-choices.ts'
import { goalText } from './plan-words.ts'
import { rateRide } from './ride-feedback.ts'
import { go, part, plural, table } from './shared.ts'
import { state } from './state.ts'

function description(d: Coming['plan'][number], c: Coming) {
  const w = workoutOn(d, c)
  return [w.title, w.hours > 0 && planTime(w.hours), w.watts > 0 && watts(w.watts)].filter(Boolean).join(' · ')
}

/** Compare only dates that occur in both plans. In particular, omitting today's
 * ride can make the plan start today instead of tomorrow. */
export function compareWeeks(c: Coming, without: Coming) {
  return c.plan.flatMap(d => {
    const other = without.plan.find(x => d.date === x.date)
    return other ? [{ date: isoOf(d.date), current: description(d, c), omitted: description(other, without) }] : []
  })
}

/** The same week without one ride. The usual week stays as it is: one ride can move that estimate, and the plan would then change
 * for a reason that has little to do with the ride, such as more hard days because this one was hard. */
export const weekWithout = (k: Kept, c: Coming, r: RideSummary, rides: RideSummary[]) =>
  comingWeek(k, rides.filter(v => v.id !== r.id), { today: state.source.today, ftp: state.source.ftp, guess: state.source.guess, own: state.source.own, id: state.source.id, suggested: c.suggested })

export function rideWeek(r: RideSummary, rides: RideSummary[]) {
  const age = dayOf(state.source.today) - dayOf(r.date)
  if (age < 0 || age > KEEP) return null
  const box = h('div', { class: 'review-week' })
  const status = h('p', { class: 'note', role: 'status', tabindex: -1 })
  function draw(edit = false) {
    const k = readKept(), c = comingWeek(k), without = weekWithout(k, c, r, rides)
    const compared = compareWeeks(c, without)
    const changes = compared.filter(x => x.current !== x.omitted)
    const type = c.matched.some(v => v.id === r.id) && r.facts?.workout ? workoutId(r.facts.workout) : null
    const recorded = type && c.history[type].find(v => v.date === r.date)
    const feedback = h('div'), why = type && responseText(type, c)
    if (type && recorded) {
      const saved = k.said[r.id], answered = saved?.date === r.date
      const request = { type, ride: r, cut: !finished(recorded) }
      if (answered && !edit) {
        const answer = saved.skip ? 'You skipped the effort rating.' : [saved.effort !== undefined && `Effort ${saved.effort} out of 10`,
          saved.why === 'tooHard' && 'Too hard', saved.why === 'other' && 'Stopped for another reason'].filter(Boolean).join(' · ')
        feedback.append(h('p', {}, h('strong', {}, answer), ' ', h('button', { type: 'button', class: 'more', click: () => {
          draw(true); box.querySelector<HTMLElement>('input:checked, input')?.focus()
        } }, saved.skip ? 'Rate this ride' : 'Edit rating')))
      } else {
        const form = rateRide(request, 'review', said => {
          const next = readKept()
          next.said[r.id] = said
          if (!saveKept(next)) { status.textContent = 'This browser couldn’t save your answer. Try again.'; status.focus(); return }
          draw(); status.textContent = said.skip ? 'Rating skipped.' : 'Saved. Your plan is up to date.'; status.focus({ preventScroll: true })
        })
        if (answered) {
          for (const i of form.querySelectorAll('input')) {
            if (i.value === String(saved.effort) || i.value === saved.why) { i.checked = true; i.dispatchEvent(new Event('change')) }
          }
          form.append(h('button', { type: 'button', class: 'more', click: () => { draw(); box.querySelector('button')?.focus() } }, 'Cancel'))
        }
        feedback.append(form)
      }
      const asked = k.asked[r.date]
      if (asked) feedback.append(h('p', {}, `You completed ${recorded.done} of ${recorded.planned} planned blocks.${asked.watts ? ` The target was ${watts(asked.watts)}.` : ' This session was by feel.'}`))
      if (LIBRARY[type].increment && c.goals[type].from?.date === r.date) {
        const target = targetOf(type, c)
        feedback.append(h('h3', { class: 'review-target' }, `Current target · ${watts(target.watts)}`),
          h('p', {}, goalText(target, state.source.ftp)))
      }
      if (why) feedback.append(h('p', {}, why))
    }
    const range = compared.length ? `${day(compared[0]!.date)} to ${day(compared.at(-1)!.date)}` : ''
    const summary = changes.length ? `This ride changes ${plural(changes.length, 'day')} of your plan from ${range}.` :
      `Your sessions from ${range} stay the same with or without this ride.`
    const first = compared[0]
    const impact = h('div', {}, h('h3', {}, 'Upcoming rides'), h('p', {}, summary),
      changes.length ? table(['Date', 'Without ride', 'Current plan'], changes.map(x => [day(x.date), x.omitted, h('a', { href: go(`plan/${x.date}`) }, x.current)])) :
        first && h('a', { class: 'review-next', href: go(`plan/${first.date}`) }, day(first.date), ' · ', first.current, ' →'),
      h('p', { class: 'note' }, 'Both weeks use your current settings and the same usual week. Only the dates they share are compared.'),
      h('a', { href: go('plan') }, 'Open your plan'))
    box.replaceChildren(...(feedback.childElementCount ? [feedback] : []), impact)
  }
  draw()
  return part('Your week', status, box)
}
