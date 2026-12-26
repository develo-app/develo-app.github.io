// The same preview is used for a drop, a keyboard move, an edit to a day's workout and an event.
import { calendarFile } from '../calc/calendar-file.ts'
import { PRIORITIES, TAPER, taper, type Priority } from '../calc/adapt.ts'
import { RACES } from './race-words.ts'
import { dayOf, isInterval, isoOf, titleOf, type Interval, type PlanDay } from '../calc/plan.ts'
import { LIBRARY, minSeconds } from '../calc/library.ts'
import { day } from '../words.ts'
import { h } from './dom.ts'
import { clock, distance, height, watts } from './format.ts'
import { planTime } from './draw-plan.ts'
import { comingWeek, workoutOn, type Coming, type Kept } from './plan-choices.ts'
import { dowName } from './plan-words.ts'
import { fastest, loaded } from './state.ts'
import { climbLink, resolveRoad } from './climb-links.ts'
import { eventAhead } from './event-ahead.ts'
import { racesToAdd, skipRace } from './calendar-sync.ts'
import { capacity, changeEvent, moveRide, resetMoves, type CalendarChange } from './calendar-actions.ts'

const dateLabel = (d: number) => `${dowName(d)}, ${day(isoOf(d))}`
const more = (id: string, label: string, click: () => void) => h('button', { id, type: 'button', class: 'more', click }, label)
const field = (label: string, input: HTMLElement) => h('label', { class: 'calendar-field' }, label, input)
const describe = (c: Coming, d: PlanDay) => {
  const w = workoutOn(d, c)
  return [w.title, w.hours && planTime(w.hours), Number.isFinite(w.watts) && watts(w.watts)].filter(Boolean).join(' · ')
}

function changes(before: Coming, after: Coming) {
  const rows = after.plan.flatMap((d, i) => {
    const was = describe(before, before.plan[i]!), now = describe(after, d)
    return was === now ? [] : [h('div', { class: `calendar-change ${d.kind}` }, h('b', {}, dowName(d.date)),
      h('div', {}, h('span', {}, h('span', { class: 'hide' }, 'Before '), was), h('strong', {}, h('span', { class: 'hide' }, 'After '), now)))]
  })
  return rows.length ? h('div', {}, h('h3', {}, 'Changes in the next seven days'), ...rows)
    : h('p', { class: 'note' }, 'The next seven days stay the same.')
}

type Commit = (next: Kept, date?: number) => void

