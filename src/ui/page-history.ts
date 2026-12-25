import { intervalRide } from '../calc/interval-tags.ts'
import { mondayOf } from '../calc/answer.ts'
import { HARD_SECS } from '../calc/facts.ts'
import { dayOf, isoOf, type PlanDay } from '../calc/plan.ts'
import { FOCUS } from '../calc/training.ts'
import { workoutId, workoutPower } from '../calc/workouts.ts'
import { day } from '../words.ts'
import { h, unseen } from './dom.ts'
import { recordedChart } from './history-chart.ts'
import { planTime, workoutShape } from './draw-plan.ts'
import { bpm, watts } from './format.ts'
import { compareWorkout, followUp, morningFitness, recordedDay, replayMorning, replayWeek, type Archive, type Morning, type RecordedDay, type ReplayGoal } from './history.ts'
import { clearest, headline } from './now-summary.ts'
import { dowName, goalText } from './plan-words.ts'
import { go, hero, note, plural, type Page } from './shared.ts'
import { state, type Source, withRaces } from './state.ts'
import './css/history.css'

const goals: ReplayGoal[] = ['usual', 'aerobic', 'sustain', 'surge', 'distance']
const preferences = new WeakMap<Source, { focus: ReplayGoal; show: boolean }>()
const metric = (key: string, value: string) => h('div', {}, h('span', {}, key), h('b', {}, value))
const label = (s: string) => h('div', { class: 'hr-label' }, s)
const command = (name: string, click: () => void, disabled = false) => h('button', { type: 'button', click, disabled }, name)

function planCard(m: Morning | null, width: number) {
  const panel = h('div', { class: 'hr-card hr-plan' }, label('Morning plan'))
  if (!m) {
    panel.append(h('h3', {}, 'Waiting for a baseline'), note('Develo needs an earlier ride with an FTP estimate to build this plan.'))
    return panel
  }
  const w = m.workout
  panel.append(h('h3', {}, w.title.replace(/ by feel$/, '')), h('p', {}, m.reason))
  if (w.steps.length) {
    const target = w.feel ? 'By feel' : Number.isFinite(w.watts) ? watts(w.watts) : 'Conversational pace'
    panel.append(h('div', { class: 'hr-meta' }, planTime(w.hours), ' · ', target),
      workoutShape(w.steps, w.day.kind, m.ftp, width, 0, width < 460 ? 164 : 185))
    if (w.target) panel.append(note(w.feel ? 'Watts on the profile are a guide. The plan called for riding by feel.' : goalText(w.target, m.ftp)))
  }
  if (m.lastHard) panel.append(note(`The last recorded hard day was ${day(m.lastHard, true)}.`))
  return panel
}

function comparison(m: Morning, a: RecordedDay) {
  const match = compareWorkout(m, a)
  if (a.race) return note('The replay had no advance race entry. The race counts as a hard day from the next morning.')
  if (match) {
    const text = match.sameFormat ? match.complete ? 'The format and repeat count matched.' : 'The format matched. The repeat count differed.'
      : 'The recording differs from the morning plan.'
    if (match.target === null || match.difference === null) return note(text)
    const delta = match.difference
    return h('div', { class: 'hr-estimate' }, h('b', {}, match.prescribed ? 'Power against the plan' : 'If you had selected this workout with a fixed target'),
      h('p', {}, `${watts(match.target)} estimated from earlier rides. The efforts averaged ${watts(match.power)}${delta ? `, ${watts(Math.abs(delta))} ${delta > 0 ? 'higher' : 'lower'}` : ', the same to the nearest watt'}.`),
      note(text))
  }
  if (a.intervals.length && !a.intervals.some(r => r.facts?.workout)) {
    return note('You tagged intervals on Intervals.icu. Develo could not verify the repeats for a power comparison. ' +
      (a.day?.hard ? 'Time above your FTP made this a hard day.' : 'The tag alone does not count as a hard day.'))
  }
  if (a.intervals.length) return note('There is no single matching library format to compare against a power target.')
  const above = a.main?.facts?.above
  if (a.day?.hard && a.main && above && above >= HARD_SECS) {
    const duration = `${Math.floor(above / 60)} min` + (above % 60 ? ` ${above % 60} sec` : '')
    return note(`This ride counted as hard. Your 30-second rolling power spent ${duration} above ${watts(a.main.ftp)}. Develo counts a ride once the total reaches ${HARD_SECS / 60} minutes.`)
  }
  if (m.workout.day.kind === 'hard' && a.power) return note('Develo found no matching interval set. A recording alone cannot show why.')
  return null
}

