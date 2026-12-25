import { kjText, lateName, lateWork } from './late-work.ts'
import { trainingBlocks, type Period, type Reading, type TrainingBlock } from '../calc/progress.ts'
import { median } from '../calc/stats.ts'
import { day } from '../words.ts'
import { h } from './dom.ts'
import { hours, span, watts } from './format.ts'
import { enduranceMeasures, type EnduranceChoice } from './progress-endurance.ts'
import { dotPlace, whenCompared } from './progress-change.ts'
import { climbMeasure, dateLabel } from './progress-climbs.ts'
import { go, headed, note, noWait, plural } from './shared.ts'
import { loaded, state, type Loaded } from './state.ts'

const periodNames: Record<Period, string> = {
  six: '6 weeks vs previous 6', twelve: '12 weeks vs previous 12', year: '6 weeks vs 52 weeks ago',
}
const titles: Record<Period, string> = { six: 'Six weeks against the six before', twelve: 'Twelve weeks against the twelve before', year: 'Six weeks against a year ago' }
interface Choices extends EnduranceChoice { period: Period; indoor: boolean | null; seconds: number; measure?: string; format?: string; road?: string }
/** One row of the table: its name, a few words about it, the recent and earlier value with the change, and what it opens. */
export interface Measured { id: string; name: string | (() => string); about: string | (() => string); some: boolean; read: () => [string, string, string]; open: () => HTMLElement }
const kept = new WeakMap<Loaded, Choices>()
const rideLink = (r: Reading) => go(`ride/${encodeURIComponent(r.ride.id)}`)
const percent = (v: number) => `${Math.round(v)}%`
const signed = (v: number) => `${v > 0 ? '+' : v < 0 ? '−' : ''}${watts(Math.abs(v))}`
const blockName = (i: number) => i ? 'Earlier' : 'Recent'
const key = (i: number) => h('i', { class: i ? 'progress-key earlier' : 'progress-key recent', 'aria-hidden': 'true' })
const setting = (r: Reading) => r.ride.indoor ? 'Indoors' : 'Outdoors'
const typical = (rows: Reading[]) => rows.length ? median(rows.map(r => r.value)) : null

/** The two periods in one line. It is the only legend for the whole comparison. */
function blockHeader(b: TrainingBlock, i: number) {
  return h('span', {}, key(i), h('b', {}, blockName(i)), ` ${dateLabel(b.dates)}`,
    h('span', {}, b.rides.length ? [hours(b.minutes), plural(b.rides.length, 'ride'), b.workouts > 0 && plural(b.workouts, 'workout'), b.races > 0 && plural(b.races, 'race')].filter(Boolean).join(', ') : 'No rides recorded'))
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
    const change = a.tested && b.tested ? signed(Math.round(a.best!.value) - Math.round(b.best!.value)) : null
    const values = [a, b].map(p => p.best ? watts(p.best.value) : '')
    return h('button', { type: 'button', class: 'progress-effort', 'aria-pressed': String(n === choice.seconds),
      'aria-label': `${span(n)}. Recent ${values[0] || 'no reading'}. Earlier ${values[1] || 'no reading'}. ${change ? 'Change ' + change : missing(a, b)} Show rides.`,
      click: () => show(i) }, h('b', {}, label), h('span', { class: 'progress-dots', 'aria-hidden': 'true' }, ...dots),
      ...values.map(v => h('span', {}, v)), change ? h('b', {}, change) : h('span', { class: 'progress-why' }, 'no test'))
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
    detail.replaceChildren(h('h4', {}, `Best ${span(a.seconds)}`),
      h('div', { class: 'progress-pair' }, ...[a, b].map((p, i) =>
        h('div', {}, h('small', {}, key(i), blockName(i)), p.best
          ? h('a', { href: rideLink(p.best) }, `${day(p.best.ride.date, true)} · ${watts(p.best.value)}`)
          : h('b', {}, 'No reading'),
        p.best && h('span', {}, choice.indoor === null && setting(p.best) + ' · ', `${plural(p.count, 'ride')}${p.tested ? '' : ' · not a hard effort'}`)))), ...(a.tested && b.tested ? [] : [note(missing(a, b))]))
  }
  show(Math.max(0, recent.power.findIndex(p => p.seconds === choice.seconds)))
  return h('div', { class: 'progress-power' }, h('h3', {}, 'Best power'),
    h('div', { class: 'progress-effort progress-labels', 'aria-hidden': 'true' }, h('span', {}, 'Time'), h('span'), h('span', {}, 'Recent'), h('span', {}, 'Earlier'), h('span', {}, 'Change')),
    ...rows, detail)
}

