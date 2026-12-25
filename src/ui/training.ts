// Rider preferences are separate from one-day changes. Previewing a workout does not schedule it.
import { GOAL } from '../calc/adapt.ts'
import { buildSteps, isDecreasing, isSweetSpot, LIBRARY, minSeconds, powerBasis, type Physiology } from '../calc/library.ts'
import { dayOf, dowOf, INTERVALS, isInterval, isoOf, titleOf, type Interval, type PlanDay } from '../calc/plan.ts'
import { allowed, FOCUS, FORMATS, RECORD_WEEKS, stepOn, type Focus, type Training } from '../calc/training.ts'
import { CLIMB, isSteady, STEADY, type Steady } from '../calc/progression.ts'
import { taperBlocks } from '../calc/adapt.ts'
import { progressText, stepsPicture } from './progression.ts'
import { daysSinceHard, responseText } from '../calc/response.ts'
import { day } from '../words.ts'
import { list } from './plan-words.ts'
import { go } from './shared.ts'
import { h } from './dom.ts'
import { planTime, workoutShape } from './draw-plan.ts'
import { watts } from './format.ts'
import type { Coming, Kept } from './plan-choices.ts'
import { state } from './state.ts'

const duration = (seconds: number) => seconds < 60 ? `${seconds} s` : seconds % 60 ? `${Math.floor(seconds / 60)} min ${seconds % 60} s` : planTime(seconds / 3600)
const label = (id: Interval) => `${LIBRARY[id].title} · ${duration(minSeconds(id))}`
const focuses = Object.keys(FOCUS) as Focus[]
const comparisons: [Interval, Interval, string][] = [
  ['fast', 'even', 'The average power and recovery are the same. A hard start moves more of the work into the first minute.'],
  ['vary', 'fixed', 'Both workouts include 30 minutes of work. The version with surges has three 30-second bursts in each interval.'],
  ['ten', 'thirty', 'Both have 4 minutes between sprints. The longer sprints bring the total sprint time from 40 seconds to 2 minutes.'],
  ['ten', 'dense', 'Both include 40 seconds of sprinting. Shortening each recovery from 4 minutes to 2 saves 6 minutes.'],
  ['sprint', 'twenty', 'The seated sprints give you 12 chances to accelerate. The 20-second sprints give you three longer efforts.'],
  ['down', 'down2', 'One set takes everything you have, and most riders may not finish it. Two sets use less power, so you spend more time at a hard effort.'],
  ['sweet60', '3 x 15', 'The sweet spot workout has an hour of work just below your FTP. The threshold workout has 45 minutes at a slightly higher power.'],
  ['down', '30/15', 'The decreasing intervals start at 3 minutes and finish at 30 seconds. Each effort in the 30/15s lasts 30 seconds.'],
  ['thirty', 'embedded', 'The 90-minute ride includes nine 30-second sprints in three sets. The shorter ride has four sprints.']
]

function select<T extends string>(id: string, name: string | HTMLElement, current: T, values: readonly T[], text: (v: T) => string, choose: (v: T) => void) {
  const input = h('select', { id, change: () => choose(input.value as T) },
    ...values.map(v => h('option', { value: v, selected: v === current }, text(v))))
  return h('label', { class: 'training-field' }, name, input)
}
const practice = {
  regular: 'I do intervals regularly', new: 'I’m new to intervals', racer: 'I have racing experience'
}
const settings = { both: 'All rides', in: 'Indoors only', out: 'Outdoors only' }
export function powerText(type: Interval, p: Physiology) {
  const basis = powerBasis(type, p)
  if (basis === 'sprint') return 'Sprint by feel. Where available, the chart shows your best power for that sprint length in the past year. Zwift leaves the sprint power up to you.'
  if (basis === 'cp') return `These steps use your critical power of ${watts(p.cp!)} and the ${p.reserve} kJ of work you can do above it.`
  if (basis === 'map') return `These steps use your maximal aerobic power of ${watts(p.map!)}.`
  if (isSweetSpot(type)) return `The target is ${Math.round(100 * LIBRARY[type].start)}% of your FTP of ${watts(state.source.ftp)}. It changes when your FTP does.`
  if (!LIBRARY[type].increment) return `These steps use an estimate based on your FTP of ${watts(state.source.ftp)}. You can enter test results under Training preferences.`
  return ''
}
export function study(id: Interval) {
  const r = LIBRARY[id]
  return h('details', { class: 'training-study' }, h('summary', {}, 'Study details'),
    h('p', {}, r.study, ' ', h('a', { href: r.source, target: '_blank', rel: 'noopener noreferrer' }, 'Read the study')),
    h('p', { class: 'note' }, 'Develo chooses the workout and estimates your targets. The study did not test those choices.'))
}

