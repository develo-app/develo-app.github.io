// Questions and suggestions about the plan that Now and Plan share. None of them has to be answered, and every one can be taken back.
import { ENOUGH, isoOf, titleOf, turnOf } from '../calc/plan.ts'
import { day } from '../words.ts'
import { h } from './dom.ts'
import { planTime } from './draw-plan.ts'
import { askDid, weekOffer, workoutOn, type Coming, type Did, type Kept } from './plan-choices.ts'
import { plural, type Kid } from './shared.ts'

/** Changes the choices, saves them, and draws the page again. `told` says what happened. */
export type Decide = (edit: (k: Kept) => void, told: string) => void
const card = (name: string, ...kids: Kid[]) => h('div', { class: 'plan-notice', role: 'group', 'aria-label': name }, ...kids)
const button = (id: string, text: string, click: () => void, quiet = false) => h('button', { type: 'button', id, class: quiet ? 'more' : 'button', click }, text)
const row = (...kids: Kid[]) => h('div', { class: 'plan-row' }, ...kids)
const name = (w: string) => titleOf(w as Parameters<typeof titleOf>[0]).replace('Threshold, ', '')

/** Asked once, while there are only a few weeks of rides. */
export function introCard(c: Coming, prefix: string, decide: Decide) {
  if (!c.askFirst) return null
  return card('Your experience', h('div', {}, h('p', {}, h('b', {}, 'Do you already do interval workouts?')), h('p', { class: 'note' }, `Your rides stay easy until you answer or ${ENOUGH.weeks} weeks of rides are here.`)),
    row(button(`${prefix}-used`, 'Yes, regularly', () => decide(k => { k.knows = true; k.training.experience = 'regular' }, 'Your plan now includes interval workouts.')),
      button(`${prefix}-not-yet`, 'Not yet', () => decide(k => { k.training.experience = 'new' }, 'Your rides stay easy. You can change this under Training preferences on the Plan page.'), true)))
}

const SAID: Record<Did, string> = { all: 'Saved. The day counts as a hard day.', part: 'Saved. The day counts as a hard day.', other: 'Saved. The plan no longer counts this workout.' }
/** A planned workout that the recording does not show. */
export function didCard(c: Coming, prefix: string, decide: Decide) {
  const u = askDid(c); if (!u) return null
  const say = (id: string, text: string, did: Did) => button(`${prefix}-did-${did}`, text, () => decide(k => { k.did[u.date] = did }, SAID[did]), id === 'quiet')
  return card('After the workout', h('div', {}, h('p', {}, h('b', {}, `Did you do the ${name(u.asked.workout)} workout on ${day(u.date)}?`)),
    h('p', { class: 'note' }, `${u.ride.facts ? 'It could not be found in the recording.' : 'The recording has no power to show it.'} Until you answer, the plan counts it as done.`)),
    row(say('', 'All of it', 'all'), say('quiet', 'Part of it', 'part'), say('quiet', 'Something else', 'other')))
}

/** Easier days after a break, being sick, or a main race. Skipping them can be undone for as long as they would last. */
export function returnCard(c: Coming, prefix: string, decide: Decide, undo = true) {
  const b = c.back; if (!b?.days.length) return null
  const why = b.cause === 'race' ? 'after your main race' : b.cause === 'sick' ? 'after being sick' : `after ${plural(b.size, 'day')} without a ride`
  if (b.skipped) return undo ? card('Easier days', h('p', {}, `You skipped the easier days ${why}.`), button(`${prefix}-return`, 'Use the easier days', () => decide(k => { k.skipReturn = k.skipReturn.filter(v => v !== b.key) }, 'The next days are easier again.'), true)) : null
  const calm = b.days.filter(d => d.noHard).at(-1)
  return card('Easier days', h('div', {}, h('p', {}, h('b', {}, `Easier days ${why}, until ${day(isoOf(b.until))}.`)),
    h('p', { class: 'note' }, `Rides are shorter${calm ? `, and there is no hard workout before ${day(isoOf(calm.date + 1))}` : ''}. ${b.cause === 'break' ? 'If you rode without recording, you can skip this.' : 'You can skip this if you feel recovered.'}`)),
    button(`${prefix}-skip-return`, 'Skip the easier days', () => decide(k => { k.skipReturn.push(b.key) }, 'Your usual plan is back.'), true))
}

/** Another usual week or number of hard days, when the rides of the last weeks differ clearly from the plan. */
export function weekCard(k: Kept, c: Coming, decide: Decide) {
  const o = weekOffer(k, c), was = k.base?.week; if (!o || !was) return null
  const { week: w, hours, hard } = o, say = (v: typeof w) => [hours && planTime(v.total), hard && plural(v.most, 'hard day')].filter(x => typeof x === 'string').join(' and ')
  const why = [hours && `You have ridden about ${planTime(w.total)} a week lately, and the plan is built for ${planTime(was.total)}.`, hard && (w.most > 2 ? 'You had three hard days in most of the last weeks.' : `You have kept up with ${plural(was.most, 'hard day')} a week. Two is the usual number.`)].filter(x => typeof x === 'string').join(' ')
  return card('Your usual week', h('p', {}, h('b', {}, why)),
    row(button('plan-week-new', `Plan for ${say(w)}`, () => decide(k => { k.base = { week: w, on: isoOf(c.today) } }, 'Your usual week has changed.')),
      button('plan-week-keep', `Keep ${say(was)}`, () => decide(k => { k.base = { week: was, on: isoOf(c.today) } }, 'Your usual week stays as it was.'), true)))
}

/** Two main races so close together that easier days take over the training between them. */
export function racesCard(c: Coming) {
  const x = c.taper.close; if (!x) return null
  return card('Main races', h('p', {}, h('b', {}, `Your main races on ${day(isoOf(x[0]))} and ${day(isoOf(x[1]))} are ${plural(x[1] - x[0], 'day')} apart.`), ' With easier days before and after both, little time is left for training. If one matters more, keep only that one as a main race. Edit an event to change it.'))
}

/** What this week is for, in the usual rotation. */
export function turnLine(k: Kept, c: Coming): string {
  if (!k.byFeel || k.training.focus !== 'usual' || c.askFirst || c.back && !c.back.skipped || c.easier.state === 'accepted' || !c.plan.some(d => d.kind === 'hard')) return ''
  let week = 1; while (week < 3 && turnOf(c.start - 7 * week) === turnOf(c.start)) week++
  if (c.noPower) return `Week ${week} of 3 with the same workouts, by feel.`
  return week === 1 ? 'Week 1 of 3. The first workout of each type is by feel and sets the next target.' : `Week ${week} of 3. ${c.plan.some(d => d.kind === 'hard' && workoutOn(d, c).feel) ? 'A type of workout not ridden yet in these weeks is by feel. After that, targets follow your last workout.' : 'The workouts stay the same, and the targets follow your last ones.'}${week === 3 ? ' The next three weeks start on Monday.' : ''}`
}
