// Time spent on each stretch or gained against a second ride.
import { climbSections, climbSplits, sectionStats, type ClimbSection, type SectionStats } from '../calc/climb-splits.ts'
import type { Climb } from '../calc/climbs.ts'
import { h } from './dom.ts'
import type { ClimbPlace } from './draw-climb.ts'
import { bpm, clock, measure, watts } from './format.ts'
import './css/climb-splits.css'

const seconds = (v: number) => `${Math.abs(v)} ${Math.abs(v) === 1 ? 'second' : 'seconds'}`
const difference = (v: number) => v ? `${seconds(v)} ${v > 0 ? 'gained' : 'lost'}` : 'Same time'
const powerGap = (a: number, b: number) => {
  const gap = Math.round(a) - Math.round(b)
  return gap ? `${watts(Math.abs(gap))} ${gap > 0 ? 'more' : 'less'}` : 'the same power'
}

interface Options { replay?: (from: number, to: number) => void; simulated?: boolean; single?: boolean }
interface Reading { name: string; time: number; stats: SectionStats }

function measurements(readings: Reading[]) {
  const row = (label: string, values: (string | null)[], half = false) => values.some(v => v !== null) &&
    h('tr', { class: half ? 'split-half' : undefined }, h('th', { scope: 'row' }, label), ...values.map(v => h('td', {}, v ?? '—')))
  const metric = (label: string, key: keyof SectionStats) =>
    row(label, readings.map(({ stats }) => Number.isFinite(stats[key]) ? (key === 'hr' ? bpm : watts)(stats[key]) : null),
      key === 'firstHalf' || key === 'secondHalf')
  return h('table', { class: 'split-stats', 'aria-label': 'Selected section' },
    h('thead', {}, h('tr', {}, h('th', { scope: 'col' }, 'Section'), ...readings.map(r => h('th', { scope: 'col' }, r.name)))),
    h('tbody', {}, row('Time', readings.map(r => clock(r.time))),
      metric('Average power', 'watts'),
      metric('First half', 'firstHalf'),
      metric('Second half', 'secondHalf'),
      metric('Heart rate', 'hr')))
}

