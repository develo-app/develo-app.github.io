// The steps of a workout that builds up: a picture of all of them, why this one is planned, and what leads to the next.
import { GOAL } from '../calc/adapt.ts'
import { isSweetSpot, LIBRARY, minSeconds } from '../calc/library.ts'
import type { Interval } from '../calc/plan.ts'
import { CLIMB, type Progress } from '../calc/progression.ts'
import { sum } from '../calc/stats.ts'
import { day } from '../words.ts'
import { planTime } from './draw-plan.ts'
import { h } from './dom.ts'

/** "3 x 15 min" or "2 sets". */
export const stepName = (id: Interval) => id === 'down' ? '1 set' : LIBRARY[id].title.replace(/^(Threshold|Sweet spot|Decreasing intervals), /, '')
const work = (id: Interval) => sum(LIBRARY[id].sequence.flatMap(b => b.phases.filter(([, k]) => k === 'work').map(([s]) => s))) / 60
const unit = (id: Interval) => id === 'down' ? 'efforts' : id === 'down2' || id === 'down3' ? 'sets' : 'intervals'

/** Why this step is planned. */
export function progressText(p: Progress): string {
  const id = p.steps[p.at]!, s = p.last, was = s && p.steps[p.lastStep]!, on = s ? day(s.date) : '', sets = p.ladder === 'sets'
  const cut = !!s && s.done < s.planned
  if (p.at < p.due) return `${stepName(p.steps[p.due]!)} is next, but it needs ${planTime(minSeconds(p.steps[p.due]!) / 3600)}. This is the longest step that fits the day.`
  switch (p.code) {
    case 'chosen': return `You chose ${stepName(id)} in Training preferences.`
    case 'start': return sets ? `With your experience, you start with ${stepName(id)}.` : `Step ${p.at + 1} of ${p.steps.length} is the starting point for your experience.`
    case 'up': return `You finished ${stepName(was!)} on ${on}${s!.feel || sets ? '' : ' and held the power'}, so this is the next step.`
    case 'week': return `You did this step on ${on}. It comes once more, because the next step waits at least ${CLIMB.days} days.`
    case 'back': return `On ${on} you ${cut ? `finished ${s!.done} of ${s!.planned} ${unit(was!)}` : `rated ${stepName(was!)} as too hard`}, so this goes back one step.`
    case 'top': return sets ? 'You have finished three sets before, and this is the last step.' : isSweetSpot(id) ? 'This is the last step. From here the power goes up with your FTP.' : 'This is the last step. From here the target power goes up when you hold it.'
    case 'repeat': return `This step comes again. On ${on} ${cut ? `you finished ${s!.done} of ${s!.planned} ${unit(was!)}` : (s!.effort ?? 0) > GOAL.effort && !s!.feel ? `you rated the effort ${s!.effort} out of 10` : 'your power was uneven or below the target'}.`
  }
}
/** What leads to the next step. */
export function nextStepText(p: Progress): string {
  const next = p.steps[p.at + 1]; if (!next || p.code === 'chosen') return ''
  return p.steps[p.at] === 'down' ? `Next: ${stepName(next)} at a lower power, once you finish all ${LIBRARY.down.blocks} efforts.` : `Next: ${stepName(next)}, once you finish every ${unit(p.steps[p.at]!).slice(0, -1)} with even power and an effort of ${GOAL.effort} out of 10 or less.`
}
/** All steps in order. The present one is filled, and earlier ones have a ring. */
export function stepsPicture(steps: readonly Interval[], at: number | null) {
  return h('ol', { class: 'steps', 'aria-label': 'Steps' }, ...steps.map((id, i) => h('li', { class: at === null ? '' : i < at ? 'before' : i === at ? 'now' : '', 'aria-current': i === at ? 'step' : undefined },
    h('i', { 'aria-hidden': 'true' }), h('b', {}, stepName(id)), h('span', {}, `${Math.round(work(id))} min of work`), h('span', {}, `${planTime(minSeconds(id) / 3600)} ride`))))
}
export const stepsPart = (p: Progress | undefined) => p && p.steps.length > 1 ? h('div', { class: 'steps-part' }, stepsPicture(p.steps, p.at), nextStepText(p) && h('p', { class: 'note' }, nextStepText(p))) : null