/** Use the same rides for the explanation, the workout library and the choice. */
export function recentWorkouts(id: Interval, c: Coming) {
  const { attempts } = c.records[id]
  if (!attempts.length) return null
  const summary = responseText(id, c)
  const sets = id === '30/15' || id === 'sprint' || id === 'embedded' || isDecreasing(id) && id !== 'down'
  const unit = sets ? 'sets' : LIBRARY[id].sprint ? 'sprints' : 'intervals'
  const compareEnds = id !== 'down' && !LIBRARY[id].sprint
  const rows = attempts.map(s => {
    // Matched rides have unique dates. Use only that pool when linking back to a recording.
    const ride = c.matched.find(r => r.date === s.date)!
    const power = id === 'down' ? '' : watts(s.watts)
    const target = LIBRARY[id].increment && s.target ? 'Target ' + watts(s.target) : ''
    const drop = Math.round(Math.abs(s.fade))
    const difference = drop ? drop + '% ' + (s.fade > 0 ? 'lower' : 'higher') + ' than' : 'within 1% of'
    const pace = compareEnds && s.done === s.planned && Number.isFinite(drop)
      ? `Last ${sets ? 'set' : 'interval'} ${difference} the first` : ''
    const effort = s.why === 'tooHard' ? 'Stopped early · too hard' : s.effort === undefined ? '' : `Effort ${s.effort}/10`
    const gap = daysSinceHard(c.done, dayOf(s.date))
    const spacing = gap <= 7 ? `${gap} ${gap === 1 ? 'day' : 'days'} after a hard ride` : ''
    const info = [ride.indoor ? 'Indoors' : 'Outdoors', target, pace, effort, spacing].filter(Boolean)
    return h('a', { class: 'training-attempt', href: go('ride/' + encodeURIComponent(ride.id)) },
      h('b', {}, day(s.date, s.date.slice(0, 4) !== state.source.today.slice(0, 4))), h('span', {}, `${s.done}/${s.planned} ${unit}`),
      h('strong', {}, power), h('span', {}, info.join(' · ')))
  })
  return h('details', { class: 'training-study training-record' },
    h('summary', {}, `Recent attempts (${attempts.length})`),
    summary && h('p', { class: 'training-evidence' }, summary),
    h('div', { class: 'training-attempts' }, ...rows.slice(0, 3)),
    rows.length > 3 && h('details', {}, h('summary', {}, `Earlier attempts (${rows.length - 3})`),
      h('div', { class: 'training-attempts' }, ...rows.slice(3))),
    h('p', { class: 'note' }, `The past ${RECORD_WEEKS} weeks. `,
      id !== 'down' && 'Watts show your average power during the efforts. ', 'Develo leaves out shortened plans and rides you marked as interrupted.'))
}


function restrictions(t: Training, c: Coming) {
  if (t.focus === 'distance') return 'You chose longer easy rides. The plan uses the riding time you set and keeps your races.'
  if (c.askFirst) return 'Your rides stay easy until you say whether you already do interval workouts.'
  if (t.experience === 'new') return 'Your rides stay easy while you get started. Change your experience when you are ready for intervals.'
  if (t.noSprints && (t.focus === 'sprint' || t.focus === 'sit')) return 'You turned off sprinting. Choose another goal or allow sprints in Training preferences.'
  const ids = allowed(t, c.history)
  if (!ids.length) return 'No workouts match your preferences. Check the workouts you left out or choose another goal.'
  if (!c.plan.some(d => d.kind === 'hard')) {
    if (c.sickFrom !== null || c.ready.state === 'easy') return ''
    if (!c.used.hours.some(v => Math.min(v, c.used.longest) >= c.used.minimumHard!))
      return `The shortest workout for this goal needs ${duration(Math.round(c.used.minimumHard! * 3600))}. Check the time you set for each day.`
    return 'No hard workout fits the next seven days with your current rides, rest days and races.'
  }
  return ''
}