function recordedCard(m: Morning | null, a: RecordedDay, width: number) {
  const main = a.main
  const panel = h('div', { class: 'hr-card hr-recorded' }, label('Recorded later that day'))
  if (!main) panel.append(h('h3', {}, a.missing ? 'Missing ride data' : 'No recording'), note('The archive cannot distinguish a rest day from an unrecorded ride.'))
  else {
    const facts = main.facts, intervals = !main.race && !main.commute && facts?.workout
    panel.append(h('h3', {}, intervals ? intervals.label : a.kind === 'Intervals' && main.intervalTag ? main.intervalTag : a.kind), h('p', {}, h('a', { href: go('ride/' + encodeURIComponent(main.id)) }, main.name)),
      h('div', { class: 'hr-meta' }, planTime(main.minutes / 60), main.indoor ? ' · Indoors' : ' · Outdoors',
        facts && ` · ${watts(facts.watts)} average`, facts && Number.isFinite(facts.hr) && ` · ${bpm(facts.hr)}`))
    if (facts && facts.trace.watts.length > 1) panel.append(recordedChart(facts, width),
      h('a', { class: 'hr-open', href: go('ride/' + encodeURIComponent(main.id)) }, 'Open ride review'))
    if (intervals) panel.append(h('div', { class: 'hr-blocks' }, ...intervals.blocks.map((b, i) =>
      h('span', {}, `${b.reps > 1 ? b.reps + ' reps' : 'Effort ' + (i + 1)}`, h('b', {}, watts(b.w))))),
      note(`${watts(workoutPower(intervals))} across efforts. ${workoutId(intervals) ? 'Develo recognized the format.' : 'The measured repeats do not match a workout in the target library.'}`))
    if (m) {
      const result = comparison(m, a)
      if (result) panel.append(result)
    }
    for (const r of a.rides) if (r !== main) panel.append(h('a', { class: 'hr-extra', href: go('ride/' + encodeURIComponent(r.id)) },
      r.name, ' · ', planTime(r.minutes / 60), r.commute && ' · Commute'))
  }
  if (a.missing) panel.append(note(`${plural(a.missing, 'ride')} without a stream file. Power comparisons are unavailable for this date.`))
  return panel
}

function fitness(archive: Archive, date: string, show: boolean) {
  const r = morningFitness(archive, date)
  const c = r && clearest(r)
  const detail = c && c.answer.verdict !== 'unknown' ? `The ${c.rule.recent} weeks through ${day(isoOf(dayOf(mondayOf(c.answer.now)) + 6), true)} compared with ${c.rule.base} earlier weeks.` : 'The fitness assessment uses only weeks that had already ended.'
  const panel = h('div', { class: 'hr-card hr-fitness' }, label('Steady power that morning'), h('h3', {}, headline(r)),
    note(detail))
  if (!r || !show) return panel
  const result = followUp(archive, date, r.hrRef)
  panel.append(h('h4', {}, `Six weeks before and after · ${bpm(r.hrRef)}`))
  if (result.status === 'meter') panel.append(note('A power meter change falls within these dates.'))
  else if (result.status === 'early') panel.append(note('The following six weeks are incomplete. Choose an earlier morning to see the comparison.'))
  else {
    const values = [result.before, result.after]
    panel.append(h('div', { class: 'hr-values' }, ...values.map(v =>
      metric(`${day(v.first)} to ${day(v.last)}`, `${v.power === null ? 'No reading' : watts(v.power)} · ${plural(v.count, 'day')}`))),
      note('Median daily power on endurance rides within 3 bpm of the original heart rate. Each period needs three riding days. Weather, terrain and the mix of rides can change the result.'))
  }
  return panel
}

