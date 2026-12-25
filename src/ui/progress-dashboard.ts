import { trainingBlocks, type Period, type Reading, type TrainingBlock } from '../calc/progress.ts'
import { median } from '../calc/stats.ts'
import { day } from '../words.ts'
import { h } from './dom.ts'
import { hours, span, watts } from './format.ts'
import { enduranceProgress, type EnduranceChoice } from './progress-endurance.ts'
import { dotPlace, whenCompared } from './progress-change.ts'
import { blockClimbs, dateLabel } from './progress-climbs.ts'
import { go, note, noWait, plural } from './shared.ts'
import { loaded, state, type Loaded } from './state.ts'

const periodNames: Record<Period, string> = {
  six: '6 weeks vs previous 6', twelve: '12 weeks vs previous 12', year: '6 weeks vs 52 weeks ago',
}
interface Choices extends EnduranceChoice { period: Period; indoor: boolean | null; seconds: number }
const kept = new WeakMap<Loaded, Choices>()
const rideLink = (r: Reading) => go(`ride/${encodeURIComponent(r.ride.id)}`)
const percent = (v: number) => `${Math.round(v)}%`
const signed = (v: number) => `${v > 0 ? '+' : ''}${watts(v)}`
const blockName = (i: number) => i ? 'Earlier' : 'Recent'
const key = (i: number) => h('i', { class: i ? 'progress-key earlier' : 'progress-key recent', 'aria-hidden': 'true' })
const setting = (r: Reading) => r.ride.indoor ? 'Indoors' : 'Outdoors'
const typical = (rows: Reading[], format: (v: number) => string) => rows.length ? format(median(rows.map(r => r.value))) : 'No reading'

function blockHeader(b: TrainingBlock, i: number) {
  return h('div', {}, h('span', {}, key(i), blockName(i)), h('b', {}, dateLabel(b.dates)),
    h('p', {}, b.rides.length ? [hours(b.minutes), plural(b.rides.length, 'ride'), plural(b.workouts, 'workout'), plural(b.races, 'race')].join(' · ') : 'No rides recorded'))
}

