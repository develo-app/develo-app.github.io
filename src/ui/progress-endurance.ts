import { aggregate, byWeek, enduranceRows, MIN_PAIRS, pulseByPower, spansMeter, suggestedBand, type MeterScope, type PowerBand, type Measure } from '../calc/endurance-progress.ts'
import type { Reading, TrainingBlock } from '../calc/progress.ts'
import { day } from '../words.ts'
import { h, s } from './dom.ts'
import { bpm, hours, inUnits, temperature, watts } from './format.ts'
import { cellChange, cellValue, directionGuide, progressChange } from './progress-change.ts'
import type { Measured } from './progress-dashboard.ts'
import { go, note, plural } from './shared.ts'
import { meterOf, meterScopeOf } from './settings.ts'
import { state } from './state.ts'
import './css/endurance.css'

type Pair<T> = [T, T]
interface Point { name: string; label: string; values: Pair<number | null> }
const periodClass = (i: number) => i ? 'earlier' : 'recent'
const when = (i: number) => i ? 'Earlier' : 'Recent'
const mark = (i: number) => h('i', { class: `progress-key ${periodClass(i)}`, 'aria-hidden': 'true' })
const print = (key: Measure, n: number | null) => n === null ? 'No reading' : key === 'efficiency' ? watts(n) : n < 60 ? `${n} s` : hours(n / 60)
const link = (v: Reading['ride']) => go(`ride/${encodeURIComponent(v.id)}`)
const warmth = (v: number | null) => v === null ? 'No temperature' : temperature(inUnits(32 + v * 1.8, v))

function changeLabel(change: string | null) {
  return change && h('div', { class: 'end-delta' }, h('span', {}, 'Change'), h('b', {}, change))
}

function legend() {
  return h('div', { class: 'end-legend' }, ...[0, 1].map(i => h('span', {}, mark(i), when(i))))
}

// Text buttons and the plotted values share a column. Missing readings leave
// a break in the line. No values are interpolated between unmatched weeks.
function plot(name: string, points: Point[], unit: string, preferred: number, choose: (i: number) => void) {
  const values = points.flatMap(p => p.values).filter((v): v is number => v !== null)
  const low = Math.min(...values), high = Math.max(...values)
  const interval = unit === 'min' ? 30 : 5
  const lo = values.length && unit !== 'min' ? Math.max(0, Math.floor((low - 2) / interval) * interval) : 0
  const hi = values.length ? Math.max(lo + interval * 2, Math.ceil((high + 2) / interval) * interval) : interval
  const y = (v: number) => 94 - 88 * (v - lo) / (hi - lo)
  const grid = h('div', { class: 'end-plot', role: 'group', 'aria-label': name })
  const chart = s('svg', { viewBox: '0 0 100 100', preserveAspectRatio: 'none', 'aria-hidden': 'true' })
  const scale = h('div', { class: 'end-scale', 'aria-hidden': 'true' })
  if (values.length) for (const n of [hi, (hi + lo) / 2, lo]) {
    scale.append(h('span', { style: `top:${y(n)}%` }, String(n)))
    chart.append(s('line', { x1: 0, x2: 100, y1: y(n), y2: y(n), class: 'grid' }))
  }
  for (const j of [0, 1] as const) {
    let path = '', pen = false
    points.forEach((p, i) => {
      const v = p.values[j]
      if (v === null) { pen = false; return }
      path += `${pen ? 'L' : 'M'}${100 * (i + .5) / points.length},${y(v)}`
      pen = true
    })
    chart.append(s('path', { d: path, class: periodClass(j) }))
  }
  const buttons = points.map((p, i) => {
    const spoken = p.values.map((v, j) => `${when(j)} ${v === null ? 'no estimate' : Math.round(v) + ' ' + unit}`).join('. ')
    return h('button', { type: 'button', 'aria-label': `${p.name}. ${spoken}.`, title: `${p.name} · ${spoken}`,
      click: () => select(i), keydown: (e: KeyboardEvent) => {
        if (e.key !== 'ArrowRight' && e.key !== 'ArrowLeft') return
        e.preventDefault()
        const next = Math.max(0, Math.min(points.length - 1, i + (e.key === 'ArrowRight' ? 1 : -1)))
        buttons[next]!.focus({ preventScroll: true }); select(next)
      } },
      h('span', { class: 'end-column' }, ...p.values.map((v, j) => v !== null && h('i', { class: periodClass(j), style: `top:${y(v)}%` }))),
      h('b', {}, p.label))
  })
  function select(i: number) {
    buttons.forEach((b, j) => b.setAttribute('aria-pressed', String(i === j)))
    choose(i)
  }
  grid.append(scale, h('div', { class: 'end-grid' }, chart, ...buttons))
  select(preferred)
  return grid
}

