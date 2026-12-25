import { defaultSetting, fitnessProfile, WORK_STEP, type FitnessProfile, type ProfilePeriod } from '../calc/fitness-profile.ts'
import { powerEstimates } from '../calc/power-estimates.ts'
import { powerHistory, reportedFtp } from '../calc/power-history.ts'
import { powerHistoryPanel } from './power-history.ts'
import { periods } from '../calc/progress.ts'
import { FOCUS, type Focus } from '../calc/training.ts'
import { day } from '../words.ts'
import { h } from './dom.ts'
import { durationName, powerByDuration, rideUrl } from './fitness-curve.ts'
import { bpm, hours, span, watts } from './format.ts'
import { estimatePanel } from './power-estimates.ts'
import { readKept } from './plan-choices.ts'
import { lateWork, setLateWork, workMeaning } from './late-work.ts'
import { meterOf, meterScopeOf } from './settings.ts'
import { riderWeight } from './weight.ts'
import { go, hero, note, plural, type Page } from './shared.ts'
import { loaded, state, type Loaded } from './state.ts'
import './css/fitness-profile.css'

interface Choice { period: ProfilePeriod; indoor: boolean; seconds: number; work?: number }
const preferences = new WeakMap<Loaded, Choice>()
const goalDuration: Record<Focus, number> = { usual: 300, aerobic: 300, sustain: 1200, surge: 60, sprint: 5, sit: 15, distance: 3600 }
const kj = (work: number) => `${work.toLocaleString('en-US')} kJ`

function highlights(data: FitnessProfile, select: (seconds: number) => void) {
  const { strength, gap, curve } = data
  const one = (title: string, text: string, seconds: number) => h('button', { type: 'button', click: () => select(seconds) },
    h('b', {}, title), h('span', {}, text), h('span', { 'aria-hidden': 'true' }, '↘'))
  const most = curve.filter(p => p.recent.length).sort((a, b) => b.near - a.near || b.seconds - a.seconds)[0]
  const once = curve.find(p => p.established && p.near === 1)
  return h('div', { class: 'fp-highlights' },
    strength ? one('Repeated strength', `Your best ${durationName(strength.seconds)} effort was ${watts(strength.best!.watts)}. You came within 5% on ${strength.near} days.`, strength.seconds) :
    most && one('Building your profile', `Your best recent effort over ${span(most.seconds)} was ${watts(most.recent[0]!.watts)}. More days will show how often you can repeat it.`, most.seconds),
    gap ? one('Less certain', `You last came within 5% of your ${durationName(gap.seconds)} best on ${day(gap.lastNear!.ride.date, true)}. Recent rides may have offered fewer chances to go hard.`, gap.seconds) :
    once ? one('One strong day', `You came within 5% of your best over ${span(once.seconds)} once. Another effort would show how repeatable it is.`, once.seconds) : null)
}

function endurance(data: FitnessProfile) {
  const { hr, endurance: e, previous, indoor } = data
  const change = e.power !== null && previous.power !== null ? Math.round(e.power) - Math.round(previous.power) : null
  const comparison = change === null ? '' : change === 0 ? 'Level with the preceding period' :
    `${watts(Math.abs(change))} ${change > 0 ? 'higher' : 'lower'} than the preceding period`
  const rows = e.efficiency.slice().sort((a, b) => b.ride.date.localeCompare(a.ride.date))
  const list = h('details', { class: 'fp-sources' }, h('summary', {}, `See ${plural(rows.length, 'steady ride')}`))
  list.addEventListener('toggle', () => {
    if (list.open && list.childElementCount === 1) list.append(...rows.map(({ ride, value }) =>
      h('a', { href: rideUrl(ride.id) }, h('span', {}, day(ride.date)), h('span', {}, ride.name), h('b', {}, watts(value)))))
  })
  const where = indoor ? 'indoor' : 'outdoor'
  return h('article', {}, h('h3', {}, 'Endurance efficiency'),
    Number.isFinite(hr) && e.power !== null ? h('div', { class: 'fp-value' }, h('b', {}, watts(e.power)), h('span', {}, `at ${bpm(hr)}`)) : null,
    !Number.isFinite(hr) ? note('Develo needs steady riding with both heart rate and power to choose a reference heart rate.') :
      e.power === null ? note(`You have ${plural(e.days, 'day')} near ${bpm(hr)}. This comparison needs at least three days in each period.`) :
      h('p', {}, comparison ? h('b', {}, comparison + '. ') : '', comparison
        ? `The previous median was ${watts(previous.power!)}.`
        : `Based on ${plural(e.days, 'day')}. The preceding period has ${previous.days} comparable ${where} ${previous.days === 1 ? 'day' : 'days'}. You need three to compare.`),
    e.power !== null && note('Higher power at the same heart rate can suggest better efficiency.'),
    e.seconds !== null && h('div', { class: 'fp-endurance-time' },
      h('div', {}, h('b', {}, hours(e.seconds / 60)), 'In endurance range'),
      e.longest && e.longest.value > 0 && h('div', {}, h('a', { href: rideUrl(e.longest.ride.id) }, hours(e.longest.value / 60)), 'Longest stretch in range')),
    rows.length > 0 && list)
}

