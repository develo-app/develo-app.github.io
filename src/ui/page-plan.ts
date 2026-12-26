// The weekly plan: the next seven days, the rider's usual week, and where the target watts come from.
import { EASIER, FEEL, GOAL, HARD, TAPER } from '../calc/adapt.ts'
import { DAYS, dayOf, hardDaysThatFit, isoOf, mondayBefore, planFaults, TITLE, titleOf, usualRaces, type PlanDay, type UsualWeek } from '../calc/plan.ts'
import { LIBRARY } from '../calc/library.ts'
import { CLIMB } from '../calc/progression.ts'
import { RETURN } from '../calc/returning.ts'
import { FORMATS } from '../calc/training.ts'
import { dailyChoices, powerText, recentWorkouts, selectionText, study, trainingPanel } from './training.ts'
import { sum } from '../calc/stats.ts'
import { rateRide, scale } from './ride-feedback.ts'
import { exportPanel } from './export-workout.ts'
import { day } from '../words.ts'
import { h } from './dom.ts'
import { calendar } from './calendar.ts'
import { dayShape, planTime, targetShape, workoutShape } from './draw-plan.ts'
import { watts } from './format.ts'
import { answer, averagePower, askAfter, askDid, askMorning, changeAnswer, comingWeek, extraOffer, LIMITS, noteVisit, pressTired, readKept, rememberWorkout, rideAnyway, saveKept, targetOf, undoTired, workoutOn, type Coming, type Kept, type Marked, type Workout } from './plan-choices.ts'
import { calendarButton, calendarLine, keepCalendar } from './calendar-sync.ts'
import { buildPanel } from './build-panel.ts'
import { didCard, driftCard, introCard, racesCard, returnCard, wellCard, turnLine, weekCard, type Decide } from './plan-notices.ts'
import { stepsPart } from './progression.ts'
import { RACES } from './race-words.ts'
import { dowName, FEEL_HOW, goalText, list, LONG, dayReason, swapLine } from './plan-words.ts'
import { figures, go, headed, hero, pills, plural, type Kid, type Page } from './shared.ts'
import { loaded, state } from './state.ts'

type Choice = Marked | 'usual' | 'tired'
const MARKED: [Choice, string][] = [['usual', 'As planned'], ['race', 'Race'], ['off', 'Unavailable'], ['limited', 'Limited time'], ['tired', 'Too tired'], ['ill', 'Sick or injured']]

// ---- words ----
const fullDate = (d: number) => new Date(d * 864e5).toLocaleDateString('en-US', { weekday: 'long', month: 'long', day: 'numeric', timeZone: 'UTC' })

type Part = 'goal' | 'favorite' | 'steady' | 'build' | 'week' | 'targets' | 'preferences' | 'library' | 'method'
const unfolded = new Set<Part>()   // which of the settings are open
let choosing = false             // whether the number of hard days is being changed
let asking = 0     // the day whose workout may be put off, until the rider confirms
let chosen = 0, rider = ''   // the day whose details are open; none is at first on a phone, so the whole week shows