/** The parts of the training settings, each for a row of its own on the page. Their contents reflect each change to the calendar. */
export function trainingPanel(k: Kept, current: () => Coming, use: () => void, width: number) {
  const t = k.training
  const goals = h('div', { class: 'training-choices' }), favorite = h('div', { class: 'training-choices' })
  const steady = h('div', { class: 'training' }), names = { goal: h('span', {}), favorite: h('span', {}), steady: h('span', {}) }, status = h('p', { class: 'training-status', role: 'status' })
  const choices = h('div', { class: 'training-choices' },
    select('plan-experience', 'Experience', t.experience, Object.keys(practice) as Training['experience'][], v => practice[v], v => { t.experience = v; use() }),
    select('plan-setting', 'Rides for workouts and targets', t.where, Object.keys(settings) as Training['where'][], v => settings[v], v => { t.where = v; use() }))
  const useHistory = h('input', { type: 'checkbox', id: 'plan-use-history', checked: t.useHistory, change: () => { t.useHistory = useHistory.checked; use() } })
  const evidence = h('div', { class: 'training-patterns' })
  const patterns = h('details', { class: 'training-explain' }, h('summary', {}, 'How your recent workouts compare'), evidence,
    h('p', { class: 'note' }, `Develo looks back ${RECORD_WEEKS} weeks. Power and spacing comparisons use the same workout and keep indoor and outdoor rides separate. Targets can vary.`),
    h('p', { class: 'note' }, 'When the same workout has repeatedly gone better with more time between hard days, Develo can suggest less hard riding two days after a hard ride. A shorter gap alone cannot explain a tough workout.'))
  const personal = h('div', { class: 'training-personal' },
    h('label', { class: 'training-check' }, useHistory, 'Use my recent workouts to choose intervals'),
    h('p', { class: 'note' }, 'Develo favors workouts you finish consistently. Your preferred workout comes first. Recovery checks and power targets still use your rides when this is off.'), patterns)
  const canSprint = h('input', { type: 'checkbox', id: 'plan-no-sprint', checked: t.noSprints, change: () => { t.noSprints = canSprint.checked; use() } })
  const avoid = h('div', { class: 'training-skip' })
  const inputs = h('div', { class: 'training-power' })
  const measures = [['cp', 'Critical power (W)', 50, 600], ['reserve', 'Work above critical power (kJ)', 1, 60], ['map', 'Maximal aerobic power (W)', 50, 1000]] as const
  for (const [key, name, min, max] of measures) {
    const input = h('input', { id: 'plan-' + key, type: 'number', min, max, value: t.power[key] ?? '', step: 'any', placeholder: 'Optional', change: () => {
      if (!input.reportValidity()) return
      if (input.value === '') delete t.power[key]
      else t.power[key] = input.valueAsNumber
      use()
    } })
    inputs.append(h('label', { class: 'training-field' }, name, input))
  }
  const sets = h('div', { class: 'training-choices' })
  const drawSets = () => sets.replaceChildren(select('plan-sets', 'Sets of decreasing intervals', String(t.sets ?? 'auto') as 'auto' | '1' | '2' | '3', ['auto', '1', '2', '3'] as const, v => v === 'auto' ? 'Let Develo choose' : v === '1' ? '1 set, as in the study' : `${v} sets at a lower power`, v => { t.sets = v === 'auto' ? null : Number(v) as 1 | 2 | 3; use() }))
  const setsNote = h('p', { class: 'note' }, 'One set goes to exhaustion, and most riders may not finish it. If Develo chooses, two sets come after you finish all of the first, and three after you hold both. Riders with racing experience start with two.')
  const prefs = h('div', { class: 'training' }, choices, personal,
    h('label', { class: 'training-check' }, canSprint, 'Leave out sprint workouts'), sets, setsNote, avoid,
    h('h3', {}, 'Power tests'), h('p', { class: 'note' }, 'Use results from your own tests. The 3-minute and decreasing intervals use critical power and work above it. Both 6 × 5-minute workouts use maximal aerobic power. Without those results the plan uses your FTP.'), inputs)
  const preview = h('div', { class: 'hard training-preview' })
  let sample: Interval = FORMATS[t.focus][0] ?? '4 x 8', other: Interval | '' = ''
  const compare = h('div', { class: 'training-choices' })
  function drawPreview() {
    const c = current(), focused = compare.contains(document.activeElement) ? document.activeElement?.id : null
    const pairs = comparisons.filter(([a, b]) => a === sample || b === sample)
    const related = pairs.map(([a, b]) => a === sample ? b : a)
    compare.replaceChildren(
      select('plan-preview', 'Preview a workout', sample, INTERVALS, label, id => { sample = id; other = ''; drawPreview() }),
      select('plan-compare', 'Compare with', other, ['', ...related, ...INTERVALS.filter(id => id !== sample && !related.includes(id))] as const,
        id => id ? label(id) : 'Show one workout', id => { other = id; drawPreview() }))
    const ids: Interval[] = other ? [sample, other] : [sample]
    const profiles = ids.map(id => buildSteps(id, c.goals[id].watts, minSeconds(id) / 3600, state.source.ftp, { power: c.power }))
    const peak = Math.max(state.source.ftp, ...profiles.flat().filter(s => s.reference !== false).map(s => s.watts))
    const context = other && pairs.find(pair => pair[0] === other || pair[1] === other)?.[2]
    preview.replaceChildren(h('p', { class: 'note' }, 'Each preview shows the shortest ride that fits the workout. Extra time in the plan is easy riding.'))
    if (context) preview.append(h('p', {}, context))
    const pair = other && width >= 900
    const charts = h('div', { class: pair ? 'training-pair' : 'training-single' })
    preview.append(charts)
    ids.forEach((id, i) => {
      const v = LIBRARY[id], steps = profiles[i]!
      const goals = focuses.filter(f => f !== 'usual' && FORMATS[f].includes(id)).map(f => FOCUS[f])
      const work = steps.filter(s => s.hard).reduce((n, s) => n + s.secs, 0)
      const restricted = id === 'embedded' ? 'The plan offers this workout to experienced racers who have already completed it.'
        : id === 'long' ? 'The plan offers four intervals after you have completed a workout of this length.' : ''
      charts.append(h('section', { 'aria-label': v.title }, h('div', {}, h('h3', {}, v.title),
        h('p', {}, h('strong', {}, duration(v.minimum) + ' total'), ' · ', duration(work), v.sprint ? ' sprinting' : ' at hard effort', ' · ', goals.join(' · ')),
        h('p', {}, v.description, ' ', powerText(id, c.power)),
        restricted && !allowed(t, c.history).includes(id) && h('p', { class: 'note' }, restricted)),
        workoutShape(steps, 'hard', state.source.ftp, pair ? Math.floor(width / 2 - 44) : width, peak), h('div', {}, recentWorkouts(id, c), study(id))))
    })
    if (focused) document.getElementById(focused)?.focus({ preventScroll: true })
  }
  const library = h('div', { class: 'training' }, compare, preview)
  let browsing = false
  /** The choice of a progression, with every step in view. */
  function drawSteady(c: Coming) {
    const applies = t.focus === 'usual' || t.focus === 'sustain', kinds = Object.keys(STEADY) as Steady[], held = steady.contains(document.activeElement) ? document.activeElement?.id : null
    const about: Record<Steady, string> = {
      same: t.focus === 'sustain' ? 'Develo picks among the steady workouts that fit the day.' : '3 x 15 min each time, or a shorter workout when the day is short.',
      threshold: 'The time near your FTP grows from 20 to 48 minutes. The power stays the same until the last step.',
      sweet: 'The time just below your FTP grows from 30 to 60 minutes. The power is 90% of your FTP on every step.'
    }
    const p = t.steady === 'same' ? null : stepOn(t.steady, t, c.history, c.start)
    steady.replaceChildren(h('fieldset', { class: 'calendar-kinds' }, h('legend', { class: 'hide' }, 'Longer intervals'), ...kinds.map(v => h('label', {},
      h('input', { type: 'radio', name: 'plan-steady', id: `plan-steady-${v}`, value: v, checked: v === t.steady, change: () => { t.steady = v; if (v !== 'same' && isSteady(t.favorite)) t.favorite = null; use() } }), h('b', {}, STEADY[v]), h('span', {}, about[v])))))
    if (p) steady.append(stepsPicture(p.steps, p.at), h('p', {}, progressText(p)), h('p', { class: 'note' }, `You go up one step after a workout you finish with even power and an effort of ${GOAL.effort} out of 10 or less, at most once every ${CLIMB.days} days. A workout that was too hard or cut short goes back one step. You can pick any step yourself on the day.`),
      h('p', { class: 'note' }, 'Adding work little by little as you adapt is called progressive overload, and it is a basic principle of endurance training. The size and order of these steps come from coaching practice. No trial has compared them with other steps.'))
    else if (t.steady !== 'same') steady.append(h('p', { class: 'note' }, 'You left out every step of this progression under Training preferences.'))
    if (!applies) steady.append(h('p', { class: 'note' }, `This applies to the usual rotation and to sustained climbs. Your goal, ${FOCUS[t.focus]}, has no longer intervals.`))
    else if (t.steady !== 'same' && t.favorite) steady.append(h('p', { class: 'note' }, `Your preferred workout, ${LIBRARY[t.favorite].title}, comes first. Set it to "Let Develo choose" to use the steps.`))
    names.steady.textContent = !applies ? 'Not used with your training goal' : t.steady === 'same' ? STEADY.same : p ? `${STEADY[t.steady]}, step ${p.at + 1} of ${p.steps.length}` : STEADY[t.steady]
    if (held) document.getElementById(held)?.focus({ preventScroll: true })
  }
  function draw() {
    const ids = FORMATS[t.focus]
    const goal = select('plan-focus', h('span', { class: 'hide' }, 'Training goal'), t.focus, focuses, v => FOCUS[v], v => {
      t.focus = v
      if (t.favorite && !FORMATS[v].includes(t.favorite)) t.favorite = null
      for (const [date, id] of Object.entries(k.picks)) if (!FORMATS[v].includes(id)) delete k.picks[date]
      use()
    })
    const c = current(), usable = allowed(t, c.history)
    evidence.replaceChildren(...usable.flatMap(id => {
      const text = responseText(id, c)
      return text ? [h('div', {}, h('b', {}, LIBRARY[id].title), h('p', {}, text))] : []
    }))
    patterns.hidden = !t.useHistory || !evidence.childElementCount
    personal.hidden = t.focus === 'usual' || !usable.length
    goals.replaceChildren(goal)
    names.goal.textContent = FOCUS[t.focus]
    const liked = t.favorite && usable.includes(t.favorite) ? t.favorite : null
    names.favorite.textContent = liked ? LIBRARY[liked].title : usable.length ? 'Let Develo choose' : 'No workout fits this goal'
    favorite.replaceChildren(usable.length ? select('plan-favorite', h('span', { class: 'hide' }, 'Preferred workout'), liked ?? '', ['', ...usable] as const, v => v ? label(v) : 'Let Develo choose', v => {
      t.favorite = v || null
      use()
    }) : h('p', { class: 'note' }, 'Choose another goal, or check the workouts left out under Training preferences.'))
    status.textContent = restrictions(t, current())
    drawSteady(c); drawSets()
    avoid.replaceChildren()
    if (ids.length) {
      avoid.append(h('h3', {}, 'Workouts to leave out'))
      for (const id of ids) {
        const input = h('input', { id: 'plan-avoid-' + INTERVALS.indexOf(id), type: 'checkbox', checked: t.avoid.includes(id), change: () => {
          t.avoid = input.checked ? [...t.avoid, id] : t.avoid.filter(v => v !== id)
          if (t.favorite === id) t.favorite = null
          for (const [date, picked] of Object.entries(k.picks)) if (picked === id) delete k.picks[date]
          use()
        } })
        avoid.append(h('label', { class: 'training-check' }, input, LIBRARY[id].title))
      }
    }
    if (browsing) drawPreview()
  }
  /** Drawn only while it is open, since each preview takes a while. */
  const browse = (open: boolean) => { browsing = open; if (open) drawPreview() }
  return { goals, favorite, steady, names, status, prefs, library, browse, draw }
}