/** A section follows the shared cursor. Release its listener when the pair changes. */
export function splits(a: Climb, b: Climb | undefined, first: string, second: string, place: ClimbPlace, meters = a.meters, options: Options = {}): HTMLElement & { stop: () => void } {
  const other = options.single ? undefined : b
  const comparison = other ? climbSplits(a, other) : [], rows = other ? comparison : climbSections(a)
  const el = h('section', { class: 'climb-splits' }, h('h2', {}, other ? 'Time gained and lost' : 'Time by section'))
  if (!rows.length) {
    el.append(h('p', { class: 'note' }, other ? 'Both attempts need times along the climb to compare sections.' : 'This ride has no section times.'))
    return Object.assign(el, { stop: () => {} })
  }
  if (other && first === second) { first = 'First attempt'; second = 'Second attempt' }
  if (other && options.simulated && !/simulat|virtual|model/i.test(second)) second = `${second} (simulated)`
  const u = measure(), length = meters / u.per, digits = length / rows.length < 0.15 ? 2 : 1
  const at = (part: number) => (length * part).toFixed(digits)
  const range = (r: ClimbSection) => `${r.from ? at(r.from) : '0'} to ${at(r.to)} ${u.far}`
  const values = other ? comparison.map(r => options.simulated ? -r.gained : r.gained) : rows.map(r => r.first)
  const largest = Math.max(...values.map(Math.abs)), peaks = rows.filter((_, i) => Math.abs(values[i]!) === largest)
  const peak = peaks[0]!, gain = values[rows.indexOf(peak)]!
  const subject = options.simulated ? 'The virtual ride' : 'You'
  const owner = options.simulated ? 'The virtual ride’s' : 'Your'
  const lead = !other ? peaks.length === rows.length ? `Each section took ${clock(largest)}.` : `You took ${clock(largest)} from ${range(peak)}, the longest time for any section.`
    : !largest ? 'Both rides took the same time in every section.'
    : values.every(v => v === gain) ? `${subject} ${gain > 0 ? 'gained' : 'lost'} ${seconds(largest)} in each section.`
    : `${owner} biggest ${gain > 0 ? 'gain' : 'loss'} was ${seconds(largest)} from ${range(peak)}.` +
      (peaks.length === 1 ? '' : peaks.length === 2 ? ' One other section had the same gap.' : ` The gap was as large in ${peaks.length - 1} other sections.`)

  let current = -1
  const selected = h('b'), grade = h('span'), summary = h('p', { class: 'split-summary' }), table = h('div')
  const replay = options.replay && h('button', { class: 'split-replay', type: 'button', click: () => {
    const r = rows[current]
    if (r) options.replay?.(r.from, r.to)
  } }, 'Replay section')
  const shown = first
  const buttons = rows.map((r, i) => {
    const v = values[i]!, direction = v > 0 ? 'gain' : v < 0 ? 'loss' : 'level'
    const jump = () => place.set((r.from + r.to) / 2)
    const label = other && options.simulated ? `${range(r)}, ${second} ${clock(comparison[i]!.second)}, ${shown} ${clock(r.first)}, ${difference(v)}`
      : `${range(r)}, ${shown} ${clock(r.first)}` + (other ? `, ${second} ${clock(comparison[i]!.second)}, ${difference(v)}` : '')
    return h('button', {
      type: 'button', class: direction, 'aria-label': label,
      style: `--amount:${largest ? Math.abs(v) / largest * (other ? 35 : 75) : 0}%`,
      click: jump,
      keydown: (e: KeyboardEvent) => {
        const to = { ArrowLeft: i - 1, ArrowRight: i + 1, Home: 0, End: rows.length - 1 }[e.key]
        if (to === undefined) return
        e.preventDefault()
        const next = buttons[to]
        if (next) { next.focus({ preventScroll: true }); next.click() }
      }
    }, h('i'), h('b', {}, other && v ? `${v > 0 ? '+' : '−'}${Math.abs(v)}` : String(v)))
  })
  const axis = h('div', { class: 'split-axis', 'aria-hidden': 'true' },
    ...[0, .25, .5, .75, 1].map(p => h('span', {}, p ? `${at(p)} ${u.far}` : 'Start')))
  const caption = other && options.simulated ? `${second} compared with ${first}` : other ? `${shown} compared with ${second}` : first
  const units = other ? 'Seconds gained (+) or lost (−)' : 'Seconds per section'
  el.append(h('div', { class: 'split-heading' }, h('p', {}, lead), h('p', { class: 'note' }, caption)),
    h('div', { class: other ? 'split-bars' : 'split-bars single', role: 'group', 'aria-label': `${caption}, ${units}` }, ...buttons),
    axis, h('p', { class: 'note split-guide' }, `${units}. Select a section to see it on the climb.`),
    h('div', { class: 'split-details' }, h('div', {}, selected, grade), replay), summary, table)

  const stop = place.listen(share => {
    const i = Math.min(rows.length - 1, Math.floor(share * rows.length))
    if (current === i) return
    buttons[current]?.removeAttribute('aria-current')
    current = i
    buttons[i]!.setAttribute('aria-current', 'location')
    const r = rows[i]!, x = sectionStats(a, r), y = other && sectionStats(other, r, options.simulated)
    const readings = [{ name: first, time: r.first, stats: x }]
    if (y) readings.push({ name: second, time: comparison[i]!.second, stats: y })
    if (replay) {
      replay.disabled = r.first <= 0 || !!other && comparison[i]!.second <= 0
      replay.textContent = replay.disabled ? 'No section time' : 'Replay section'
    }
    selected.textContent = range(r)
    grade.textContent = Number.isFinite(x.grade) ? ` · ${x.grade.toFixed(1)}% gradient` : ''
    summary.setAttribute('aria-live', place.moving?.() ? 'off' : 'polite')
    summary.textContent = y ? (options.simulated ? 'Virtual ride · ' : '') + difference(values[i]!) + (Number.isFinite(x.watts - y.watts) ? ` · ${options.simulated ? powerGap(y.watts, x.watts) : powerGap(x.watts, y.watts)} on average` : '')
      : Number.isFinite(x.firstHalf - x.secondHalf) ? `You averaged ${powerGap(x.secondHalf, x.firstHalf)} in the second half.` : ''
    table.replaceChildren(measurements(readings))
  })
  return Object.assign(el, { stop })
}