export function planPage(width: number, render: () => void, requested?: string): Page {
  const { source } = state, { rides } = loaded(), kept = readKept(), wide = width >= 880; let now = comingWeek(kept), stored = true
  const { today, start, suggested, days } = now
  if (rider !== source.id || chosen < start || chosen > start + 6) { if (rider !== source.id) { unfolded.clear(); choosing = false }; rider = source.id; chosen = 0; asking = 0 }
  // A plain link opens the week. An explicit date opens only that day's details.
  if (requested !== undefined) { chosen = 0; asking = 0 }
  if (requested && now.plan.some(d => isoOf(d.date) === requested)) {
    chosen = dayOf(requested); asking = 0
    requestAnimationFrame(() => {
      if (!coming.isConnected) return
      const focus = coming.querySelector<HTMLElement>('.plan-detail')
      focus?.focus({ preventScroll: true }); focus?.scrollIntoView({ block: 'start' })
    })
  }
  if (wide && !chosen) chosen = start
  let editor = requested === 'climb' || requested === 'event' ? requested : ''
  const save = () => { stored = saveKept(kept) }

  // ---- the next seven days ----
  const top = hero('ink', h('h1', {}, 'Plan')), view: Page = { title: 'Plan', hero: top, body: [] }, box = top.firstElementChild!, coming = h('section', {}), say = h('p', { class: 'hide', role: 'status' })
  function refresh() {
    const focus = document.activeElement?.id; now = comingWeek(kept); const { plan: P, sickFrom, used, marks, done, swaps } = now
    if (import.meta.env?.DEV) { const f = planFaults(P, start, used, marks, done); if (f.length) console.error('The plan breaks a rule:', f.join('; ')) }
    if (source.own && noteVisit(kept, now)) save()
    const all = P.map(d => workoutOn(d, now)), longest = 3600 * Math.max(1, ...all.map(v => v.hours)), most = Math.max(source.ftp, ...all.flatMap(v => v.steps.map(s => s.watts)))
    const why = (d: PlanDay) => dayReason(d, now, kept)
    const week = calendar(coming, kept, now, (next, date) => {
      if (date !== undefined && date >= start && date < start + 7) chosen = date
      const after = comingWeek(next)
      for (const d of after.plan) if (next.asked[isoOf(d.date)]) rememberWorkout(next, after, d)
      // The training controls hold on to this object across renders.
      Object.assign(kept.training, next.training)
      delete kept.moves
      Object.assign(kept, next, { training: kept.training })
      asking = 0; save(); refresh()
      const focus = document.getElementById(`calendar-edit-${date === undefined ? '' : isoOf(date)}`) ?? document.getElementById(`plan-day-${chosen || start}`)
      focus?.focus({ preventScroll: true }); focus?.scrollIntoView({ block: 'nearest' })
    }, refresh, width)
    if (editor) {
      const action = editor
      editor = ''
      requestAnimationFrame(() => {
        if (!coming.isConnected) return
        let id: string | undefined = location.hash.split('/')[3]
        if (id) try { id = decodeURIComponent(id) } catch { id = undefined }
        history.replaceState(history.state, '', go('plan'))
        week.event(undefined, action === 'climb' ? id : undefined, action === 'event' ? id : undefined)
      })
    }
    const near = (d: number) => d === today ? 'Today' : d === today + 1 ? 'Tomorrow' : dowName(d), first = all[0]!, does = inWords(first).replace(/^an? /, ''), raced = usualRaces(rides, source.today, start).filter(r => !kept.marks[isoOf(r.date)] && !kept.noRace.includes(isoOf(r.date)))
    const since = days.filter(d => d.date >= mondayBefore(today) && d.date <= today), hardCount = P.filter(d => d.kind === 'hard').length, races = P.filter(d => d.kind === 'race').length, riding = all.filter(v => v.day.hours > 0)
    const commuted = sum(rides.filter(r => r.commute && dayOf(r.date) >= mondayBefore(today) && dayOf(r.date) <= today).map(r => r.minutes)) / 60
    const lead = `${first.day.hours > 0 ? `${planTime(first.hours)}. ` : ''}${why(first.day)}.`
    const cards: HTMLElement[] = all.map(card), open = all.find(v => v.day.date === chosen), [before, after] = notices(sickFrom)
    if (open) cards.splice(wide ? 7 : chosen - start + 1, 0, details(open))
    if (after.length) cards.splice(wide ? 7 : cards.length, 0, h('div', { class: 'plan-asks' }, ...after))
    box.replaceChildren(h('div', { class: 'plan-strip' }, h('div', {}, h('p', { class: 'hero-kicker' }, start - today < 2 ? `${near(start)}, ${fullDate(start)}` : fullDate(start)), h('h1', {}, does.charAt(0).toUpperCase() + does.slice(1)), h('p', { class: 'lead' }, lead), first.steps.length > 0 && h('button', { type: 'button', class: 'more', id: 'plan-show', click: () => {
        chosen = start; asking = 0; refresh()
        const detail = coming.querySelector<HTMLElement>('.plan-detail')
        detail?.focus({ preventScroll: true }); detail?.scrollIntoView({ block: 'start' })
      } }, 'View workout')),
      figures([planTime(sum(riding.map(v => v.hours))), `in ${plural(riding.length, 'ride')} planned`], [String(hardCount), hardCount === 1 ? 'hard workout' : 'hard workouts'], [races ? String(races) : 'None', races === 1 ? 'race' : 'races'], [planTime(sum(since.map(d => d.hours))), `ridden since Monday${commuted ? `, plus ${planTime(commuted)} of commutes` : ''}`])))
    const turn = turnLine(kept, now)
    coming.replaceChildren(headed('Next seven days', { side: (week.actions.append(calendarButton(coming, now, kept)), week.actions), remark: turn.match(/^Week \d of 3/)?.[0], help: [turn && h('p', {}, turn),
      h('p', {}, 'Select a day to see the workout or save it for Zwift.', h('span', { class: 'plan-drag' }, ' Drag a ride to preview a move.')),
      h('p', {}, 'Changes stay in this browser. A calendar download is a copy of the plan at that moment. “Send to Intervals.icu” keeps your calendar there up to date.')] }),
      ...before, h('div', { class: wide ? 'plan-days wide' : 'plan-days' }, ...cards), calendarLine(), extraLine(),
      ...(!stored ? [h('p', { role: 'alert' }, 'This browser could not save your plan. Changes will last only while this page stays open.')] : []),
      ...(week.events ? [week.events] : []))
    if (top.isConnected) document.title = `${view.title} | Develo`
    for (const f of onWeek) f()
    keepCalendar(now, kept)
    if (focus) document.getElementById(focus)?.focus({ preventScroll: true })

    /** Opens the day and shows what would change. Nothing is saved yet. */
    function ask(d: number) { chosen = d; asking = d; refresh(); const yes = document.getElementById('plan-tired'); yes?.focus({ preventScroll: true }); yes?.scrollIntoView({ block: 'nearest' }) }
    function card({ day: d, steps, hours, title, watts: w, feel }: Workout) {
      const on = d.date === chosen, swap = swaps.find(s => s.to !== null && s.to !== s.from && (s.from === d.date && d.kind !== 'hard' || s.to === d.date && d.kind === 'hard'))
      const main = week.bind(h('button', { type: 'button', id: `plan-day-${d.date}`, class: `plan-day ${d.kind}`, 'aria-expanded': String(on), click: () => { chosen = on && !wide ? 0 : d.date; asking = 0; refresh() } },
        h('span', { class: 'plan-when' }, h('b', {}, near(d.date)), ` ${day(isoOf(d.date))}`), steps.length || d.kind === 'race' ? dayShape(d, steps, longest, most) : h('span', { class: 'plan-shape' }), h('span', { class: 'plan-what' }, h('b', {}, feel ? title.replace(' by feel', '') : title), d.hours > 0 && h('span', { class: 'plan-nums' }, planTime(hours)), (d.kind === 'hard' || d.kind === 'easy') && h('span', { class: 'plan-nums' }, feel ? 'by feel' : Number.isFinite(w) ? watts(w) + (averagePower(steps) ? ' avg' : '') : now.noPower ? 'easy pace' : `about ${watts(Math.max(...steps.map(s => s.watts)))}`)), (swap || now.moved.includes(d.date)) && h('span', { class: 'plan-moved' }, 'Moved')), d)
      return h('div', { class: `plan-cell${on ? ' on' : ''}` }, main, ...questions(d))
    }
    /** What is asked about one day, on its own card. */
    function questions(d: PlanDay): Kid[] {
      const iso = isoOf(d.date), small = (id: string, text: string, click: () => void) => h('button', { type: 'button', id, click }, text), race = raced.find(r => r.date === d.date)
      const tell = (text: string) => { decide(`#plan-day-${d.date}`); say.textContent = text }
      return [race && h('div', { class: 'plan-question', role: 'group', 'aria-label': `Race on ${fullDate(d.date)}? You raced on ${race.times} of the last 8 ${dowName(d.date)}s.` }, h('span', {}, 'Race this day?'),
        small(`plan-raced-${d.date}`, 'Yes', () => { kept.marks[iso] = { what: 'race', hours: race.hours, priority: 'C' }; tell(`${dowName(d.date)} is now a race day.`) }), small(`plan-no-race-${d.date}`, 'No', () => { kept.noRace.push(iso); tell(`${dowName(d.date)} stays as planned.`) })),
        d.date === today && d.kind === 'hard' && !asking && h('div', { class: 'plan-question' }, small('plan-easy', 'Too tired?', () => ask(today)))]
    }
    function details(shown: Workout) {
      const { day: d, steps, hours, title, watts: w, target, feel } = shown
      const when = fullDate(d.date), iso = isoOf(d.date), mark = kept.marks[iso], tired = kept.tired.some(t => t.date === iso)
      const draft = structuredClone(kept), usually = raced.find(r => r.date === d.date)
      const change = (what: Choice) => {
        if (what === 'tired') { if (!tired) ask(d.date); return }
        if (what === 'race') { week.event(mark?.what === 'race' ? iso : undefined, undefined, iso); return }
        asking = 0
        if (iso === source.today && draft.tired.some(t => t.date === iso && t.by === 'answer')) changeAnswer(draft)
        else undoTired(draft, iso)
        if (draft.extra?.date === iso) draft.extra = null
        if (what === 'usual') delete draft.marks[iso]
        else draft.marks[iso] = { what, hours: null }
        week.review(draft, d.date)
      }
      const marksOf = pills<Choice>('This day', tired ? 'tired' : mark?.what ?? 'usual', MARKED.filter(([k]) => k !== 'tired' || tired || d.kind === 'hard'), change); marksOf.id = 'plan-marks'
      const reason = `${d.date === start ? '' : `${why(d)}. `}${usually ? `You raced on ${usually.times} of the last 8 ${dowName(d.date)}s. ` : ''}${target ? selectionText(target.type, d, now) : d.kind === 'easy' ? 'You should be able to talk the whole way.' : d.kind === 'race' ? `${RACES[mark?.priority ?? 'C'].name}: ${RACES[mark?.priority ?? 'C'].plan}` : ''}`   // the title strip has the reason for the first day
      return h('section', { class: `plan-detail ${d.kind}`, tabindex: '-1', 'aria-label': when }, h('h3', { class: 'plan-title', 'aria-live': 'polite' }, `${near(d.date)}: ${title}${Number.isFinite(w) ? ` at ${watts(w)}${averagePower(steps) ? ' average' : ''}` : ''}${d.hours > 0 ? `, ${planTime(hours)}` : ''}`),
        reason.trim() && h('p', {}, reason),
        h('div', { class: 'calendar-options' }, dailyChoices(d, now, draft, () => week.review(draft, d.date)),
          (d.kind === 'hard' || d.kind === 'easy') && press('calendar-move-day', 'Move this ride', () => week.move(d.date), true)),
        target && h('p', {}, LIBRARY[target.type].description, ' ', now.noPower ? '' : feel || !LIBRARY[target.type].increment ? powerText(target.type, now.power) : targetLine(d, target)),
        feelPart(shown), steps.length > 0 && workoutShape(steps, d.kind, source.ftp, width, 0, undefined, now.noPower), target && stepsPart(now.options[d.date]?.progress), target && recentWorkouts(target.type, now), target && study(target.type), h('div', { class: 'two' }, h('div', {}, h('h3', {}, 'Changes to this day'), marksOf,
          asking === d.date && d.kind === 'hard' && tiredStep(iso), d.kind === 'race' && h('p', { class: 'note plan-stays' }, 'Too tired? A race stays in the plan until you choose "As planned" or another mark.'),
          mark?.what === 'race' && press('calendar-day-event', 'Edit event', () => week.event(iso), true)), steps.length > 0 && exportPanel(kept, now, shown, save, 'plan')))
    }
  }

  /** A choice that has been shown and is now made. The focus goes to `to`, or to the open day. */
  const decide = (to: string) => { save(); refresh(); ((to && document.querySelector<HTMLElement>(to)) || coming.querySelector<HTMLElement>('.plan-day'))?.focus({ preventScroll: true }) }
  const notice = (name: string, ...kids: Kid[]) => h('div', { class: 'plan-notice', role: 'group', 'aria-label': name }, ...kids), buttons = (...kids: Kid[]) => h('div', { class: 'plan-row' }, ...kids)
  const press = (id: string, text: string, click: () => void, quiet = false) => h('button', { type: 'button', id, class: quiet ? 'more' : 'button', click }, text)
  /** Every day that differs between two plans. Days in `told` are already covered by the text above the list. */
  const differences = (a: Coming, b: Coming, told: number[] = []) => {
    const say = (c: Coming, i: number) => { const w = workoutOn(c.plan[i]!, c); return `${inWords(w)}${w.day.hours ? `, ${planTime(w.hours)}` : ''}` }, x = b.plan.flatMap((d, i) => told.includes(d.date) || say(a, i) === say(b, i) ? [] : [h('li', {}, h('b', {}, fullDate(d.date)), `: ${say(b, i)}, instead of ${say(a, i)}`)])
    return x.length ? h('ul', { class: 'plan-changes' }, ...x) : null
  }

  /** The swap in one line, before it is saved. */
  function tiredStep(iso: string) {
    const then = comingWeek(pressTired(kept, iso)), swap = then.swaps.find(s => s.from === dayOf(iso)), rest = swap ? differences(now, then, [swap.from, swap.to ?? 0]) : null
    return notice('Too tired', h('p', {}, swap ? swapLine(swap, then.week) : ''), rest && h('p', {}, 'Other changes:'), rest, buttons(press('plan-tired', 'Make this change', () => { Object.assign(kept, pressTired(kept, iso)); asking = 0; decide('#plan-marks [aria-pressed=true]') }), press('plan-tired-no', 'Keep the workout', () => { asking = 0; refresh(); document.querySelector<HTMLElement>('#plan-marks [aria-pressed=true]')?.focus({ preventScroll: true }) }, true)))
  }

  // ---- workouts by feel ----
  function targetLine(d: PlanDay, t: ReturnType<typeof targetOf>) {
    const first = now.feel.find(v => v < d.date && now.plan.some(p => p.date === v && p.session === d.session))
    return `${goalText(t, source.ftp)}${first ? ` The workout by feel on ${dowName(first)} will set it again.` : ''}`
  }
  /** How to ride a workout by feel, with a way back to a set target and the other way around. */
  function feelPart({ day: d, target, feel, guide }: Workout) {
    if (!target || !LIBRARY[target.type].increment) return null
    const iso = isoOf(d.date), from = target.goal.from
    if (feel && now.noPower) return notice('By feel', h('div', {}, h('p', {}, h('b', {}, FEEL_HOW[target.type] ?? 'Ride each effort as hard as you can hold evenly to the end.')), h('p', { class: 'note' }, 'Your rides have no power yet, so there are no watts to aim for. ', h('a', { href: go('settings') }, 'Enter your FTP in Settings'), ' if you know it.')))
    if (feel) return notice('By feel', h('div', {}, h('p', {}, h('b', {}, FEEL_HOW[target.type] ?? 'Ride each effort as hard as you can hold evenly to the end.'), ' Your average helps set the next target.'), h('p', { class: 'note' }, from ? `Last time you averaged ${watts(from.watts)}, on ${day(from.date, true)}. Use that as a guide.` : `Your FTP suggests about ${watts(guide)}. Use that as a guide.`)), press('plan-set', 'Use a set target instead', () => { kept.set.push(iso); decide('#plan-feel-again') }, true))
    if (!now.set.includes(d.date)) return null
    return kept.set.includes(iso) ? notice('Set target', h('p', {}, 'You chose a set target for this workout, the first of its turn.'), press('plan-feel-again', 'Ride it by feel', () => { kept.set = kept.set.filter(v => v !== iso); decide('#plan-set') }, true)) : h('p', { class: 'note' }, 'You are tired today, so this one has a set target. The next one of this turn is ridden by feel.')
  }

  // ---- questions and suggestions, none of which has to be answered ----
  /** An extra hard day is offered in one line. It is never added without a press. */
  function extraLine() {
    if (now.extra !== null) return h('p', { class: 'plan-extra' }, 'You added a hard workout this week. ', press('plan-extra-off', 'Take it out', () => { kept.extra = null; decide('#plan-extra') }, true))
    const x = extraOffer(kept, now); return x ? h('p', { class: 'plan-extra' }, `Two hard days are planned this week. A third fits on ${dowName(dayOf(x.date))} if you feel recovered. `, press('plan-extra', `Add ${titleOf(x.workout).replace('Threshold, ', '')}`, () => { kept.extra = x; decide('#plan-extra-off') }, true)) : ''
  }
  function morning() {
    const said = kept.answers.find(a => a.date === source.today), put = kept.tired.find(t => t.date === source.today && t.by === 'answer')
    if (askMorning(kept, now)) {
      let fatigue: number | undefined, soreness: number | undefined
      const ok = press('plan-answer', 'Use these answers', () => { Object.assign(kept, answer(kept, fatigue, soreness)); decide('#plan-answer-change') }); ok.toggleAttribute('disabled', true)
      const picked = () => ok.toggleAttribute('disabled', fatigue === undefined && soreness === undefined)
      return notice('This morning', h('p', {}, h('b', {}, 'How do you feel this morning?'), ' Both questions are optional. 4 is normal.'), h('div', { class: 'two plan-scales' }, scale('plan-fatigue', 'Fatigue', 1, 7, 'none', 'very tired', v => { fatigue = v; picked() }), scale('plan-soreness', 'Leg soreness', 1, 7, 'none', 'very sore', v => { soreness = v; picked() })), buttons(ok, press('plan-skip', 'Skip', () => { kept.skipped = source.today; decide('') }, true)))
    }
    if (!said || start !== today) return null
    const gave = list([said.fatigue !== undefined ? `fatigue ${said.fatigue}` : '', said.soreness !== undefined ? `leg soreness ${said.soreness}` : ''].filter(Boolean)), change = press('plan-answer-change', 'Change the answer', () => { changeAnswer(kept); decide('input[name=plan-fatigue]') }, true), swap = put && now.swaps.find(s => s.from === today)
    if (said.anyway) return notice('This morning', h('p', {}, `You rated your ${gave} out of 7 and chose to ride the workout anyway. Today does not raise the target.`), change)
    if (put) return notice('This morning', h('p', {}, `You rated your ${gave} out of 7, so today is easy. ${swap ? swapLine(swap, now.week).replace(/^Easy on \w+\. /, '') : ''} Easy rides are a quarter shorter until ${dowName(dayOf(now.ready.until))}.`), buttons(press('plan-anyway', 'Ride it anyway', () => { rideAnyway(kept); decide('#plan-answer-change') }), change))
    return now.plan[0]!.kind === 'hard' ? notice('This morning', h('p', {}, `You rated your ${gave} out of 7, so the workout stays as planned.`), change) : null
  }
  function after() {
    const x = askDid(now) ? null : askAfter(kept, now); if (!x) return null
    return rateRide(x, 'plan', said => { kept.said[x.ride.id] = said; decide('') })
  }
  /** An easier week is only a suggestion. Refusing it is final for that week. */
  function easierCard() {
    const e = now.easier, week = isoOf(e.week), say = (a: 'accepted' | 'ignored', to: string) => () => { kept.easier = [...kept.easier.filter(v => mondayBefore(dayOf(v.week)) !== e.week), { week, answer: a }]; decide(to) }
    if (e.state === 'accepted') return notice('Easier week', h('p', {}, 'This is an easier week, with one hard day and easy rides a third shorter.'), press('plan-easier-off', 'Back to the normal week', say('ignored', ''), true))
    if (e.state !== 'suggested') return null
    const then = comingWeek({ ...kept, easier: [...kept.easier, { week, answer: 'accepted' }] })
    return notice('Easier week', h('p', {}, h('b', {}, e.code === 'tooTired' ? `You were too tired for a workout ${e.presses === 2 ? 'twice' : `${e.presses} times`} in the last ${EASIER.pressDays} days.` : `You have had ${e.normalWeeks === EASIER.after ? 'three' : 'more than three'} full weeks in a row.`), ' An easier week has one hard day and easy rides a third shorter.'), h('details', { class: 'plan-what-changes' }, h('summary', {}, 'What would change'), differences(now, then) ?? h('p', {}, 'Nothing in the next seven days.')), buttons(press('plan-easier', 'Make it easier', say('accepted', '#plan-easier-off')), press('plan-normal', 'Keep my normal week', say('ignored', ''))))
  }

  /** What changes the whole week comes above the days, and questions and suggestions below them. Nothing is marked for the rider. */
  function notices(sickFrom: number | null): [HTMLElement[], HTMLElement[]] {
    const ask = (id: string, text: string, button: string, act: () => void) => h('div', { class: 'plan-notice' }, h('p', {}, text), button && h('button', { type: 'button', class: 'button', id, click: () => { act(); save(); refresh(); coming.querySelector<HTMLElement>('.plan-day')?.focus({ preventScroll: true }) } }, button))
    const choose: Decide = (edit, told) => { edit(kept); decide(''); say.textContent = told }
    if (sickFrom !== null) return [[sickFrom > today ? ask('', `Rides from ${dowName(sickFrom)} on stay easy until you confirm here that you have recovered.`, '', () => {})
      : wellCard(now, choose)], []]
    const shown = (...x: (HTMLElement | null)[]) => x.filter(v => v !== null)
    return [shown(introCard(now, 'plan', choose), driftCard(now, 'plan', choose), returnCard(now, 'plan', choose)), shown(didCard(now, 'plan', choose), after(), morning(), weekCard(kept, now, choose), racesCard(now), easierCard())]
  }

  // ---- the usual week ----
  const onWeek: (() => void)[] = [], change = (edit: (w: UsualWeek) => void) => { const w = { ...now.usual, hours: [...now.usual.hours], hardDays: [...now.usual.hardDays] }; edit(w); kept.week = w; save(); refresh() }
  const origin = h('p', {}), sums = h('p', { class: 'plan-sums', role: 'status' }), back = h('button', { type: 'button', class: 'more', id: 'plan-reset', click: () => { kept.week = null; kept.base = null; save(); render() } }, 'Use the suggested week')
  const weekLine = h('span', {})
  onWeek.push(() => {
    const { usual: week } = now, able = week.hours.map(v => Math.min(v, week.longest)), can = sum(able), short = week.hardDays.filter(d => Number.isFinite(now.used.minimumHard) && able[DAYS.indexOf(d)]! < now.used.minimumHard!)
    origin.textContent = kept.week ? stored ? 'These are your own settings, kept in this browser.' : 'These are your own settings, but this browser did not allow them to be saved.' : !suggested.general ? `This is a starting point from ${suggested.weeks} weeks with riding. It stays the same when you miss rides. Change anything that does not fit your schedule.` : 'This is a general starting point, because there are too few recent rides to learn your usual week. Change anything that does not fit your schedule.'
    weekLine.textContent = `${kept.week ? '' : !suggested.general ? 'Suggested from your rides: ' : 'Starting point: '}${planTime(Math.min(can, week.total))} over ${plural(able.filter(v => v > 0).length, 'day')}, ${week.hardDays.length ? `usually hard on ${list(week.hardDays.map(d => LONG[d]))}` : 'with no usual hard days'}`
    back.hidden = !kept.week
    sums.textContent = [`Your days add up to ${planTime(can)}${week.hours.some(v => v > week.longest) ? ' with the longest ride as the limit' : ''}.`, can < week.total ? `That is less than the ${planTime(week.total)} set for the week, so the plan stays at ${planTime(can)}.` : can > week.total ? `Easy rides get shorter to fit ${planTime(week.total)}.` : '', short.length ? `${list(short.map(d => LONG[d]))} ${short.length === 1 ? 'has' : 'have'} too little time for these workouts.` : '', short.length ? '' : tooMany(now)].filter(Boolean).join(' ')
  })
  const tiles = DAYS.map((d, k) => {
    const dot = h('span', { class: 'plan-dot', 'aria-hidden': 'true' }), hard = h('button', { type: 'button', class: 'plan-hardday', id: `plan-hard-${d}`, 'aria-label': `${LONG[d]} is a usual hard day`, click: () => change(w => { w.hardDays = DAYS.filter(v => v === d ? !w.hardDays.includes(d) : w.hardDays.includes(v)) }) }, 'Hard', h('span', { class: 'plan-word' }, ' day'))
    onWeek.push(() => { const { usual: week } = now, size = week.hours[k] ? 12 + 34 * Math.sqrt(Math.min(1, week.hours[k]! / Math.max(2, ...week.hours))) : 8, on = week.hardDays.includes(d); dot.style.width = dot.style.height = `${size}px`; dot.className = `plan-dot ${!week.hours[k] ? 'none' : on ? 'hard' : ''}`; dot.textContent = on && week.hours[k] ? 'H' : ''; hard.setAttribute('aria-pressed', String(on)) })
    return h('div', { class: 'plan-tile' }, h('b', {}, LONG[d]), h('span', { class: 'plan-hold' }, dot), numberField(`plan-hours-${d}`, 'Hours', now.usual.hours[k]!, LIMITS.day, v => change(w => { w.hours[k] = v }), false, LONG[d]), hard)
  })

  const { perWeek, changeHard, step, redo } = hardDaysStep(kept, () => now, suggested, differences, () => { save(); refresh() })
  onWeek.push(redo)

  const training = trainingPanel(kept, () => now, () => { save(); refresh() }, width)
  const building = buildPanel(kept, () => now, () => { save(); refresh() }, width)
  onWeek.push(building.draw)
  const cards = h('div', { class: 'plan-cards' })
  onWeek.push(training.draw)
  const targetsLine = h('span', {}), feelRule = h('div', { class: 'plan-rule', id: 'plan-feel' })
  onWeek.push(() => {
    const types = now.noPower ? [] : FORMATS[kept.training.focus].filter(id => LIBRARY[id].increment && !kept.training.avoid.includes(id))
    const targets = types.map(t => targetOf(t, now))
    targetsLine.textContent = targets.length ? `For the first workout of each type you chose ${kept.byFeel ? 'to ride by feel' : 'a set target'}.` : now.noPower ? 'Targets need rides with power, or your FTP in Settings.' : 'See the steps in each workout for pacing.'
    cards.replaceChildren(...targets.map(v => h('div', { class: 'plan-card' }, h('h3', {}, TITLE[v.type]), targetShape(v.from ? v.from.ride.facts!.workout!.blocks.map(b => b.w) : [], v.watts), h('p', {}, goalText(v, source.ftp)), v.from && h('p', {}, h('a', { href: go(`ride/${v.from.ride.id}`) }, `Ride of ${day(v.from.date, true)}`)))))
    feelRule.hidden = !targets.length
    const held = feelRule.contains(document.activeElement)
    feelRule.replaceChildren(h('h3', {}, 'First workout of each three-week turn'), pills('First workout of each three-week turn', kept.byFeel ? 'feel' : 'set', [['feel', 'By feel'], ['set', 'A set target']], v => { kept.byFeel = v === 'feel'; save(); refresh() }), h('p', { class: 'note' }, 'By feel means as hard as you can hold evenly. The average then sets the target, so the targets keep up when your fitness changes. This applies to the first workout of each type in a turn, with a steady target. The steps of a threshold progression keep a set target after the first one. Sprints are always by feel.'))
    if (held) feelRule.querySelector<HTMLElement>('[aria-pressed=true]')?.focus({ preventScroll: true })
  })
  refresh()
  const p = (...t: string[]) => t.map(v => h('p', {}, v)), rules: Kid[] = [
    h('h3', {}, 'Tested in trials with people'), ...p('Fewer hours before an A race. A review of 14 studies with trained endurance athletes supports cutting hours by 41 to 60 percent, with the same power and the same number of workouts. Equal cuts each day and about half the sets or intervals are choices made here.'),
    h('h3', {}, 'Reasoned from trials'), ...p(`A smaller taper before a B race. Rides are ${Math.round(100 * (1 - TAPER.B.share))}% shorter for ${TAPER.B.days} days. In the same review, tapers of up to 7 days helped, and cuts of 21 to 40 percent had a smaller and less certain effect than larger ones. A C race has no taper.`,
      'Two or three sets of the decreasing intervals. The study tested one set to exhaustion. The power for more sets comes from a model of the work you can do above critical power, with some room to spare.',
      'Easy days after high fatigue or soreness. The limits for your answers come from one trial with 30 recreational runners. That trial also used heart rate and heart rate variability, and training was cut only when at least two of the three signals were off. Here only your answers are used, and this version was not tested.',
      'Start with up to two hard days a week, including races. Keep an easy day between workouts. You can choose a third day if it fits. A number you chose is never changed.',
      `Targets from the power you held before, in steps of ${100 * GOAL.step}%. A workout that was cut short never raises the target. An effort of ${GOAL.tooHard} or 10 lowers the target. An effort of ${GOAL.light} or less raises it by ${100 * GOAL.lightStep}%.`,
      `The first workout of each type in a three-week turn by feel, with its average as the next target. This was checked only in a simulation, which assumes that riders pace themselves within about 1.5%. The target can change by up to ${100 * FEEL.far}% from a recent target. Two results by feel within ${100 * FEEL.agree}% of each other are used as they are. A fatigue warning rules out an increase. When an interval is missing or the power falls more than ${GOAL.fell}%, the average does not raise the target.`,
      'On a day you are too tired, the workout trades places with an easy day at least two days later. Other workouts stay where they are, and easy rides are a quarter shorter for three days. If no day fits, the workout is left out.'),
    h('h3', {}, 'Workout choices'), ...p(`Threshold and sweet spot progressions add time first and keep the power. Adding work little by little as you adapt is called progressive overload, and it is a basic principle of endurance training. The shorter intervals follow it too: their target power goes up after workouts you hold to the end. You go up after a workout you hold to the end, at most one step in ${CLIMB.days} days, and back one step after a workout that was too hard. The steps wait during a taper.`,
      'An easier week after three normal weeks. It is only suggested, and nothing changes unless you accept it.', 'The usual rotation alternates between 30/15s and 4 x 8 minutes every three weeks. The second workout has longer intervals, which build up as a threshold progression unless you choose otherwise. With a goal, Develo looks for a workout you prefer or have completed recently. The alternatives must fit the same day.',
      'Rides after being sick stay easy until you have recovered, and for two days after. Hours and workouts lost to being sick do not move to other days.',
      `Easier days after a break. After ${RETURN.gap} or more days without a ride, or ${RETURN.sick} or more sick days, rides are a quarter shorter for a week and the first ${RETURN.short.easy} days have no hard workout. After ${RETURN.long} or more days without a ride, the first week has half the usual hours and no hard workout, and the second week has three quarters of the hours and at most one. After ${RETURN.veryLong / 7} weeks or more, the hours come back over four weeks. After a fever or a week of symptoms, the plan uses the two weeks even when you missed fewer days. An A race is followed by ${RETURN.race.days} days without a hard workout, or ${RETURN.race.longer} after ${RETURN.race.hours} hours of racing. After a B race it is ${RETURN.race.B.days} days, or ${RETURN.race.B.longer}. You can skip any of these.`,
      'Weekly hours to reach. The steps are about 20% a week if your rides show that you handled about these hours before, and 10% otherwise. Each week starts from what you rode the week before.',
      'Targets after time off. They are 4% lower after two weeks without a ride, 8% after four, and 10% after eight, until your next workout sets them again. Fitness fell by about that much in studies, with large differences between people.',
      'A higher heart rate at the same easy power on at least three rides in a row. Develo asks about it and holds your targets. The plan gets easier only when you say that you are sick or tired. A lower heart rate never adds training, because it can also come from fatigue.',
      'Your usual week comes from your first weeks of rides and stays the same when you miss rides. Develo offers another one when your riding differs clearly for a month.'),
    h('h3', {}, 'Simulation'), ...p('The rules were tried on made-up riders to see whether the plan stays sensible. The simulation cannot show that these rules make anyone fitter, and no trial has compared them with a good fixed plan.')]
  return { ...view, body: [say, coming, h('section', {}, headed('Plan settings'), training.status, h('div', { class: 'set-rows' },
    fold('goal', 'Training goal', training.names.goal, 'Change', [training.goals]),
    fold('favorite', 'Preferred workout', training.names.favorite, 'Change', [training.favorite]),
    fold('steady', 'Longer intervals', training.names.steady, 'Change', [training.steady]),
    fold('build', 'Weekly hours to reach', building.line, 'Change', [building.body]),
    fold('week', 'Usual week', weekLine, 'Change', [h('p', { class: 'plan-most' }, perWeek, ' ', changeHard), step, origin, h('p', {}, 'Enter the hours you have for riding on each day, or 0 for a day without riding.'), h('div', { class: 'plan-tiles' }, ...tiles), h('div', { class: 'plan-row' }, numberField('plan-total', 'Hours in a week', now.usual.total, LIMITS.total, v => change(w => { w.total = v })), numberField('plan-longest', 'Longest ride, in hours', now.usual.longest, LIMITS.longest, v => change(w => { w.longest = v }))), sums, back]),
    fold('targets', 'Target watts', targetsLine, 'Change', [feelRule, h('p', {}, 'Dots show each interval or set from your last workout. The dashed line shows your next target. Sprints are ridden by feel. Workouts that vary the power use your test results when available.'), cards]),
    fold('preferences', 'Training preferences', 'Experience, setting, power tests, and workouts to leave out', 'Change', [training.prefs]),
    fold('library', 'Workout library', `${Object.keys(LIBRARY).length} workouts to preview and compare`, 'Open', [training.library], training.browse),
    h('a', { class: 'set-line', href: go('replay') }, h('b', {}, 'Training replay'), h('span', {}, 'Compare earlier recommendations with your rides'), h('i', {}, 'Open')),
    fold('method', 'How the plan works', 'Rules, studies, and limitations', 'Open', [...rules, h('h3', {}, 'Limitations'), h('p', {}, 'A day counts as hard after a race, a set of intervals, a ride you tagged as intervals, or at least 10 minutes above your FTP. Time above FTP counts once four weeks of rides are here, or once you enter your own number. When a planned workout cannot be found in a recording of like length, the day counts as hard until you answer the question about it. Rides marked as commutes are left out of the hours. A hard day without power data that was not planned is missed, so mark the day after one as limited time. Your answers are kept for 28 days. Scheduled targets and interval counts are kept for a year to match your rides. The calendar download includes this week’s rides and all upcoming events. It saves a copy and won’t update when the plan changes. Entries sent to Intervals.icu are updated while Develo is open.')])))] }
}