/** The rides behind a typical value. The values themselves are in the table. */
function evidence<T extends Reading>(sides: [T[], T[]], about: string, missing: string, extra?: (rows: T[]) => string) {
  if (!sides[0].length && !sides[1].length) return [note(missing)]
  return [note(`${about} ${sides.map((rows, i) => `${blockName(i)}: ${rows.length ? [plural(rows.length, 'ride'), extra?.(rows)].filter(Boolean).join(', ') : 'no match'}.`).join(' ')}`),
    h('details', { class: 'progress-evidence' }, h('summary', {}, 'View rides'),
      ...sides.map((rows, i) => rows.length > 0 && h('div', {}, h('b', {}, blockName(i)), ...rows.map(row =>
        h('a', { href: rideLink(row) }, h('span', {}, day(row.ride.date, true)), h('span', {}, row.ride.name, ' · ', setting(row)), h('b', {}, percent(row.value)))))))]
}
const share = (a: Reading[], b: Reading[]): [string, string, string] => {
  const [x, y] = [typical(a), typical(b)].map(v => v === null ? null : Math.round(v)) as [number | null, number | null], gap = x !== null && y !== null ? x - y : null
  return [x === null ? 'no data' : `${x}%`, y === null ? 'no data' : `${y}%`, gap === null ? '' : `${gap > 0 ? '+' : gap < 0 ? '−' : ''}${Math.abs(gap)}`]
}

function lateMeasure(recent: TrainingBlock, prior: TrainingBlock): Measured {
  return { id: 'late', name: lateName(), about: 'share of the ride’s best 5 min', some: recent.late.length + prior.late.length > 0, read: () => share(recent.late, prior.late),
    open: () => h('div', {}, h('h4', {}, lateName()), ...evidence([recent.late, prior.late], `At 100%, your best 5 minutes of the ride came after ${kjText(lateWork())} of work.`, `No ride in these weeks has 5 minutes after ${kjText(lateWork())} of work and complete power.`), h('a', { href: go('better/late') }, 'Change the amount of work, or see it for 1 and 20 minutes')) }
}

function repeatMeasure(formats: ReturnType<typeof trainingBlocks>['formats'], choice: Choices, changed: () => void): Measured {
  const now = () => formats.find(f => f.name === choice.format) ?? formats[0]
  return { id: 'repeat', name: 'Last set', about: () => `share of the first${now() ? `, ${now()!.name}` : ''}`, some: formats.length > 0, read: () => share(now()?.first ?? [], now()?.second ?? []),
    open: () => {
      if (!formats.length) return h('div', {}, h('h4', {}, 'Last set'), note('No interval sessions with two or more recorded sets in these weeks.'), h('a', { href: go('workouts') }, 'Workout history'))
      const body = h('div', { 'aria-live': 'polite' }), show = () => body.replaceChildren(...evidence([now()!.first, now()!.second], 'At 100%, your last set matched your first. Watts are the average across sets.', '', rows => watts(median(rows.map(v => v.watts)))))
      show()
      return h('div', {}, h('div', { class: 'progress-heading' }, h('h4', {}, 'Last set'), h('select', { 'aria-label': 'Workout to compare', change: (e: Event) => { choice.format = formats[(e.target as HTMLSelectElement).selectedIndex]!.name; show(); changed() } },
        ...formats.map(f => h('option', { selected: f === now() }, f.name)))), body)
    } }
}