const metrics = { efficiency: 'Power at a steady heart rate', time: 'Time in endurance range', continuous: 'Longest steady stretch' }
export interface EnduranceChoice { band?: number; matchTemperature?: boolean }

interface Meter { date?: string; scope: MeterScope }
const meterName = (scope: MeterScope) => scope === 'all' ? 'power meter' : `${scope} power meter`

/** The weeks behind one endurance measure. Its totals are in the table above. */
function weekly(blocks: Pair<TrainingBlock>, hr: number, metric: Measure, meter: Meter) {
  const power = metric === 'efficiency'
  const rows = blocks.map(b => enduranceRows(b)[metric])
  const weeks = blocks.map((b, i) => byWeek(rows[i]!, b.dates, metric))
  const mixed = power && spansMeter(rows.flat(), meter.date, meter.scope)
  const brief = power ? Number.isFinite(hr) ? `Each ride counts once. The value is its median power over steady three-minute stretches within 3 bpm of ${bpm(hr)}.` :
    'More steady riding with heart rate is needed to choose a reference.' : metric === 'time' ?
    'Time at 55% to under 75% of your FTP at the time of each ride, measured in 30-second averages.' :
    'Median duration at 55% to under 75% of your FTP. A gap breaks the stretch.'
  const details = h('div', { class: 'end-inspect', 'aria-live': 'polite' })
  const points = weeks[0]!.map((_, i): Point => ({
    name: `Week ${i + 1}`, label: String(i + 1), values: weeks.map(v => {
      const x = v[i]!.value
      return x === null || power ? x : x / 60
    }) as Point['values'],
  }))
  function show(i: number) {
    const sides = weeks.map(w => w[i]!), count = sides.reduce((n, side) => n + side.entries.length, 0)
    const weekChange = mixed && spansMeter(sides.flatMap(v => v.entries), meter.date, meter.scope) ? null : progressChange(metric, sides[0]!.value, sides[1]!.value)
    details.replaceChildren(h('div', { class: 'end-days' }, ...sides.map((v, j) => h('div', {},
      h('span', {}, mark(j), day(v.from), ' to ', day(v.to)), h('b', {}, print(metric, v.value)))), changeLabel(weekChange)),
      ...(count ? [h('details', {}, h('summary', {}, `View ${plural(count, 'ride')} from week ${i + 1}`),
        ...sides.flatMap((v, j) => v.entries.map(r => h('a', { href: link(r.ride) },
          h('span', {}, mark(j), day(r.ride.date, true), ' · ', r.ride.name), h('b', {}, print(metric, r.value))))))] : [note('No eligible rides this week.')]))
  }
  const last = points.findLastIndex(p => p.values.every(v => v !== null))
  const selected = last < 0 ? Math.max(0, points.findLastIndex(p => p.values.some(v => v !== null))) : last
  const chart = plot(metrics[metric], points, power ? 'W' : 'min', selected, show)
  const split = h('details', { class: 'end-split' }, h('summary', {}, 'Indoors and outdoors'),
    ...[true, false].map(indoor => h('div', {}, h('b', {}, indoor ? 'Indoors' : 'Outdoors'), ...rows.map((v, j) => {
      const subset = v.filter(x => x.ride.indoor === indoor)
      return h('span', {}, mark(j), print(metric, aggregate(subset, metric)), ' · ', plural(subset.length, 'ride'))
    }))))
  const message = mixed ? h('p', { class: 'end-meter' },
    h('strong', {}, `Your ${meterName(meter.scope)} changed on ${day(meter.date!, true)}.`),
    ' The difference in recorded watts may partly reflect the change in equipment.') : null
  return h('div', {}, h('h4', {}, power && Number.isFinite(hr) ? `Power at ${bpm(hr)} by week` : `${metrics[metric]} by week`), message, note(`${mixed ? brief : `${brief} ${directionGuide[metric]}`} ${plural(rows[0]!.length, 'recent ride')} and ${rows[1]!.length} earlier.`),
    ...(rows.some(v => v.length) ? [h('div', { class: 'end-caption' }, power ? 'Watts' : 'Minutes'), chart, details] : [note('No matching readings for these dates. Try a longer period.')]),
    blocks.some(b => b.rides.some(r => r.indoor)) && blocks.some(b => b.rides.some(r => !r.indoor)) && split)
}

