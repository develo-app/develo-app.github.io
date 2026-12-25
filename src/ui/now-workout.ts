// An editable preview for one day. Only saving, exporting, or rating a ride writes to the rider's plan.
import type { RideSummary } from '../calc/evaluate.ts'
import { LIBRARY } from '../calc/library.ts'
import { dayOf, isoOf, titleOf, isInterval } from '../calc/plan.ts'
import { FOCUS } from '../calc/training.ts'
import { day } from '../words.ts'
import { h, s } from './dom.ts'
import { thumb } from './draw.ts'
import { dayShape, planTime, workoutShape } from './draw-plan.ts'
import { exportPanel } from './export-workout.ts'
import { bpm, rode, watts } from './format.ts'
import { recorded, scheduled, upcoming, type Next } from './next-workout.ts'
import { askAfter, askDid, averagePower, comingWeek, noteAsked, noteVisit, pressTired, readKept, saveKept, undoTired, type Coming, type Kept } from './plan-choices.ts'
import { keepCalendar } from './calendar-sync.ts'
import { didCard, driftCard, introCard, returnCard, type Decide } from './plan-notices.ts'
import { dowName, goalText, swapLine } from './plan-words.ts'
import { rideFact } from './ride-fact.ts'
import { rateRide } from './ride-feedback.ts'
import { go, hero, plural, type Kid } from './shared.ts'
import { state } from './state.ts'
import { dailyChoices, powerText, recentWorkouts, selectionText, study, timeAvailable } from './training.ts'

type Recorded = NonNullable<ReturnType<typeof recorded>>
const action = (id: string, name: string, click: () => void, style = 'button') => h('button', { id, type: 'button', class: style, click }, name)
const link = (label: string, path: string, style = 'today-text') => h('a', { href: go(path), class: style }, label)
const title = (w: Next) => w.day.kind === 'rest' ? 'Rest day' : w.title.replace(' by feel', '').replace('Threshold, ', '').replace(/(\d) x (\d)/, '$1 × $2')
const stamp = (n: number) => `${dowName(n)}, ${day(isoOf(n))}`
const time = (seconds: number) => seconds < 60 ? `${seconds} s` : seconds % 60 ? `${Math.floor(seconds / 60)} min ${seconds % 60} s` : planTime(seconds / 3600)
const stats = (...items: (string | false)[]) => h('div', { class: 'today-stats' }, ...items.map(v => v && h('span', {}, v)))
const rideLink = (r: RideSummary) => 'ride/' + r.id

function summary(w: Next) {
  const effort = w.steps.reduce((n, step) => n + (step.hard ? step.secs : 0), 0)
  const power = w.feel ? 'By feel' : Number.isFinite(w.watts) ? watts(w.watts) + (averagePower(w.steps) ? ' avg' : '') : ''
  return stats(w.hours > 0 && planTime(w.hours), effort > 0 && time(effort) + (w.target && LIBRARY[w.target.type].sprint ? ' sprinting' : ' hard'), power)
}

function changes(a: Coming, b: Coming, skip: number) {
  const rows = b.plan.flatMap((d, i) => {
    const old = a.plan[i]!
    if (d.date === skip || old.session === d.session && old.hours === d.hours && old.blocks === d.blocks) return []
    return [h('li', {}, h('b', {}, dowName(d.date)), ' · ', d.session === 'Rest' ? 'Rest day' : d.session === 'Easy' ? 'Easy ride' : isInterval(d.session) ? titleOf(d.session, d.blocks ?? undefined) : d.session, d.hours ? ' · ' + planTime(d.hours) : '')]
  })
  return rows.length ? h('div', { class: 'today-other' }, h('b', {}, 'Other changes'), h('ul', {}, ...rows)) : null
}

function downloadIcon() {
  return s('svg', { viewBox: '0 0 20 20', width: 18, height: 18, 'aria-hidden': true, fill: 'none', stroke: 'currentColor',
    'stroke-width': 1.9, 'stroke-linecap': 'round', 'stroke-linejoin': 'round' }, s('path', { d: 'M10 2v11m-5-5 5 5 5-5M3 14v3h14v-3' }))
}

function nextRide(week: Next[], after: number, view: (date: number) => void) {
  const later = week.filter(w => w.day.date > after)
  const w = later.find(v => v.day.kind === 'race' || v.day.kind === 'hard') ?? later.find(v => v.hours > 0)
  if (!w) return h('div', { class: 'today-later' }, h('b', {}, 'No later rides in these seven days.'), link('See your calendar', 'plan'))
  return h('button', { type: 'button', class: 'today-later', click: () => view(w.day.date) },
    h('span', {}, `${w.day.kind === 'hard' ? 'Next workout' : w.day.kind === 'race' ? 'Next race' : 'Next ride'} · ${stamp(w.day.date)}`),
    h('b', {}, title(w), ' →'), summary(w), dayShape(w.day, w.steps, w.hours * 3600, w.most))
}