function durability(data: FitnessProfile, choice: Choice) {
  const { suggested, levels } = data.durability
  const card = h('article', {}, h('h3', {}, 'Durability'))
  if (!suggested) {
    card.append(note('This view needs five full minutes of recorded power after at least 250 kJ of work. Longer rides will fill it in.'))
    return card
  }
  const initial = levels.find(l => l.kj === (choice.work ?? lateWork())) ?? suggested
  const output = h('div', { 'aria-live': 'polite', 'aria-atomic': 'true' })
  const slider = h('input', { type: 'range', min: WORK_STEP, max: levels.at(-1)!.kj, step: WORK_STEP, value: initial.kj,
    'aria-label': 'Work before the five-minute effort', input: () => show(slider.valueAsNumber), change: () => { setLateWork(slider.valueAsNumber) } })
  const reset = h('button', { type: 'button', click: () => show(suggested.kj) }, `Suggested · ${kj(suggested.kj)}`)
  const chosen = h('b')
  function show(work: number) {
    const level = levels.find(v => v.kj === work)!
    choice.work = work
    const { best, days } = level
    slider.value = String(work)
    slider.setAttribute('aria-valuetext', kj(work))
    chosen.textContent = 'Work before effort'
    reset.disabled = work === suggested!.kj
    const share = Math.round(100 * best.watts / best.full)
    const bar = (label: string, value: number, css: string) => h('div', { class: 'fp-bar' }, h('span', {}, label),
      h('div', {}, h('i', { class: css, style: `width:${100 * value / best.full}%` })), h('b', {}, watts(value)))
    output.replaceChildren(h('div', { class: 'fp-value' }, h('b', {}, watts(best.watts)), h('span', {}, `best 5 minutes after ${kj(work)}`)),
      h('p', {}, 'On ', h('a', { href: rideUrl(best.ride.id, `work-${work}`) }, day(best.ride.date)), ` you held ${share}% of that ride’s best five-minute power.`),
      bar('Ride best', best.full, 'fp-base'), bar('After work', best.watts, 'fp-after'),
      note(`${workMeaning(work)} The amount you choose here is what counts as late on every page.`), h('p', {}, h('a', { href: go('better/late') }, 'See 1, 5, and 20 minutes after each amount of work')),
      h('details', { class: 'fp-sources' }, h('summary', {}, `${plural(level.efforts.length, 'ride')} on ${plural(days, 'day')} with enough work`),
        ...level.efforts.map(e => h('a', { href: rideUrl(e.ride.id, `work-${work}`) },
          h('span', {}, day(e.ride.date)), h('span', {}, e.ride.name), h('b', {}, watts(e.watts))))))
  }
  show(initial.kj)
  card.append(h('div', { class: 'fp-work' }, chosen, levels.length > 1 && reset), ...(levels.length > 1 ? [slider] : []), output)
  return card
}