function pulseChart(bands: PowerBand[]) {
  const values = bands.flatMap(b => b.recent && b.prior ? [b.recent.hr, b.prior.hr] : [])
  const x = (i: number) => 100 * i / Math.max(1, bands.length - 1)
  const lo = values.length ? 5 * Math.floor((Math.min(...values) - 3) / 5) : 0
  const hi = values.length ? Math.max(lo + 15, 5 * Math.ceil((Math.max(...values) + 3) / 5)) : 15
  const y = (v: number) => 94 - 88 * (v - lo) / (hi - lo)
  const svg = s('svg', { viewBox: '0 0 100 100', preserveAspectRatio: 'none', 'aria-hidden': 'true' })
  const scale = h('div', { class: 'end-scale' })
  if (values.length) for (const v of [lo, (lo + hi) / 2, hi]) {
    scale.append(h('span', { style: `top:${y(v)}%` }, String(v)))
    svg.append(s('line', { x1: 0, x2: 100, y1: y(v), y2: y(v), class: 'grid' }))
  }
  const cursor = h('div', { class: 'end-cursor' })
  const chart = h('div', { class: 'end-curve' }, svg, cursor)
  for (const key of ['recent', 'prior'] as const) {
    let path = '', pen = false
    const css = key === 'recent' ? 'recent' : 'earlier'
    bands.forEach((band, i) => {
      const p = band[key]
      if (!p) { pen = false; return }
      path += `${pen ? 'L' : 'M'}${x(i)},${y(p.hr)}`
      if (!pen && !bands[i + 1]?.[key]) chart.append(h('i', { class: css, style: `left:${x(i)}%;top:${y(p.hr)}%` }))
      pen = true
    })
    svg.append(s('path', { d: path, class: css }))
  }
  const focus = (i: number) => {
    const b = bands[i]!
    cursor.style.left = x(i) + '%'
    cursor.replaceChildren(...[b.recent, b.prior].flatMap((p, j) => p ? [h('i', { class: periodClass(j), style: `top:${y(p.hr)}%` })] : []))
  }
  return { el: h('div', { class: 'end-plot pulse-plot' }, scale, chart), chart, focus }
}

function pairCount(pairs: PowerBand['pairs']) {
  const indoor = pairs.filter(p => p.recent.ride.indoor).length
  const setting = !pairs.length ? 'matched' : !indoor ? 'outdoor' : indoor === pairs.length ? 'indoor' : 'matched'
  return plural(pairs.length, `${setting} pair`)
}