// Two dots joined by a line in each row, on one watt scale for the whole chart. The change is given only when both blocks had a test.
function powerPanel(recent: TrainingBlock, prior: TrainingBlock, choice: Choices) {
  const detail = h('div', { class: 'progress-source', 'aria-live': 'polite' })
  const all = [...recent.power, ...prior.power].flatMap(p => p.best ? [p.best.value] : []), low = Math.min(...all), high = Math.max(...all)
  const rows = recent.power.map((a, i) => {
    const b = prior.power[i]!, n = a.seconds
    const at = [a, b].map(p => p.best ? dotPlace(p.best.value, low, high) : null), ends = at.filter(v => v !== null)
    const dots = [ends.length > 1 && h('i', { class: 'progress-join', style: `left:${Math.min(...ends)}%;width:${Math.abs(ends[0]! - ends[1]!)}%` }),
      ...[1, 0].map(j => at[j] !== null && h('i', { class: j ? 'earlier' : 'recent', style: `left:${at[j]}%` }))]
    const label = n < 60 ? `${n} s` : `${n / 60} min`
    const change = a.tested && b.tested ? signed(Math.round(a.best!.value) - Math.round(b.best!.value)) : null, why = a.tested ? 'Recent only' : b.tested ? 'Earlier only' : 'Neither'
    const values = [a, b].map(p => p.best ? watts(p.best.value) : '')
    return h('button', { type: 'button', class: 'progress-effort', 'aria-pressed': String(n === choice.seconds),
      'aria-label': `${span(n)}. Recent ${values[0] || 'no reading'}. Earlier ${values[1] || 'no reading'}. ${change ? 'Change ' + change : missing(a, b)} Show rides.`,
      click: () => show(i) }, h('b', {}, label), h('span', { class: 'progress-dots', 'aria-hidden': 'true' }, ...dots),
      ...values.map(v => h('span', {}, v)), change ? h('b', {}, change) : h('span', { class: 'progress-why' }, why))
  })
  /** Why two bests are not compared, in full. */
  function missing(a: TrainingBlock['power'][number], b: TrainingBlock['power'][number]) {
    const soft = [a, b].flatMap((p, i) => p.tested ? [] : [p.best ? `the best of the ${i ? 'earlier' : 'recent'} weeks, ${watts(p.best.value)}, was more than 5% below your best in the year up to then` : `the ${i ? 'earlier' : 'recent'} weeks have no reading`])
    return `No change is given, because ${soft.join(', and ')}.${[a, b].some(p => p.best && !p.tested) ? ' An effort like that was probably not all out.' : ''}`
  }
  function show(index: number) {
    const a = recent.power[index]!, b = prior.power[index]!
    choice.seconds = a.seconds
    rows.forEach((button, i) => button.setAttribute('aria-pressed', String(i === index)))
    detail.replaceChildren(h('h5', {}, `Best ${span(a.seconds)}`),
      h('div', { class: 'progress-pair' }, ...[a, b].map((p, i) =>
        h('div', {}, h('small', {}, key(i), blockName(i)), p.best
          ? h('a', { href: rideLink(p.best) }, `${day(p.best.ride.date, true)} · ${watts(p.best.value)}`)
          : h('b', {}, 'No reading'),
        p.best && h('span', {}, choice.indoor === null && setting(p.best) + ' · ', `${plural(p.count, 'ride')}${p.tested ? '' : ' · not a hard effort'}`)))), ...(a.tested && b.tested ? [] : [note(missing(a, b))]))
  }
  show(Math.max(0, recent.power.findIndex(p => p.seconds === choice.seconds)))
  return h('div', { class: 'progress-power' }, h('h4', {}, 'Power by duration'),
    note('Higher watts mean a stronger effort for that duration. Select a row to see the rides.'),
    h('div', { class: 'progress-effort progress-labels', 'aria-hidden': 'true' }, h('span', {}, 'Time'), h('span'), h('span', {}, key(0), 'Recent'), h('span', {}, key(1), 'Earlier'), h('span', {}, 'Change')),
    ...rows, detail, note('The change is given when both periods have a hard effort, which means within 5% of your best in the year up to then. “Recent only” and “Earlier only” name the period that has one.' + (choice.indoor === null ? ' The two efforts can come from different power meters.' : ' The comparison uses the selected setting.')))
}

function comparison<T extends Reading>(a: T[], b: T[], format: (v: number) => string, missing: string, extra?: (rows: T[]) => string) {
  if (!a.length && !b.length) return note(missing)
  const sides = [a, b]
  return h('div', {}, h('div', { class: 'progress-pair' }, ...sides.map((rows, i) =>
    h('div', {}, h('small', {}, blockName(i)), h('b', {}, typical(rows, format)),
      h('span', {}, rows.length ? [plural(rows.length, 'ride'), extra?.(rows)].filter(Boolean).join(' · ') : 'No match')))),
    h('details', { class: 'progress-evidence' }, h('summary', {}, 'View rides'),
      ...sides.map((rows, i) => rows.length > 0 && h('div', {}, h('b', {}, blockName(i)), ...rows.map(row =>
        h('a', { href: rideLink(row) }, h('span', {}, day(row.ride.date, true)), h('span', {}, row.ride.name, ' · ', setting(row)), h('b', {}, format(row.value))))))))
}

function repeatPanel(formats: ReturnType<typeof trainingBlocks>['formats']) {
  const body = h('div', { 'aria-live': 'polite' })
  if (formats.length) {
    const show = (i: number) => {
      const { first, second } = formats[i]!
      body.replaceChildren(comparison(first, second, percent, '', rows =>
        watts(median(rows.map(v => v.watts)))))
    }
    show(0)
    const picker = h('select', { 'aria-label': 'Workout to compare', change: (e: Event) => show((e.target as HTMLSelectElement).selectedIndex) },
      ...formats.map(f => h('option', {}, f.name)))
    return h('div', { class: 'progress-stat' }, h('div', { class: 'progress-heading' }, h('h4', {}, 'Repeatability'), picker),
      note('At 100%, your last set matched your first. Watts show average power across sets.'), body)
  }
  return h('div', { class: 'progress-stat' }, h('h4', {}, 'Repeatability'), note('No interval sessions with two or more recorded sets in these weeks.'), h('a', { href: go('workouts') }, 'Workout history'))
}