const inWords = (w: Workout) => w.day.kind === 'rest' ? 'a rest day' : w.day.kind === 'race' ? w.title === 'Race' ? 'a race' : w.title : w.day.kind === 'easy' ? 'an easy ride' : w.feel ? w.title : `${w.title} at ${watts(w.watts)}${averagePower(w.steps) ? ' average' : ''}`

/** One sentence when the usual week has no room for the number of hard days, or nothing. */
function tooMany({ week: w, used, askFirst, back }: Coming): string {
  if (askFirst || back && !back.skipped) return ''   // there are few hard days for another reason, which has its own notice
  const marked = w.hardDays.length, fit = hardDaysThatFit(used)
  return fit < w.most ? `Your usual week has room for only ${plural(fit, 'hard workout')} with no two days in a row.` : marked && marked < w.most ? `You marked ${plural(marked, 'usual hard day')}, so ${used.hardDays.length > marked ? `${list(used.hardDays.filter(d => !w.hardDays.includes(d)).map(d => LONG[d]))} ${used.hardDays.length - marked === 1 ? 'is' : 'are'} used as well` : 'a week gets more than that only with a race on another day'}.` : ''
}

// ---- the number of hard days ----
const CHOICES: [number, string][] = [[0, 'Easy riding only.'], [1, 'For weeks with more easy riding.'], [2, 'The usual starting point.'], [3, 'Suits riders who already do three and recover well.']]
/** The number in one line, and a short step to change it. Nothing is saved until the rider confirms. */
function hardDaysStep(kept: Kept, current: () => Coming, suggested: Coming['suggested'], changes: (a: Coming, b: Coming) => HTMLElement | null, use: () => void) {
  const perWeek = h('span', {}), changeHard = h('button', { type: 'button', class: 'link plan-change', id: 'plan-change', 'aria-label': 'Change the number of hard days a week', 'aria-controls': 'plan-step', click: () => { if (choosing) close(); else { choosing = true; draw(); (step.querySelector<HTMLElement>('input:checked') ?? step.querySelector('input'))?.focus() } } }, 'Change'), step = h('div', { id: 'plan-step', class: 'plan-step', keydown: (e: KeyboardEvent) => { if (e.key === 'Escape') close() } })
  const close = () => { choosing = false; draw(); changeHard.focus() }, finish = (n: number | null) => { kept.most = n; choosing = false; use(); changeHard.focus() }
  const draw = () => {
    changeHard.setAttribute('aria-expanded', String(choosing)); step.hidden = !choosing; if (!choosing) { step.replaceChildren(); return }
    const a = current(), now = a.week.most; let pick = now
    const what = h('div', { class: 'plan-preview', 'aria-live': 'polite' }), yes = h('button', { type: 'button', class: 'button', id: 'plan-use', click: () => finish(pick) })
    const preview = () => {
      const then = comingWeek({ ...kept, most: pick }), limit = tooMany(then), list = changes(a, then)
      yes.textContent = pick === now ? `Keep ${pick}` : `Use ${plural(pick, 'hard day')}`
      what.replaceChildren(h('h3', {}, 'Changes in the next seven days'), list ?? h('p', {}, pick === now ? `This is your current number.` : 'Nothing changes in the next seven days.'), limit ? h('p', {}, limit) : '')
    }
    step.replaceChildren(h('fieldset', {}, h('legend', {}, 'Hard days a week, races included'), h('p', {}, suggested.weeks ? `You averaged ${suggested.hardDays.toFixed(1)} hard days a week over ${suggested.weeks === 1 ? 'the last full week' : `the last ${suggested.weeks} weeks with riding`}.` : 'There are no recent rides to show how many you usually do.'),
      h('div', { class: 'plan-options' }, ...CHOICES.map(([n, line]) => h('label', {}, h('input', { type: 'radio', name: 'plan-hard', value: n, checked: n === now, change: () => { pick = n; preview() } }), h('b', {}, String(n)), h('span', {}, line))))), what,
      h('div', { class: 'plan-row' }, yes, h('button', { type: 'button', class: 'more', click: close }, 'Cancel'), kept.most !== null && h('button', { type: 'button', class: 'more', id: 'plan-suggested', click: () => finish(null) }, `Back to the suggested number (${(kept.base?.week ?? suggested.week).most})`)))
    preview()
  }
  return { perWeek, changeHard, step, redo: () => { const n = current().week.most; perWeek.textContent = `${plural(n, 'hard day')} a week, races included${(kept.most ?? 0) > HARD.most ? `. You chose ${kept.most} before, but more than ${HARD.most} never fit with no two in a row and at most three workouts. Races can add more` : ''}`; draw() } }
}