export function calendar(host: HTMLElement, k: Kept, current: Coming, commit: Commit, refresh: () => void, width = 700) {
  const { start, plan } = current
  const dates = Object.keys(k.marks).filter(d => k.marks[d]!.what === 'race' && dayOf(d) >= start).sort()
  function panel(title: string, action: string, onCancel?: () => void) {
    let next: Kept | undefined, date: number | undefined, accepted = false
    const fields = h('div', { class: 'calendar-fields' }), summary = h('div', { class: 'calendar-preview', 'aria-live': 'polite' })
    const save = h('button', { id: 'calendar-apply', class: 'button', type: 'button', disabled: true, click: () => {
      if (!next) return
      accepted = true; modal.close(); commit(next, date)
    } }, action)
    const actions = h('div', { class: 'plan-row' }, save, more('calendar-cancel', 'Cancel', () => modal.close()))
    const modal = h('dialog', { class: 'calendar-dialog', 'aria-labelledby': 'calendar-heading', close: () => {
      modal.remove(); if (!accepted) onCancel?.()
    } }, h('h2', { id: 'calendar-heading' }, title), fields, summary, actions)
    host.append(modal)
    const update = (change: CalendarChange, focus?: number, note = '') => {
      next = change.ok ? change.kept : undefined; date = focus; save.disabled = !change.ok
      summary.replaceChildren(...(change.ok
        ? [...(note ? [h('p', {}, note)] : []), changes(current, change.after)]
        : [h('p', { class: 'calendar-warning' }, change.reason)]))
    }
    return { fields, update, actions, save, open: () => modal.showModal() }
  }

  function review(draft: Kept, date: number) {
    const p = panel('Review this day', 'Apply changes', refresh)
    p.update({ ok: true, kept: draft, after: comingWeek(draft) }, date)
    p.open()
  }

  const rides = plan.filter(d => d.kind === 'hard' || d.kind === 'easy')
  function move(from: number, to?: number) {
    const p = panel('Move a ride', 'Apply move')
    const source = h('select', { id: 'calendar-from' }, ...rides.map(d => h('option', { value: d.date, selected: d.date === from },
      `${dowName(d.date)} · ${workoutOn(d, current).title}`)))
    const target = h('select', { id: 'calendar-to' })
    const minutes = h('input', { type: 'number', id: 'calendar-minutes', min: 25, step: 1, inputmode: 'numeric' })
    const options = h('select', { id: 'calendar-format' }), formats = field('Workout and minimum time', options)
    let session: Interval | undefined
    const update = () => {
      const a = Number(source.value), b = Number(target.value)
      const proposal = moveRide(k, current, a, b, { minutes: minutes.value || minutes.validity.badInput ? minutes.valueAsNumber : undefined, session })
      const day = proposal.ok ? proposal.after.plan[b - start] : null
      const choices = proposal.ok ? proposal.after.options[b]?.options : undefined
      formats.hidden = day?.kind !== 'hard' || !choices?.length
      options.replaceChildren(...(choices ?? []).map(id => h('option', { value: id, selected: day?.session === id },
        `${titleOf(id, day?.blocks ?? undefined)} · ${planTime(minSeconds(id, day?.blocks ?? undefined) / 3600)}`)))
      const replaced = day?.kind === 'hard' && !session && day.session !== current.plan[a - start]!.session
      p.update(proposal, b, replaced ? 'The workout changes to fit this day.' : '')
    }
    const destination = () => {
      const b = Number(target.value), cap = capacity(current, b)
      session = undefined; minutes.value = ''; minutes.max = String(cap); minutes.disabled = cap < 25
      minutes.placeholder = String(Math.min(k.minutes[isoOf(b)] ?? cap, cap, Math.round(current.plan[Number(source.value) - start]!.usualHours * 60)))
      update()
    }
    const origins = () => {
      const a = Number(source.value), rest = plan.filter(d => d.date !== a)
      target.replaceChildren(...rest.map(d => h('option', { value: d.date }, `${dateLabel(d.date)} · ${workoutOn(d, current).title}`)))
      const first = to ?? rest.find(d => d.kind === 'easy' && moveRide(k, current, a, d.date).ok)?.date
      if (first !== undefined) target.value = String(first)
      to = undefined; destination()
    }
    source.addEventListener('change', origins); target.addEventListener('change', destination)
    minutes.addEventListener('input', () => { session = undefined; update() })
    options.addEventListener('change', () => { if (isInterval(options.value)) session = options.value; update() })
    p.fields.append(field('Ride to move', source), field('Move to', target), field('Minutes on the new day', minutes), formats,
      h('p', { class: 'note' }, 'The two days trade rides. Your usual week stays the same. Other workouts may move to leave room for recovery.'))
    origins(); p.open()
  }

  function event(previous?: string, climb?: string, date?: string) {
    const old = previous ? k.marks[previous] : undefined, { roads } = loaded()
    const p = panel(old ? 'Edit event' : 'Plan an event', old ? 'Save event' : 'Add event')
    const input = h('input', { id: 'plan-race-date', type: 'date', min: isoOf(start), max: isoOf(start + 365), value: previous ?? date ?? '' })
    const name = h('input', { type: 'text', id: 'calendar-name', maxlength: 100, placeholder: 'Race or event name', value: old?.name ?? '' })
    const minutes = h('input', { id: 'calendar-event-minutes', type: 'number', min: 15, max: 1440, step: 1, placeholder: 'Optional', value: old?.hours ? Math.round(old.hours * 60) : '' })
    const road = resolveRoad(roads, climb ?? old?.climb ?? '')
    const select = h('select', { id: 'calendar-climb' }, h('option', { value: '' }, 'No target climb'),
      ...roads.map(r => h('option', { value: r.id, selected: r === road }, r.name)))
    const first: Priority = old?.priority ?? (climb ? 'A' : 'C'), kinds = PRIORITIES.map(p => ({ p, input: h('input', { type: 'radio', name: 'calendar-priority', id: `calendar-priority-${p}`, value: p, checked: p === first }) })), priority = () => kinds.find(v => v.input.checked)!.p
    const focus = h('select', { id: 'calendar-focus' }, h('option', { value: '' }, 'Keep my training preferences'),
      h('option', { value: 'sustain' }, 'Sustained climbs'), h('option', { value: 'aerobic' }, 'Aerobic power (VO₂max)'))
    const route = h('div', { class: 'calendar-route' }), training = field('Training goal', focus)
    const update = () => {
      const chosen = roads.find(r => r.id === select.value)
      name.placeholder = chosen?.name ?? 'Race or event name'
      training.hidden = !chosen; route.hidden = !chosen
      if (chosen) route.replaceChildren(h('b', {}, chosen.name),
        ` · ${distance(chosen.climb.meters)} · ${height(chosen.climb.gain)} of climbing · Best ${clock(fastest(chosen).climb.secs)}`,
        ...(focus.value ? [h('p', { class: 'note' }, 'This updates your training goal and clears your preferred workout until you change them under Plan settings.')] : []))
      if (!input.value) return p.update({ ok: false, reason: 'Choose an event date to preview your week.' })
      const when = dayOf(input.value)
      const choice = changeEvent(k, current, { date: input.value, name: name.value.trim() || chosen?.name,
        hours: minutes.value || minutes.validity.badInput ? minutes.valueAsNumber / 60 : null,
        priority: priority(), climb: chosen?.id, focus: chosen && (focus.value === 'sustain' || focus.value === 'aerobic') ? focus.value : undefined }, previous)
      const kind = priority(); let note = 'It counts as a hard day, with no interval workout the day before or after.'
      if (choice.ok && kind !== 'C') {
        const of = (p: Priority) => Object.keys(choice.kept.marks).filter(d => choice.kept.marks[d]!.priority === p)
        const taperDays = taper(of('A'), isoOf(Math.max(start, when - TAPER.days)), TAPER.days + 1, of('B'))
        const begins = taperDays.days.find(d => d.race === when)
        if (begins) note += ` Shorter rides start on ${day(isoOf(begins.date))}.`
        if (taperDays.many) note += ' Several A races can leave little time for full training weeks.'
      }
      p.update(choice, when, note)
    }
    p.fields.append(field('Date', input), field('Event name', name), field('Length in minutes', minutes), field('Target climb', select), route, training,
      h('fieldset', { class: 'calendar-kinds' }, h('legend', {}, 'How important is this race to you?'),
        ...kinds.map(({ p, input }) => h('label', {}, input, h('b', {}, `${p}: ${RACES[p].what.toLowerCase()}`), h('span', {}, RACES[p].plan)))))
    p.fields.addEventListener('input', update)
    if (old && previous) p.actions.append(more('calendar-remove', 'Remove event', () => {
      p.fields.replaceChildren(h('p', {}, `Remove ${old.name || 'the race'} on ${dateLabel(dayOf(previous))}?`))
      p.save.textContent = 'Confirm removal'
      p.actions.lastElementChild!.remove()
      p.update(changeEvent(k, current, null, previous), dayOf(previous))
    }))
    update(); p.open()
  }
  let dragging: number | null = null
  function bind(el: HTMLButtonElement, d: PlanDay) {
    if (d.kind === 'easy' || d.kind === 'hard') {
      el.draggable = true
      el.setAttribute('aria-keyshortcuts', 'm')
      el.addEventListener('keydown', e => {
        if (e.key.toLowerCase() === 'm' && !e.ctrlKey && !e.altKey && !e.metaKey) { e.preventDefault(); move(d.date) }
      })
      el.addEventListener('dragstart', e => {
        dragging = d.date
        if (e.dataTransfer) { e.dataTransfer.effectAllowed = 'move'; e.dataTransfer.setData('text/plain', isoOf(d.date)) }
        el.classList.add('calendar-drag')
      })
      el.addEventListener('dragend', () => {
        dragging = null
        host.querySelectorAll('.calendar-drag, .calendar-over').forEach(v => v.classList.remove('calendar-drag', 'calendar-over'))
      })
    }
    el.addEventListener('dragover', e => {
      if (dragging === null || dragging === d.date) return
      e.preventDefault(); el.classList.add('calendar-over')
      if (e.dataTransfer) e.dataTransfer.dropEffect = 'move'
    })
    el.addEventListener('dragleave', e => { if (!el.contains(e.relatedTarget as Node | null)) el.classList.remove('calendar-over') })
    el.addEventListener('drop', e => {
      if (dragging === null || dragging === d.date) return
      e.preventDefault(); move(dragging, d.date)
    })
    return el
  }

  function download() {
    const week = plan.filter(d => d.kind === 'hard' || d.kind === 'easy').map(d => ({
      date: isoOf(d.date), title: describe(current, d),
      description: isInterval(d.session) ? LIBRARY[d.session].description : 'Ride at a conversational pace.',
    }))
    const races = dates.map(date => {
      const e = k.marks[date]!, target = e.climb && resolveRoad(loaded().roads, e.climb)
      return { date, title: e.name ?? 'Race', description: [RACES[e.priority ?? 'C'].name, e.hours && planTime(e.hours), target && target.name].filter(Boolean).join(' · ') }
    })
    const file = calendarFile([...week, ...races].sort((a, b) => a.date.localeCompare(b.date)))
    const url = URL.createObjectURL(new Blob([file], { type: 'text/calendar;charset=utf-8' }))
    h('a', { href: url, download: `develo-${isoOf(start)}.ics` }).click()
    setTimeout(() => URL.revokeObjectURL(url), 1000)
  }
  const actions = h('div', { class: 'plan-row calendar-bar' }, rides.length > 0 && more('calendar-move', 'Move a ride', () => move((rides.find(d => d.kind === 'hard') ?? rides[0]!).date)),
      current.moved.length > 0 && more('calendar-reset', 'Clear moves', () => {
        const p = panel('Return to the suggested dates?', 'Clear moves')
        p.update(resetMoves(k)); p.open()
      }), more('calendar-add', 'Add event', () => event()),
      (rides.length > 0 || dates.length > 0) && more('calendar-download', 'Download calendar', download))
  /** Shows what the long rides would change before anything is kept. Only one event leads them at a time. */
  function build(date: string, on: boolean) {
    const draft = structuredClone(k); for (const m of Object.values(draft.marks)) delete m.build
    if (on) draft.marks[date]!.build = true
    const p = panel(on ? `Long rides toward ${k.marks[date]!.name || 'your race'}` : 'Take the long rides out', on ? 'Put them in my plan' : 'Take them out')
    p.update({ ok: true, kept: draft, after: comingWeek(draft) }, dayOf(date), on ? 'The longest ride of each week follows these steps until the easier days before the event.' : 'Your usual week comes back.'); p.open()
  }
  const found = racesToAdd(k, start).map(r => h('div', { class: 'calendar-event calendar-found' }, h('div', {}, h('b', {}, day(r.date, true)), h('span', {}, 'On your Intervals.icu calendar')), h('div', {}, h('b', {}, r.name || 'Race'), h('span', {}, [RACES[r.priority].name, r.hours && planTime(r.hours)].filter(Boolean).join(' · '))),
    h('div', { class: 'plan-row' }, h('button', { type: 'button', class: 'button small', id: `calendar-found-${r.date}`, click: () => { const change = changeEvent(k, current, { date: r.date, name: r.name, hours: r.hours, priority: r.priority }); if (change.ok) commit(change.kept, dayOf(r.date)) } }, 'Add to plan'), more(`calendar-skip-${r.date}`, 'Not this one', () => { skipRace(r); refresh() }))))
  const near = dates.find(d => dayOf(d) - current.today >= 14 && k.marks[d]!.hours && k.marks[d]!.priority !== 'C')
  const events = dates.length || found.length ? h('section', { class: 'calendar-events' }, h('h2', {}, 'Upcoming events'), ...found, ...dates.flatMap(date => {
    const m = k.marks[date]!, d = dayOf(date), left = d - current.today
    const road = m.climb && resolveRoad(loaded().roads, m.climb)
    const label = m.name || 'Race', ahead = eventAhead(date, k, current, width, on => build(date, on))
    return [h('div', { class: 'calendar-event' }, h('div', {}, h('b', {}, day(date, true)), h('span', {}, left === 0 ? 'Today' : left === 1 ? 'Tomorrow' : left < 21 ? `In ${left} days` : `In ${Math.floor(left / 7)} weeks`)),
      h('div', {}, h('b', {}, label), h('span', {}, [RACES[m.priority ?? 'C'].name, m.hours && planTime(m.hours)].filter(Boolean).join(' · ')),
        road && h('a', { href: climbLink(road) }, `${road.name} · Best ${clock(fastest(road).climb.secs)}`)),
      more(`calendar-edit-${date}`, 'Edit', () => event(date))),
      ...(ahead ? [h('details', { class: 'event-weeks', open: date === near || !!m.build }, h('summary', {}, 'The weeks before it'), ahead)] : [])]
  })) : null
  return { actions, events, event, move, bind, review }
}