export function progressDashboard() {
  const data = loaded(), { roads, rides, result } = data, today = state.source.today
  const choice = kept.get(data) ?? { indoor: null, period: 'six', seconds: 300 }
  kept.set(data, choice)
  const period = h('select', { 'aria-label': 'Time periods to compare', change: () => { choice.period = period.value as Period; draw() } },
    ...Object.entries(periodNames).map(([k, name]) => h('option', { value: k, selected: k === choice.period }, name)))
  const settings = [null, true, false] as const
  const filter = h('select', { 'aria-label': 'Rides in both periods', change: () => { choice.indoor = settings[filter.selectedIndex] ?? null; draw() } },
    ...settings.map(v => h('option', { selected: choice.indoor === v }, v === null ? 'All rides' : v ? 'Indoor rides' : 'Outdoor rides')))
  const body = h('div'), summary = h('div', { class: 'progress-blocks', 'aria-live': 'polite', 'aria-atomic': 'true' })
  function draw() {
    const hr = result?.hrRef ?? NaN
    const { recent, prior, formats } = trainingBlocks(rides, today, choice.period, choice.indoor, hr)
    summary.replaceChildren(blockHeader(recent, 0), ...(prior.rides.length ? [blockHeader(prior, 1)] : [])); summary.classList.toggle('alone', !prior.rides.length)
    if (!recent.rides.length && !prior.rides.length) {
      body.replaceChildren(note('No rides match these dates and filters. Try all rides or a longer period.'))
      return
    }
    if (!prior.rides.length) return body.replaceChildren(note(whenCompared(rides.filter(r => choice.indoor === null || r.indoor === choice.indoor).map(r => r.date), choice.period, today, choice.indoor)), noWait(rides) ?? '')
    const durability = h('div', { class: 'progress-stat' }, h('h4', {}, 'Durability'),
      note('At 100%, you matched the ride’s best five-minute power after minute 45.'),
      comparison(recent.late, prior.late, percent, 'Needs rides of at least an hour with a complete power trace.'),
      h('a', { href: go('better/late') }, 'Power after sustained work'))
    const performance = h('section', { class: 'progress-section', 'aria-labelledby': 'performance-title' },
      h('div', { class: 'progress-heading' }, h('h3', { class: 'progress-title', id: 'performance-title' }, 'Power and climbing'),
        h('div', { class: 'progress-legend' }, ...[recent, prior].map((b, i) => h('div', {}, key(i), h('b', {}, blockName(i)), dateLabel(b.dates))))),
      h('div', { class: 'progress-grid' }, powerPanel(recent, prior, choice),
        h('div', { class: 'progress-metrics' }, durability, repeatPanel(formats), blockClimbs(roads, choice.indoor, recent.dates, prior.dates))))
    body.replaceChildren(enduranceProgress(recent, prior, hr, choice), performance)
  }
  draw()
  return h('section', { class: 'progress-dashboard' }, h('div', { class: 'progress-heading' }, h('h2', {}, 'Compare training blocks'),
    h('div', { class: 'progress-controls' }, period, filter)),
    summary, body, h('details', { class: 'progress-method' }, h('summary', {}, 'How to read these comparisons'),
      h('p', {}, 'The colors always identify the two time periods. The ride filter applies to both. Gaps in recording and differences in weather, equipment and effort can affect the numbers. A change alone cannot tell you which training helped.'),
      h('p', {}, 'Steady power, durability and repeatability use the median across eligible rides. Endurance time requires at least 90% power coverage. Each ride uses your FTP at the time. The steady-power comparison uses the median of the three-minute stretches on each ride. The adjusted trend uses a separate test with its own time periods.'),
      h('p', {}, 'Durability uses complete five-second power readings on rides of at least an hour. Repeatability compares sessions with the same format and number of repeats. A value above 100% means the last set was stronger.')))
}