function pulsePanel(blocks: Pair<TrainingBlock>, choice: EnduranceChoice, meter: Meter, changed: () => void) {
  const { source } = state
  const wrap = h('div')
  const date = meter.date && day(meter.date, true)
  const distance = temperature(inUnits(9, 5))
  const strict = h('input', { type: 'checkbox', checked: choice.matchTemperature === true, change: () => {
    choice.matchTemperature = strict.checked; draw(); changed()
  } })
  function draw() {
    const bands = pulseByPower(blocks[0], blocks[1], source.ftp, meter.date, strict.checked, meter.scope)
    if (!bands.length) return wrap.replaceChildren(note('Set your FTP to choose an endurance range.'))
    const start = bands[0]!.w, end = bands.at(-1)!.w, best = bands[suggestedBand(bands)]!, home = best.w
    if (!best.recent) {
      const blocked = bands.some(b => b.pairs.length + b.meterLoss >= MIN_PAIRS)
      const temperatureLimited = bands.some(b => b.pairs.length + b.temperatureLoss >= MIN_PAIRS)
      const reason = blocked ? `Your ${meterName(meter.scope)} changed on ${date}. Develo excludes pairs that span the change${meter.scope === 'all' ? '' : ' for ' + meter.scope + ' rides'}.`
        : best.pairs.length ? `The largest number of matches was ${pairCount(best.pairs)} at ${watts(home)}.`
        : 'Each pair needs one day from each period within 3 W, both indoors or both outdoors.'
      const next = temperatureLimited ? 'Turn off temperature matching to see a comparison.' : blocked
        ? 'Choose two periods before the change or two periods after it.' : 'Try a longer period or include all rides.'
      return wrap.replaceChildren(h('div', { class: 'end-gap', role: 'status' },
        h('strong', {}, `No power range has ${MIN_PAIRS} matched pairs.`), h('p', {}, reason), h('p', {}, next)))
    }
    const range = h('input', { type: 'range', min: start, max: end, step: 1, 'aria-label': 'Center of endurance power range',
      input: () => { choice.band = range.valueAsNumber; update(); changed() } })
    const target = h('output'), value = h('div', { class: 'end-result', 'aria-live': 'polite' })
    const reset = h('button', { type: 'button', class: 'end-reset', click: () => { choice.band = undefined; update(); changed(); range.focus({ preventScroll: true }) } })
    const { el, chart, focus } = pulseChart(bands)
    function update() {
      const w = Math.max(start, Math.min(end, choice.band ?? home))
      const b = bands[w - start]!, { recent, prior, pairs } = b
      focus(w - start)
      reset.disabled = w === home
      reset.textContent = `${w === home ? 'Suggested' : 'Show ' + watts(home)} · ${plural(best.pairs.length, 'pair')}`
      const window = `${w - 5} to under ${watts(w + 5)}`
      range.value = String(w)
      range.setAttribute('aria-valuetext', `${watts(w)}, ${plural(pairs.length, 'matched pair')}`)
      target.replaceChildren(h('b', {}, watts(w)), h('span', {}, window))
      const counts = `${b.days[0]} recent and ${b.days[1]} earlier days in range`
      const list = pairs.length ? h('details', { open: !!value.querySelector('details[open]') }, h('summary', {}, `View ${pairCount(pairs)} · ${counts}`), ...pairs.map(({ recent: a, prior: z }) =>
        h('div', { class: 'end-days' }, ...[a, z].map((p, i) =>
          h('a', { href: link(p.ride) }, h('span', {}, mark(i), day(p.ride.date, true)),
            h('b', {}, `${watts(p.w)} · ${bpm(p.hr)}`), h('small', {}, p.ride.indoor ? 'Indoors' : 'Outdoors', ' · ', warmth(Number.isFinite(p.temp) ? p.temp : null))))))) : note(counts)
      const reasons = []
      if (b.meterLoss) {
        const kind = meter.scope === 'all' ? 'pair' : `${meter.scope} pair`
        reasons.push(`The ${date} meter change rules out ${plural(b.meterLoss, kind)}.`)
      }
      if (b.temperatureLoss) reasons.push(`Turning off temperature matching would add ${plural(b.temperatureLoss, 'pair')}.`)
      if (!reasons.length && !recent) reasons.push('Each pair needs two days within 3 W, both indoors or both outdoors.')
      const why = reasons.length ? [note(reasons.join(' '))] : []
      if (!recent || !prior) {
        value.replaceChildren(h('strong', {}, `${pairCount(pairs)} at ${watts(w)}. You need ${MIN_PAIRS} pairs to compare heart rates.`), ...why, list)
        return
      }
      const change = progressChange('pulse', recent.hr, prior.hr)
      const lower = recent.hr < prior.hr
      const count = pairs.filter(p => lower ? p.recent.hr < p.prior.hr : p.recent.hr > p.prior.hr).length
      const text = recent.hr.toFixed(1) === prior.hr.toFixed(1) ? 'Both periods averaged the same heart rate to the nearest 0.1 bpm.'
        : `Heart rate was ${lower ? 'lower' : 'higher'} in ${count === pairs.length ? 'all' : count + ' of'} ${pairCount(pairs)}.`
      const mismatch = recent.temp !== null && prior.temp !== null && Math.abs(recent.temp - prior.temp) > 5
      const figures = h('div', { class: 'end-values' }, ...[recent, prior].map((p, j) => h('div', {},
        h('span', {}, mark(j), when(j)), h('b', {}, `${p.hr.toFixed(1)} bpm`), h('small', {}, `${p.watts.toFixed(1)} W · ${warmth(p.temp)}`))), changeLabel(change))
      value.replaceChildren(figures, h('p', {}, text, mismatch && ' Temperatures differed by more than ' + distance + '.'), ...why, list)
    }
    const slide = (e: PointerEvent) => {
      const rect = chart.getBoundingClientRect()
      choice.band = Math.min(end, Math.max(start, Math.round(start + (end - start) * (e.clientX - rect.left) / rect.width)))
      update(); changed()
    }
    chart.addEventListener('pointerdown', e => { chart.setPointerCapture(e.pointerId); slide(e) })
    chart.addEventListener('pointermove', e => { if (chart.hasPointerCapture(e.pointerId)) slide(e) })
    update()
    wrap.replaceChildren(note(`Each pair compares a recent day with an earlier day within 3 W. Gaps mean fewer than three pairs matched. ${directionGuide.pulse}`),
      h('div', { class: 'end-adjust' }, target, reset), el,
      h('div', { class: 'end-slider' }, range, h('span', {}, watts(start)), h('span', {}, watts(end))), value)
  }
  draw()
  return h('div', { class: 'pulse-panel' }, h('div', { class: 'progress-heading' }, h('h4', {}, 'Heart rate by power'), legend()),
    wrap, h('label', { class: 'end-match' }, strict, `Match temperatures within ${distance}`),
    h('details', { class: 'end-method' }, h('summary', {}, 'How the rides match'),
      h('p', {}, `Both blocks use the same 10 W window. The slider stays within 55% to under 75% of your current FTP of ${watts(source.ftp)}. The suggested wattage favors windows with six or more pairs. Ties go to the window closest to the center of the range. If no window has six pairs, it uses the largest number available. You need at least three pairs.`),
      h('p', {}, 'Each ride contributes the median power and heart rate of its steady three-minute stretches in the window. Each date contributes one ride. Partners must be within 3 W and both indoors or both outdoors. Each point averages the matched days.'),
      date && h('p', {}, `Your ${meterName(meter.scope)} changed on ${date}. Pairs across that date are left out${meter.scope === 'all' ? '' : ' for ' + meter.scope + ' rides'}. `, h('a', { href: go('settings') }, 'Meter settings')),
      h('p', {}, 'Temperature matching requires readings on both rides. Without it, heat can differ between periods. In a study of 10 trained men cycling at a steady power, heart rate rose 11% between minutes 15 and 45 in the heat and 2% in cool air. Neighboring points share rides, and the mix can change across watts. Treat the difference as a description of those rides.'),
      h('a', { href: 'https://pubmed.ncbi.nlm.nih.gov/18461000/', target: '_blank', rel: 'noopener noreferrer' }, 'Effect of ambient temperature on cardiovascular drift and maximal oxygen uptake')))
}