export function profilePage(width: number): Page {
  const data = loaded(), { rides, result } = data
  const { id, today, meterFound, archive, ftp } = state.source
  const meter = { date: meterOf(id, meterFound), scope: meterScopeOf(id, meterFound, archive?.meterScope) }
  const goal = readKept().training.focus
  const choice: Choice = preferences.get(data) ?? {
    period: 'six', indoor: defaultSetting(rides, today, 'six', meter), seconds: goalDuration[goal]
  }
  preferences.set(data, choice)
  const period = h('select', { 'aria-label': 'Profile period', change: () => {
    choice.period = period.value as ProfilePeriod; choice.work = undefined; draw()
  } }, h('option', { value: 'six', selected: choice.period === 'six' }, 'Last 6 weeks'),
  h('option', { value: 'twelve', selected: choice.period === 'twelve' }, 'Last 12 weeks'))
  const where = h('select', { 'aria-label': 'Profile ride setting', change: () => {
    choice.indoor = where.value === 'in'; choice.work = undefined; draw()
  } }, h('option', { value: 'in', selected: choice.indoor }, 'Indoor rides'), h('option', { value: 'out', selected: !choice.indoor }, 'Outdoor rides'))
  const summary = h('div'), body = h('div', { class: 'fp' })
  function draw() {
    const profile = fitnessProfile(rides, today, choice.period, choice.indoor, meter, result?.hrRef ?? NaN, ftp, lateWork())
    const { count, reset, start } = profile
    const from = reset && reset > start ? reset : start
    const dates = `${day(from, true)} to ${day(today, true)} · ${plural(count, 'ride')} with power`
    const scope = h('div', { class: 'fp-scope' }, h('span', {}, dates),
      reset && h('span', {}, `History starts with your power meter change on ${day(reset, true)}.`))
    const chartWidth = width >= 900 ? width - Math.round(width * .31) - 36 : width
    const power = powerByDuration(profile, chartWidth, choice.seconds, seconds => { choice.seconds = seconds })
    const other = !count && defaultSetting(rides, today, choice.period, meter) !== choice.indoor
    const empty = h('div', { class: 'fp-empty' }, h('h2', {}, 'No recent power readings'),
      note('Try a longer period or switch between indoor and outdoor rides.'),
      other && h('button', { type: 'button', class: 'button', click: () => {
        choice.indoor = !choice.indoor; where.value = choice.indoor ? 'in' : 'out'; choice.work = undefined; draw()
      } }, choice.indoor ? 'Show outdoor rides' : 'Show indoor rides'))
    summary.replaceChildren(scope, highlights(profile, power.select))
    const earlier = periods(today, choice.period)[1]
    const goalInfo = goal === 'usual' ? null : h('div', { class: 'fp-goal' }, h('a', { href: go('plan') }, FOCUS[goal]),
      ' is your training goal. ', h('button', { type: 'button', click: () => power.select(goalDuration[goal]) }, `Show ${durationName(goalDuration[goal])} power`))
    // The power estimates have their own six-week clock. Widening the history
    // chart cannot turn an old test into a current estimate.
    const now = new Date()
    const localDay = new Date(now.getTime() - now.getTimezoneOffset() * 60000).toISOString().slice(0, 10)
    const asOf = state.source.own ? localDay : today
    const estimates = powerEstimates(rides, asOf, choice.indoor, meter, archive?.rollingFtp)
    body.replaceChildren(...(count || estimates.rolling ? [estimatePanel(estimates, ftp, draw)] : []), ...(!count ? [empty] : [
      h('section', {}, h('div', { class: 'fp-heading' }, h('h2', {}, 'Power by duration'), goalInfo), power.element),
      h('section', { class: 'fp-long' }, h('h2', {}, 'On longer rides'), h('div', {}, endurance(profile), durability(profile, choice)))
    ]), powerHistoryPanel(powerHistory(rides, asOf, choice.indoor, meter, riderWeight()), choice.indoor, width, reportedFtp(rides, asOf)), h('details', { class: 'fp-method' }, h('summary', {}, 'How Develo builds your profile'),
      h('p', {}, 'Each point is your highest recorded average for that duration. Your history includes the recent period and goes back up to 365 days. A power meter change starts a new history for affected rides. Indoor and outdoor rides stay separate. Commutes are excluded.'),
      h('p', {}, 'A repeated strength requires two recent days within 5% of your best. Develo highlights the duration with the most such days, favoring the longer duration in a tie. It also shows where your recent best is furthest below your best by percentage if the gap exceeds 5%. Both require at least three days of data, including an earlier day. These are descriptive rules. A quiet period can reflect what you chose to ride.'),
      h('p', {}, `Steady power uses the median across rides, with one reading per ride from steady three-minute stretches within 3 bpm of the reference. The preceding period is ${day(earlier.from, true)} to ${day(earlier.to, true)}. Endurance time uses 55% to under 75% of your FTP at the time of each ride, with at least 90% power coverage. Both exclude races and interval workouts.`),
      h('p', {}, 'For durability, Develo compares five-minute efforts on the same ride using complete five-second readings, including zeros. The suggested workload is close to the amount you chose, or to 4 kJ per watt of your FTP, favoring levels reached on at least three days. Changing the workload can change which ride comes out on top.'),
      h('p', {}, 'These comparisons leave your plan and power targets unchanged.')))
  }
  draw()
  return { hero: hero('ink fp-hero', h('a', { class: 'back', href: go('better') }, 'Fitness progress'),
    h('div', { class: 'fp-heading' }, h('h1', {}, 'Fitness profile'), h('div', { class: 'fp-controls' }, period, where)), summary), body: [body] }
}