export function selectionText(id: Interval, d: PlanDay, c: Coming) {
  const r = c.options[d.date]
  if (r?.advice) return r.advice
  if (r?.progress) return (r.reason === 'moved' ? 'You moved this workout from an earlier day. ' : '') + progressText(r.progress)
  switch (r?.reason) {
    case 'chosen': return 'You chose this workout for this day.'
    case 'favorite': return 'Your preferred workout fits the time you have.'
    case 'consistent':
    case 'familiar': {
      const { rides, consecutive } = c.records[id]
      const dates = list(rides.slice(0, consecutive).reverse().map(s => day(s.date)))
      const completed = `You finished this workout on ${dates}.`
      if (LIBRARY[id].sprint) return completed
      const effort = rides[0]!.effort
      if (effort !== undefined) return completed + ` You rated ${consecutive > 1 ? 'the latest one' : 'it'} ${effort}/10.`
      if (id === 'down') return completed
      const unit = id === '30/15' ? 'sets' : 'intervals'
      return completed + ` Power in your first and last ${unit} differed by at most ${GOAL.fell}%${consecutive > 1 ? ' each time' : ''}.`
    }
    case 'lighter': return 'The last workout was difficult or incomplete. This one has less time at hard effort.'
    case 'longer': return 'You held 3 × 12 min to the end twice in a row, so this adds a fourth interval.'
    case 'different': return 'This second workout has less time at hard effort than the first.'
    case 'moved': return 'You moved this workout from an earlier day.'
    case 'taper': {
      const planned = c.plan.find(v => v.date === d.date), n = planned?.blocks, race = planned?.before ?? 'A', sets = id === '30/15' || id === 'sprint'
      return n ? `Before your ${race} race this workout has ${n} ${sets ? 'sets' : 'efforts'} instead of ${LIBRARY[id].blocks}. The power stays the same.` : `This short workout stays whole before your ${race} race.`
    }
    case 'time': return `This workout fits in ${duration(minSeconds(id))} with the warm-up, recoveries and cool-down.`
    case 'usual': return 'This is the next workout in your usual rotation.'
    default: return `The intervals and recoveries fit in ${duration(minSeconds(id))} including a 15-minute warm-up and 5 minutes to cool down.`
  }
}