/** A setting in one line, with its present value. The line opens the controls below it. */
function fold(which: Part, name: string, value: Kid, action: string, kids: Kid[], opens?: (open: boolean) => void) {
  const inside = h('div', { class: 'set-inside', id: `plan-in-${which}` }, ...kids), word = h('i', {}, action)
  const line = h('button', { type: 'button', class: 'set-line', id: `plan-open-${which}`, 'aria-controls': inside.id, click: () => { if (!unfolded.delete(which)) unfolded.add(which); show() } }, h('b', {}, name), typeof value === 'string' ? h('span', {}, value) : value, word)
  const show = () => { const open = unfolded.has(which); inside.hidden = !open; line.setAttribute('aria-expanded', String(open)); word.textContent = open ? 'Close' : action; opens?.(open) }; show()
  return h('div', { class: 'set-row' }, line, inside)
}

/** A number the rider types. It is used once it is within its limits, and a message says what is needed until then.
    `zeroOn` is the day of the week for hours by day, where 0 is fine. */
function numberField(id: string, label: string, now: number, [lo, hi]: readonly [number, number], use: (v: number) => void, optional = false, zeroOn = '') {
  const zero = !!zeroOn, wrong = h('span', { class: 'plan-wrong', id: `${id}-wrong`, role: 'alert' }), step = hi > 100 ? 1 : 0.25
  const input = h('input', { id, type: 'number', inputmode: 'decimal', min: zero ? 0 : lo, max: hi, step, value: Number.isFinite(now) ? now : '', 'aria-label': zero && `Hours on ${zeroOn}`, 'aria-describedby': `${id}-wrong`, change: () => {
    const v = input.valueAsNumber, ok = v >= lo && v <= hi || zero && v === 0 || optional && input.value === '' && !input.validity.badInput
    input.setAttribute('aria-invalid', String(!ok)); wrong.textContent = ok ? '' : `Enter ${zero ? '0 or ' : ''}${lo} to ${hi}`; if (ok) use(v)
  } }) as HTMLInputElement
  return h('div', { class: 'plan-field' }, h('label', { for: id }, label), input, wrong)
}