/** The endurance rows of the comparison. Each one opens the weeks or the matched days behind it. */
export function enduranceMeasures(recent: TrainingBlock, prior: TrainingBlock, hr: number, choice: EnduranceChoice, changed: () => void): Measured[] {
  const blocks: Pair<TrainingBlock> = [recent, prior]
  const { id, meterFound, archive, ftp } = state.source
  const meter = { date: meterOf(id, meterFound), scope: meterScopeOf(id, meterFound, archive?.meterScope) }
  const data = blocks.map(enduranceRows)
  const row = (metric: Measure, name: string, about: string): Measured => {
    const [a, b] = data.map(d => aggregate(d[metric], metric)) as Pair<number | null>, mixed = metric === 'efficiency' && spansMeter(data.flatMap(d => d[metric]), meter.date, meter.scope)
    return { id: metric, name, about, some: a !== null || b !== null, read: () => [cellValue(metric, a), cellValue(metric, b), mixed ? 'new meter' : cellChange(metric, a, b)], open: () => weekly(blocks, hr, metric, meter) }
  }
  const band = () => {
    const bands = pulseByPower(blocks[0], blocks[1], ftp, meter.date, choice.matchTemperature === true, meter.scope); if (!bands.length) return null
    const start = bands[0]!.w, w = Math.max(start, Math.min(bands.at(-1)!.w, choice.band ?? bands[suggestedBand(bands)]!.w)); return bands[w - start]!
  }
  const pulse: Measured = { id: 'pulse', name: () => { const b = band(); return b?.recent || choice.band ? `Heart rate at ${watts(b!.w)}` : 'Heart rate at the same power' }, about: 'bpm on matched days', some: !!band()?.recent,
    read: () => { const b = band(), x = b?.recent?.hr ?? null, y = b?.prior?.hr ?? null; return [cellValue('pulse', x), cellValue('pulse', y), cellChange('pulse', x, y)] }, open: () => pulsePanel(blocks, choice, meter, changed) }
  return [row('efficiency', Number.isFinite(hr) ? `Power at ${bpm(hr)}` : 'Power at a steady heart rate', 'on steady rides'), pulse, row('time', 'Time in endurance range', '55% to 75% of FTP'), row('continuous', 'Longest steady stretch', 'in that range, on a typical ride')]
}