export function historyPage(width: number, requested: string): Page {
  const source = state.source
  const archive: Archive = { rides: source.archive ? withRaces(source.id, source.archive.rides) : source.load().rides, today: source.today,
    missingDates: source.archive?.missingDates, meterChanged: source.meterFound }
  const first = Math.min(...archive.rides.map(r => dayOf(r.date))), last = dayOf(archive.today) - 1
  const top = hero('blue', h('a', { class: 'back', href: go('plan') }, 'Plan'), h('h1', {}, 'Training replay'),
    h('p', { class: 'hr-intro' }, 'See what Develo would have suggested each morning using only earlier rides. Your saved plan stays unchanged.'))
  if (!(first <= last)) return { hero: top, body: [note('Replay starts once a completed day is available.')] }
  const pref = preferences.get(source) ?? { focus: 'usual', show: true }
  preferences.set(source, pref)
  let selected = /^\d{4}-\d{2}-\d{2}$/.test(requested) ? dayOf(requested) : last
  if (!(selected >= first && selected <= last) || isoOf(selected) !== requested) selected = last
  const cardWidth = Math.floor(width >= 900 ? width / 2 - 54 : width - 42)
  const picker = h('input', { type: 'date', min: isoOf(first), max: isoOf(last), 'aria-label': 'Replay date',
    change: () => { if (picker.value && picker.validity.valid) select(dayOf(picker.value)); else picker.value = isoOf(selected) } })
  const previous = command('← Day', () => select(selected - 1)), next = command('Day →', () => select(selected + 1))
  previous.setAttribute('aria-label', 'Previous day')
  next.setAttribute('aria-label', 'Next day')
  const back = command('← Week', () => select(selected - 7)), ahead = command('Week →', () => select(selected + 7))
  const focus = h('select', { 'aria-label': 'Replay training goal', change: () => { pref.focus = focus.value as ReplayGoal; draw() } },
    ...goals.map(key => h('option', { value: key, selected: key === pref.focus }, FOCUS[key])))
  const show = h('input', { type: 'checkbox', checked: pref.show, change: () => { pref.show = show.checked; draw() } })
  const jump = h('select', { 'aria-label': 'Jump to recorded intervals', change: () => {
    if (jump.value) select(dayOf(jump.value))
    jump.value = ''
  } }, h('option', { value: '' }, 'Recorded intervals…'))
  const dates = new Set(archive.rides.filter(r => intervalRide(r) && r.date < archive.today).map(r => r.date))
  for (const date of [...dates].sort().reverse()) {
    const ride = recordedDay(archive, date).main
    if (ride && intervalRide(ride)) jump.append(h('option', { value: date }, `${day(date, true)} · ${ride.facts?.workout?.label ?? `${ride.intervalTag} · Tagged`}`))
  }
  const caption = h('p', { class: 'note hr-caption' }), changes = h('div', { class: 'hr-changes' })
  const title = h('h2', { 'aria-live': 'polite' }), strip = h('div', { class: 'hr-week', role: 'group', 'aria-label': 'Daily replay' })
  const panels = h('div', { class: 'hr-panels' })
  const cache = new Map<string, Morning | null>()
  function morning(date: string) {
    const key = date + pref.focus
    if (!cache.has(key)) {
      if (cache.size >= 35) cache.delete(cache.keys().next().value!)
      cache.set(key, replayMorning(archive, date, pref.focus))
    }
    return cache.get(key)!
  }
  function select(d: number) {
    selected = Math.max(first, Math.min(last, d))
    history.replaceState(history.state, '', go('replay/' + isoOf(selected)))
    draw()
  }
  function draw() {
    const date = isoOf(selected)
    picker.value = date
    previous.disabled = back.disabled = selected === first
    next.disabled = ahead.disabled = selected === last
    jump.hidden = !pref.show || jump.options.length <= 1
    title.textContent = `${dowName(selected)}, ${day(date, true)}`
    const { days, counts, through } = replayWeek(archive, selected, pref.show, morning)
    caption.textContent = 'Monday’s plan uses rides through Sunday. Each morning includes the rides since then.' +
      (through < days[6]!.date ? ` Daily results through ${day(isoOf(through))}.` : '')
    const count = (name: string, value: number | null) => h('span', {}, name, h('strong', {}, value === null ? unseen('Not known') : String(value)))
    const labels = h('div', { class: 'hr-rows' }, h('b', {}, 'Hard days'), count('Monday’s plan', counts.opening),
      count('Each morning', counts.daily), pref.show && count('Recorded', counts.recorded))
    const name = (kind?: PlanDay['kind']) => kind === 'hard' ? 'Intervals' : kind === 'easy' ? 'Easy ride' : kind === 'rest' ? 'Rest' : kind === 'race' ? 'Race' : ''
    const cell = (kind?: PlanDay['kind']) => h('span', { class: `hr-kind ${kind ?? ''}` }, h('i'), name(kind))
    const buttons = days.map(({ date: d, opening, plan, recorded }) => {
      const current = plan?.workout.day.kind, enabled = d >= first && d <= last
      const done = enabled ? recorded?.kind ?? '' : ''
      return h('button', { type: 'button', disabled: !enabled, 'aria-pressed': String(d === selected),
        'aria-label': `${dowName(d)}, ${day(isoOf(d))}. Monday’s plan ${name(opening) || 'not known'}. Morning plan ${name(current) || 'not known'}.` +
          (pref.show ? ` Recorded ${done || 'nothing yet'}.` : ''),
        click: () => { select(d); strip.querySelector<HTMLButtonElement>('[aria-pressed=true]')?.focus({ preventScroll: true }) } },
        h('b', {}, dowName(d).slice(0, 3), ' ', String(Number(isoOf(d).slice(-2)))),
        cell(opening), cell(current),
        pref.show && h('small', { class: recorded?.day?.hard ? 'hard' : '' }, recorded?.day?.hard && h('i'), done))
    })
    strip.replaceChildren(labels, ...buttons)
    changes.replaceChildren(...days.flatMap(({ date: d, opening, plan }) => {
      if (opening !== 'hard' || !plan || plan.workout.day.kind === 'hard') return []
      const link = command(dowName(d), () => { select(d); strip.querySelector<HTMLButtonElement>('[aria-pressed=true]')?.focus({ preventScroll: true }) })
      return [h('p', {}, link, plan.workout.day.kind === 'rest' ? ' changed to rest. ' : ' changed to an easy ride. ', plan.reason)]
    }))
    requestAnimationFrame(() => {
      const current = strip.querySelector<HTMLElement>('[aria-pressed=true]')
      if (current && strip.scrollWidth > strip.clientWidth) {
        const left = current.getBoundingClientRect().left - strip.getBoundingClientRect().left
        strip.scrollLeft += left - (strip.clientWidth + labels.offsetWidth - current.clientWidth) / 2
      }
    })
    const m = morning(date)
    const context = h('div', { class: 'hr-card hr-context' }, label('What the planner knew'),
      h('h3', {}, `Through ${day(isoOf(selected - 1), true)}`))
    if (m) context.append(h('div', { class: 'hr-values' },
      metric('Time in the past 7 days', planTime(m.hours)), metric('Hard days in the past 7 days', String(m.hard)),
      metric('FTP', watts(m.ftp)), metric('Hard day limit, Monday to Sunday', String(m.allowance))),
      ...(m.rollingLimit !== m.allowance ? [note(`A separate limit of ${m.rollingLimit} hard days applies to any seven consecutive days.`)] : []),
      note(`${plural(m.rideCount, 'earlier ride')}. FTP from ${day(m.ftpDate!, true)}. The schedule uses ${plural(m.weeks, 'week')} with riding in the previous eight complete weeks.`),
      ...(m.missing ? [note(`${plural(m.missing, 'missing stream file')} in the previous 56 days.`)] : []))
    else context.append(note('No earlier FTP estimate is available.'))
    panels.replaceChildren(planCard(m, cardWidth), pref.show ? recordedCard(m, recordedDay(archive, date), cardWidth) : context,
      ...(pref.show ? [context] : []), fitness(archive, date, pref.show))
  }
  draw()
  return { hero: top, body: [h('div', { class: 'hr-page' },
    h('div', { class: 'hr-controls' }, h('div', { class: 'hr-picker' }, previous, picker, next),
      h('label', {}, 'Goal', focus), h('label', {}, show, 'Show recordings'), jump),
    h('div', { class: 'hr-heading' }, title, back, ahead),
    caption, strip, changes, panels,
    h('details', { class: 'hr-method' }, h('summary', {}, 'How replay works'),
      h('p', {}, 'The current planner starts each day from the rides available through the previous night. It uses the latest FTP from before that day and a schedule inferred from your rides. It assumes regular interval experience and leaves sprint sessions out.'),
      h('p', {}, `The counts show hard days. A race, an interval workout detected from power or a ride with at least ${HARD_SECS / 60} minutes of 30-second rolling power above your FTP counts once per day. Several rides can share a day. Each morning uses the rides you recorded, even when they differed from the plan.`),
      h('p', {}, 'The goal here applies only to replay. Saved targets, feedback, calendar edits, upcoming races and the FTP you entered in Settings stay out. Commutes appear in recordings but do not count toward the training week.'),
      h('p', {}, 'Workout history also includes rides you tagged as intervals on Intervals.icu. A tag alone does not count as a hard day. Missing files and interrupted recordings can hide a workout. A different ride does not mean a recommendation failed. Later results describe what happened under the training you actually did.')))] }
}
