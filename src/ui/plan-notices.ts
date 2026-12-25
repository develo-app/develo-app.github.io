// Questions and suggestions about the plan that Now and Plan share. None of them has to be answered, and every one can be taken back.
import { ENOUGH, isoOf, titleOf, turnOf } from '../calc/plan.ts'
import { RETURN } from '../calc/returning.ts'
import { day } from '../words.ts'
import { h } from './dom.ts'
import { planTime } from './draw-plan.ts'
import { askDid, weekOffer, workoutOn, type Coming, type Did, type Kept } from './plan-choices.ts'
import { list } from './plan-words.ts'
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
  const why = b.cause === 'race' ? 'after your race' : b.cause === 'sick' ? 'after being sick' : b.cause === 'strain' ? 'while you recover' : `after ${plural(b.size, 'day')} without a ride`
  if (b.skipped) return undo ? card('Easier days', h('p', {}, `You skipped the easier days ${why}.`), button(`${prefix}-return`, 'Use the easier days', () => decide(k => { k.skipReturn = k.skipReturn.filter(v => v !== b.key) }, 'The next days are easier again.'), true)) : null
  const calm = b.days.filter(d => d.noHard).at(-1)
  return card('Easier days', h('div', {}, h('p', {}, h('b', {}, `Easier days ${why}, until ${day(isoOf(b.until))}.`)),
    h('p', { class: 'note' }, `Rides are shorter${calm ? `, and there is no hard workout before ${day(isoOf(calm.date + 1))}` : ''}. ${b.cause === 'break' && b.size >= RETURN.veryLong ? 'Your hours come back over four weeks. ' : b.cause === 'strain' ? 'They end sooner once your heart rate at the same power is normal again, and go on for up to two weeks if it stays high. ' : ''}${b.cause === 'break' ? 'If you rode without recording, you can skip this.' : 'You can skip this if you feel recovered.'}`)),
    button(`${prefix}-skip-return`, 'Skip the easier days', () => decide(k => { k.skipReturn.push(b.key) }, 'Your usual plan is back.'), true))
}

/** Heart rate above the usual at the same power on several rides in a row. The cause can't be known from the rides, so the rider is asked. */
export function driftCard(c: Coming, prefix: string, decide: Decide) {
  const x = c.drift; if (x?.state !== 'high' || c.sickFrom !== null) return null
  const today = isoOf(c.today)
  return card('Your heart rate', h('div', {}, h('p', {}, h('b', {}, `Your heart rate was about ${Math.round(x.change)} bpm higher than usual at the same power on your last ${x.rides.length} easy rides.`), ` They were on ${list(x.rides.map(r => day(r.date)))}. How do you feel?`),
    h('p', { class: 'note' }, 'Sickness, fatigue, heat, altitude, poor sleep, and a different power meter can all cause this. Targets stay where they are until you answer.')),
    row(button(`${prefix}-drift-sick`, 'Sick', () => decide(k => { k.marks[today] = { what: 'ill', hours: null }; k.illness = null }, 'Your rides stay easy until you say that you have recovered.')),
      button(`${prefix}-drift-tired`, 'Tired', () => decide(k => { k.strain = { on: today, why: 'tired' } }, 'The next days are easier, until your heart rate is back to normal.')),
      button(`${prefix}-drift-fine`, 'Fine', () => decide(k => { k.strain = { on: today, why: 'other' } }, 'Your plan stays as it was.'), true)))
}
/** The end of a sickness. How bad it was decides how gradual the return is. */
export function wellCard(c: Coming, decide: Decide) {
  const well = (how: 'mild' | 'strong') => () => decide(k => { for (const d of Object.keys(k.marks)) if (k.marks[d]!.what === 'ill' && d >= isoOf(c.today)) delete k.marks[d]; k.well = isoOf(c.today); k.illness = how }, how === 'mild' ? 'Your first days back stay easy.' : 'Your next two weeks are easier.')
  return card('Sick or injured', h('div', {}, h('p', {}, h('b', {}, 'Rides stay easy until you have recovered.'), ' When your symptoms are gone, let Develo know how sick you were. The return is slower after a fever or a week or more of symptoms.'),
    h('p', { class: 'note' }, 'See a doctor before you ride again if you had chest pain or tightness, a pounding or irregular heartbeat, fainting, or unusual shortness of breath.')),
    row(button('plan-well', 'Recovered from a mild sickness', well('mild')), button('plan-well-strong', 'Recovered from a fever or longer sickness', well('strong'), true)))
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

/** Two A races so close together that easier days take over the training between them. */
export function racesCard(c: Coming) {
  const x = c.taper.close; if (!x) return null
  return card('A races', h('p', {}, h('b', {}, `Your A races on ${day(isoOf(x[0]))} and ${day(isoOf(x[1]))} are ${plural(x[1] - x[0], 'day')} apart.`), ' With easier days before and after both, little time is left for training. If one of them is more important to you, make the other a B or C race. Edit an event to change it.'))
}

/** What this week is for, in the usual rotation. */
export function turnLine(k: Kept, c: Coming): string {
  if (!k.byFeel || k.training.focus !== 'usual' || c.askFirst || c.back && !c.back.skipped || c.easier.state === 'accepted' || !c.plan.some(d => d.kind === 'hard')) return ''
  let week = 1; while (week < 3 && turnOf(c.start - 7 * week) === turnOf(c.start)) week++
  if (c.noPower) return `Week ${week} of 3 with the same workouts, by feel.`
  return week === 1 ? 'Week 1 of 3. The first workout of each type is by feel and sets the next target.' + (k.training.steady === 'threshold' ? ' The steps of your threshold progression keep a set target.' : '') : `Week ${week} of 3. ${c.plan.some(d => d.kind === 'hard' && workoutOn(d, c).feel) ? 'A type of workout not ridden yet in these weeks is by feel. After that, targets follow your last workout.' : k.training.steady === 'same' ? 'The workouts stay the same, and the targets follow your last ones.' : 'The shorter intervals stay the same, and the longer ones build up.'}${week === 3 ? ' The next three weeks start on Monday.' : ''}`
}