export function timeAvailable(d: PlanDay, c: Coming, k: Kept, use: () => void, live = false) {
  const date = isoOf(d.date), max = Math.floor(60 * Math.min(c.week.hours[dowOf(d.date)]!, c.week.longest))
  if (max < 25 || !d.hours && !k.minutes[date] || d.kind === 'race') return null
  const time = h('input', { id: 'plan-available', type: 'number', inputmode: 'numeric', min: 25, max, placeholder: String(max), step: 1, value: k.minutes[date] ?? '' })
  time.addEventListener(live ? 'input' : 'change', () => {
    if (!(live ? time.validity.valid : time.reportValidity())) return
    if (time.value === '' || time.valueAsNumber === max) delete k.minutes[date]
    else k.minutes[date] = time.valueAsNumber
    use()
  })
  return h('label', { class: 'training-field' }, `Minutes available (up to ${max})`, time)
}

export function dailyChoices(d: PlanDay, c: Coming, k: Kept, use: (action?: 'reset') => void, withTime = true) {
  if (d.kind === 'race') return null
  const date = isoOf(d.date)
  const controls = h('div', { class: 'training-day' }, withTime && timeAvailable(d, c, k, use))
  const opts = c.options[d.date]?.options
  if (d.kind === 'hard' && opts?.length && isInterval(d.session)) {
    const race = c.plan.find(x => x.date === d.date)?.before, n = (id: Interval) => race ? taperBlocks(id, race) : undefined
    controls.append(select('plan-swap', 'Workout and minimum time', d.session, opts, id => `${titleOf(id, n(id))} · ${duration(minSeconds(id, n(id)))}`, id => {
      k.picks[date] = id
      k.set = k.set.filter(v => v !== date)
      use()
    }))
  }
  if (k.picks[date] || k.minutes[date] || k.set.includes(date)) controls.append(h('button', { id: 'plan-original', class: 'more', type: 'button', click: () => {
    delete k.picks[date]; delete k.minutes[date]; k.set = k.set.filter(v => v !== date); use('reset')
  } }, 'Reset this day'))
  return controls.childElementCount ? controls : null
}