function completed(done: Recorded, rides: RideSummary[]) {
  const { main, rows, minutes } = done, f = main.facts
  const body = h('div', {}, h('h1', {}, rows.length === 1 ? main.name : plural(rows.length, 'ride') + ' recorded'),
    stats(time(Math.round(minutes * 60)), rows.length === 1 && !!f && f.miles > 0.1 && rode(f.miles),
      rows.length === 1 && !!f && Number.isFinite(f.watts) && watts(f.watts) + ' avg'),
    rows.length === 1 && h('p', {}, main.race ? 'Race recorded.' : f?.workout ? `The recording shows ${f.workout.label}.` : main.intervalTag ? 'You tagged this workout on Intervals.icu.' : rideFact(main, rides)),
    link('Open ride', rideLink(main), 'button'))
  const list = h('div', { class: 'today-log' }, ...rows.map(r => h('a', { href: go(rideLink(r)) },
    h('b', {}, r.name), r.facts && r.facts.trace.watts.length > 1 && thumb(r.facts.trace),
    h('span', {}, planTime(r.minutes / 60), r.facts && Number.isFinite(r.facts.hr) ? ' · ' + bpm(r.facts.hr) : ''))))
  return [body, list]
}

export function todayPanel(width: number, rides: RideSummary[]) {
  const source = state.source, k = readKept(), today = dayOf(source.today), done = recorded(rides, source.today)
  // Own imports carry a frozen date. Never describe an old import as today's activity.
  const now = new Date(), snapshot = source.own && source.today !== new Date(now.getTime() - now.getTimezoneOffset() * 60000).toISOString().slice(0, 10)
  const main = h('div', { class: 'today-main' }), weekBar = h('div', { class: 'today-week', role: 'group', 'aria-label': 'Preview a day' })
  const notice = h('div', { class: 'today-status', role: 'status' })
  const dialog = h('dialog', { class: 'today-dialog', 'aria-labelledby': 'now-modal-name' })
  dialog.addEventListener('click', event => {
    if (event.target !== dialog) return
    const { left, right, top, bottom } = dialog.getBoundingClientRect()
    if (event.clientX < left || event.clientX > right || event.clientY < top || event.clientY > bottom) dialog.close()
  })
  const feedback = h('div', { class: 'now-feedback' })
  const top = hero('today-board', snapshot && h('div', { class: 'today-snapshot' },
    `This plan uses an import dated ${day(source.today, true)}. Newer rides may change the plan.`), main, notice, weekBar, dialog)
  let selected = today, c = comingWeek(k), week = upcoming(k, c)
  // What the plan asks for is kept on every visit, so that the ride can be compared with it later.
  if (source.own && !snapshot && noteVisit(k, c)) saveKept(k)
  const previewWidth = width >= 860 ? Math.round((width - (width <= 1120 ? 28 : 46)) * .56) : width
  const save = () => {
    const ok = saveKept(k)
    if (!ok) notice.textContent = 'The browser could not save this change. It applies only while you stay on this page.'
    return ok
  }
  function open(name: string, ...children: Kid[]) {
    dialog.replaceChildren(h('div', { class: 'today-modal-head' }, h('h2', { id: 'now-modal-name' }, name),
      h('button', { type: 'button', 'aria-label': 'Close', click: () => dialog.close() }, '×')), ...children.filter((child): child is string | Node => !!child))
    dialog.showModal()
  }
  function commit(draft: Kept, message: string) {
    dialog.close()
    Object.assign(k, draft)
    c = comingWeek(k)
    noteAsked(k, c)
    if (save()) notice.textContent = message
    renderFeedback()
    week = upcoming(k, c)
    show(selected)
    if (main.getBoundingClientRect().bottom < 0) main.scrollIntoView({ block: 'start' })
    main.querySelector('h1')?.focus({ preventScroll: true })
  }
  function tired(w: Next) {
    const draft = pressTired(k, w.date), after = comingWeek(draft), swap = after.swaps.find(v => v.from === today)
    const replacement = scheduled(after.plan[0]!, draft, after)
    open('Take an easier day', h('p', {}, swap ? swapLine(swap, after.week) : replacement.explanation),
      h('p', {}, h('b', {}, title(replacement)), replacement.hours ? ' · ' + planTime(replacement.hours) : ''),
      changes(c, after, today),
      h('div', { class: 'plan-row' }, action('now-confirm-easy', 'Change today', () => commit(draft, 'Your plan has been updated.')),
        action('now-cancel-easy', 'Keep workout', () => dialog.close(), 'button quiet')))
  }
  function adjust(w: Next) {
    // All edits are on a copy, including mutations by dailyChoices.
    const draft = structuredClone(k), date = w.day.date
    const fields = h('div'), preview = h('div', { class: 'today-preview', role: 'status' })
    const timeField = timeAvailable(w.day, c, draft, update, true), available = timeField?.querySelector('input')
    const apply = action('now-save', 'Save changes', () => {
      if (available && !available.reportValidity()) return
      commit(draft, `Saved changes for ${day(w.date)}.`)
    })
    function update(action?: 'reset') {
      const focus = document.activeElement?.id
      const then = comingWeek(draft), d = then.plan.find(v => v.date === date)!, ride = scheduled(d, draft, then)
      const controls = dailyChoices(d, then, draft, update, false)
      if (available && action === 'reset') available.value = ''
      fields.replaceChildren()
      if (controls) fields.append(controls)
      if (then.feel.includes(date) || draft.set.includes(w.date) && then.set.includes(date)) {
        const input = h('input', { type: 'checkbox', id: 'now-target', checked: draft.set.includes(w.date), change: () => {
          draft.set = draft.set.filter(v => v !== w.date)
          if (input.checked) draft.set.push(w.date)
          update()
        } })
        fields.append(h('label', { class: 'training-check' }, input, 'Use a set power target for this workout'))
      }
      preview.replaceChildren(h('h3', {}, title(ride)), summary(ride), h('p', {}, ride.explanation))
      const more = changes(c, then, date)
      if (more) preview.append(more)
      if (action === 'reset') available?.focus()
      if (focus) fields.querySelector<HTMLElement>('#' + CSS.escape(focus))?.focus({ preventScroll: true })
    }
    open(`Adjust ${date === today && !snapshot ? 'today’s ride' : day(w.date)}`, timeField, fields, preview,
      h('div', { class: 'plan-row' }, apply, action('now-cancel', 'Cancel', () => dialog.close(), 'button quiet')))
    update()
  }
  function planned(w: Next) {
    const { target, explanation, day: d } = w, id = target?.type, tiredToday = k.tired.some(t => t.date === w.date && t.by === 'rider')
    const pacing = id ? LIBRARY[id].description : d.kind === 'easy' ? 'Keep the pace easy enough to talk.' : ''
    const basis = c.noPower && id ? 'Your rides have no power yet, so there are no watts to aim for. Go by effort.' : id && target ? powerText(id, c.power) || (w.feel
      ? 'Use the watts on the chart as a guide. Ride at an effort you can hold through the last interval.' : goalText(target, source.ftp)) : ''
    const details = () => open(title(w), summary(w), h('p', {}, explanation), id && h('p', {}, selectionText(id, d, c)),
      h('p', {}, pacing), basis && h('p', {}, basis), id && recentWorkouts(id, c), id && study(id), link('Open this day in Plan', 'plan/' + w.date, 'button quiet'))
    const download = action('now-zwift', 'Zwift file', () => open('Export to Zwift', h('p', {}, h('b', {}, title(w)), ' · ', planTime(w.hours), ' · ', day(w.date)), exportPanel(k, c, w, save, 'now')))
    download.prepend(downloadIcon())
    const edit = d.kind !== 'race' && (w.steps.length > 0 || k.minutes[w.date])
    const buttons = h('div', { class: 'today-actions' },
      w.steps.length ? download : link('Open in Plan', 'plan/' + w.date, 'button'),
      edit ? action('now-adjust', w.steps.length ? 'Adjust ride' : 'Adjust time', () => adjust(w), 'today-outline') : null,
      d.date === today && d.kind === 'hard' && !snapshot && action('now-easy', 'Too tired today', () => tired(w), 'today-text'),
      tiredToday && action('now-undo', 'Undo change', () => { const draft = structuredClone(k); undoTired(draft, w.date); commit(draft, 'Restored the previous plan.') }, 'today-text'))
    const reason = c.options[d.date]?.reason
    const why = c.options[d.date]?.advice ?? (!c.moved.includes(d.date) && id && reason && !['usual', 'goal', 'moved'].includes(reason) ? selectionText(id, d, c) : explanation)
    const [first, settle] = w.steps.filter(s => s.hard)
    const cue = c.noPower ? ''
      : id === 'fast' && first && settle ? `Start each interval at ${watts(first.watts)} for 1 minute, then settle at ${watts(settle.watts)} for 2 minutes.`
      : id && LIBRARY[id].sprint && first ? `Sprint by feel for ${first.secs} seconds each time.`
      : id && w.feel && w.target?.from ? `You averaged ${watts(w.guide)} on ${day(w.target.from.date, w.target.from.date.slice(0, 4) !== w.date.slice(0, 4))}. Use that as a guide.` : ''

    const left = h('div', { class: 'today-copy' }, h('h1', {}, title(w)), summary(w),
      h('p', { class: 'today-why' }, why, cue && ' ' + cue, w.steps.length > 0 && ' ', w.steps.length > 0 && action('now-details', 'Details', details, 'today-text')),
      buttons)
    return [left, w.steps.length ? workoutShape(w.steps, d.kind, source.ftp, previewWidth, 0, previewWidth < 500 ? 176 : 205, c.noPower) : nextRide(week, d.date, show)]
  }
  function show(date: number) {
    if (selected !== date) {
      notice.textContent = ''
      if (main.getBoundingClientRect().top < 0) main.scrollIntoView({ block: 'start' })
    }
    selected = date
    const w = week.find(v => v.day.date === date), logged = !w && done
    const topic = logged ? 'Recorded' : w?.day.kind === 'hard' ? FOCUS[k.training.focus] : w?.day.kind === 'race' ? 'Race day' : 'Recovery'
    const where = snapshot ? '' : date === today ? 'Today · ' : date === today + 1 ? 'Tomorrow · ' : ''
    const when = h('div', { class: 'today-kicker' }, h('span', {}, where + stamp(date)), h('span', {}, topic))
    const layout = h('div', { class: 'now-next ' + (w?.day.kind ?? 'recorded') }, ...(!w && done ? completed(done, rides) : planned(w!)))
    layout.firstElementChild!.prepend(when)
    const heading = layout.querySelector('h1')!
    heading.tabIndex = -1; heading.setAttribute('aria-live', 'polite')
    main.replaceChildren(layout)
    if (top.isConnected) document.title = heading.textContent + ' | Develo'
    weekBar.replaceChildren()
    const longest = Math.max(1, ...week.map(v => v.hours)) * 3600, peak = Math.max(...week.map(v => v.most))
    for (let n = today; n < today + 7; n++) {
      const ride = week.find(v => v.day.date === n)
      const name = ride ? title(ride) : 'Recorded'
      const short = name.length > 18 && ride?.target ? LIBRARY[ride.target.type].kind : name
      const duration = ride ? ride.hours : done!.minutes / 60
      const selectedDay = n === date, label = n === today && !snapshot ? 'Today' : dowName(n).slice(0, 3)
      const tab = h('button', { type: 'button', id: 'now-day-' + n, class: 'today-tab ' + (ride?.day.kind ?? 'recorded'),
        'aria-label': [stamp(n), name, duration ? planTime(duration) : ''].filter(Boolean).join(', '), 'aria-pressed': String(selectedDay),
        click: () => { show(n); document.getElementById('now-day-' + n)?.focus({ preventScroll: true }) } },
        h('span', {}, h('b', {}, label), label !== 'Today' && h('span', {}, String(+isoOf(n).slice(-2)))),
        ride && ride.day.kind !== 'rest' ? dayShape(ride.day, ride.steps, longest, peak) : h('span', { class: 'today-off' }, ride ? '' : '✓'),
        h('span', { class: 'today-kind' }, short),
        h('span', { class: 'today-minutes' }, duration ? String(Math.round(duration * 60)) + ' min' : 'Rest'))
      weekBar.append(tab)
    }
    weekBar.append(link('Full plan →', 'plan', 'today-all'))
  }
  function renderFeedback() {
    feedback.replaceChildren()
    if (!snapshot) keepCalendar(c, k)
    if (snapshot || c.sickFrom !== null) return
    const decide: Decide = (edit, told) => { const draft = structuredClone(k); edit(draft); commit(draft, told) }
    feedback.append(...[introCard(c, 'now', decide), didCard(c, 'now', decide), driftCard(c, 'now', decide), returnCard(c, 'now', decide, false)].filter(v => v !== null))
    const x = askDid(c) ? null : askAfter(k, c)   // one question at a time
    if (x) feedback.append(rateRide(x, 'now', said => {
      const draft = structuredClone(k)
      draft.said[x.ride.id] = said
      commit(draft, said.skip ? 'Skipped the rating.' : `Saved your rating for ${day(x.ride.date)}.`)
    }))
  }
  renderFeedback()
  show(today)
  return { top, feedback }
}