/** Every other measure in the same kind of table. The chosen row opens its weeks or rides below. */
function measurePanel(all: Measured[], choice: Choices) {
  const detail = h('div', { class: 'progress-source' }), word = (v: string | (() => string)) => typeof v === 'string' ? v : v()
  const rows = all.map(m => h('button', { type: 'button', class: 'progress-effort progress-measure', click: () => { choice.measure = m.id; show() } }))
  function redraw() {
    all.forEach((m, i) => {
      const [recent, earlier, change] = m.read(), cell = (v: string) => h('span', { class: v.startsWith('no ') && 'progress-why' }, v)
      rows[i]!.setAttribute('aria-label', `${word(m.name)}, ${word(m.about)}. Recent ${recent}. Earlier ${earlier}. ${change ? `Change ${change}. ` : ''}Show details.`)
      rows[i]!.replaceChildren(h('span', {}, h('b', {}, word(m.name)), h('small', {}, word(m.about))), cell(recent), cell(earlier), change === 'new meter' ? h('span', { class: 'progress-why' }, change) : h('b', {}, change))
    })
  }
  function show() {
    const picked = all.findIndex(m => m.id === choice.measure), i = picked >= 0 ? picked : Math.max(0, all.findIndex(m => m.some))
    rows.forEach((row, j) => row.setAttribute('aria-pressed', String(i === j)))
    detail.replaceChildren(all[i]!.open())
  }
  return { redraw, show, el: h('div', { class: 'progress-measures' }, h('h3', {}, 'Endurance, repeats, and climbing'),
    h('div', { class: 'progress-effort progress-measure progress-labels', 'aria-hidden': 'true' }, h('span'), h('span', {}, 'Recent'), h('span', {}, 'Earlier'), h('span', {}, 'Change')), ...rows, detail) }
}

const HELP = [
  'Select a row to see the rides behind it. The ride filter applies to both periods. Every change is the recent value minus the earlier one, so a lower number is better for heart rate and climb time.',
  'Best power gets a change when both periods have a hard effort, which means within 5% of your best in the year up to then. Otherwise it says “no test”.',
  'The endurance rows include rides of at least 30 minutes. They leave out races, commutes, and interval workouts found by a tag or by power. Time in range needs at least 90% power coverage and uses your FTP at the time of each ride.',
  'Power after an amount of work uses rides that reach it and have complete power. You can change the amount on its page. The last set is compared between sessions with the same format and number of repeats. A value above 100% means the last set was stronger.',
  'Steady power, power after an amount of work, and the last set show the middle value of the rides. Gaps in recording, different power meters, weather, and effort can all affect the numbers. A change alone cannot tell you which training helped.',
]

export function progressDashboard() {
  const data = loaded(), { roads, rides, result } = data, today = state.source.today
  const choice = kept.get(data) ?? { indoor: null, period: 'six', seconds: 300 }
  kept.set(data, choice)
  const period = h('select', { 'aria-label': 'Time periods to compare', change: () => { choice.period = period.value as Period; draw() } },
    ...Object.entries(periodNames).map(([k, name]) => h('option', { value: k, selected: k === choice.period }, name)))
  const settings = [null, true, false] as const
  const filter = h('select', { 'aria-label': 'Rides in both periods', change: () => { choice.indoor = settings[filter.selectedIndex] ?? null; draw() } },
    ...settings.map(v => h('option', { selected: choice.indoor === v }, v === null ? 'All rides' : v ? 'Indoor rides' : 'Outdoor rides')))
  const body = h('div'), summary = h('p', { class: 'progress-legend', 'aria-live': 'polite', 'aria-atomic': 'true' })
  const heading = headed('Compare two periods', { help: HELP.map(text => h('p', {}, text)), side: h('div', { class: 'progress-controls' }, period, filter) }), title = heading.querySelector('h2')!
  function draw() {
    const hr = result?.hrRef ?? NaN
    const { recent, prior, formats } = trainingBlocks(rides, today, choice.period, choice.indoor, hr, lateWork())
    title.textContent = titles[choice.period]
    summary.replaceChildren(blockHeader(recent, 0), ...(prior.rides.length ? [blockHeader(prior, 1)] : []))
    if (!recent.rides.length && !prior.rides.length) {
      body.replaceChildren(note('No rides match these dates and filters. Try all rides or a longer period.'))
      return
    }
    if (!prior.rides.length) return body.replaceChildren(note(whenCompared(rides.filter(r => choice.indoor === null || r.indoor === choice.indoor).map(r => r.date), choice.period, today, choice.indoor)), noWait(rides) ?? '')
    const changed = () => table.redraw()
    const table = measurePanel([...enduranceMeasures(recent, prior, hr, choice, changed), lateMeasure(recent, prior), repeatMeasure(formats, choice, changed), climbMeasure(roads, choice.indoor, recent.dates, prior.dates, choice, changed)], choice)
    table.redraw(); table.show()
    body.replaceChildren(h('div', { class: 'progress-grid' }, powerPanel(recent, prior, choice), table.el))
  }
  draw()
  return h('section', { class: 'progress-dashboard' }, heading, summary, body)
}
