// One ride in pictures: from start to finish, time by effort, and its place among similar rides.
import { binAverage, type Averages } from '../calc/effort-average.ts'
import type { Facts, Trace } from '../calc/facts.ts'
import { FINE, LINES, readLine, sharesOf, unpack, type Line } from '../calc/lines.ts'
import { average } from '../calc/stats.ts'
import type { Block } from '../calc/workouts.ts'
import { h, s } from './dom.ts'
import { shade } from './draw-climb.ts'
import type { Kind } from './draw.ts'
import { bpm, clock, fromFahrenheit, fromFeet, fromMph, height, heightOfFeet, hours, inUnits, measure, speed, temperature, toFeet, watts } from './format.ts'
import { averageBand, type Selection } from './effort-average.ts'
import { ridePlay } from './ride-play.ts'
import { rideLines, saveRideLines } from './settings.ts'
import { AXIS, timeAxis } from './time-axis.ts'

const num = (v: number | null | undefined) => v === null || v === undefined ? NaN : v   // JSON keeps missing values as null
const tickStep = (most: number, steps: number[], lines: number) => steps.find(k => most / k <= lines) ?? steps.at(-1)! * 2

/** The pacing panel and the chart share the same selection. */
export interface RideControl {
  select?: (stretch?: Stretch) => void
  changed?: (stretch: Stretch | undefined, zoomed: boolean) => void
  band?: [number, number]
  setBand?: (band?: [number, number]) => void
  /** What the chart shows: a moment in seconds of riding, or none, the selected part, and whether the replay is running. */
  moment?: (second: number | null, part: { start: number; secs: number } | null, moving: boolean) => void
}
/** An interval, climb or a selected part of the recording. */
export interface Stretch { kind: 'block' | 'climb' | 'best'; name: string; start: number; secs: number; watts: number; hr: number; /** Prior work for the profile comparison. */ workKj?: number; /** Meters gained. */ gain?: number; /** Average steepness in percent. */ grade?: number; /** What its power is, when that is not the plain average. */ label?: string }

export const blockStretches = (blocks: Block[], sets: boolean): Stretch[] => blocks.map((b, i) => ({ kind: 'block', name: `${sets ? 'Set' : 'Interval'} ${i + 1}`, start: b.start, secs: b.secs, watts: b.w, hr: NaN, ...(b.reps > 1 ? { label: 'power, hard parts only' } : {}) }))

/**
 * The points of the power line. With about 4 pixels for each, a long ride stays readable, and `peaks` and `lows` give the highest and lowest 5 seconds behind each point.
 * `fit` is the number of 5-second values to a pixel. A ride with `brief` intervals is drawn 5 seconds at a time for as long as there is any room, so that its rests stay rests.
 */
export function powerPoints(fine: number[], fit: number, brief: boolean) {
  const join = brief && fit <= 2.4 ? 1 : Math.max(1, Math.round(fit * 4)), groups = Array.from({ length: Math.ceil(fine.length / join) }, (_, i) => fine.slice(i * join, (i + 1) * join).filter(Number.isFinite))
  return { join, power: groups.map(average), peaks: groups.map(g => g.length ? Math.max(...g) : NaN), lows: groups.map(g => g.length ? Math.min(...g) : NaN) }
}

interface Look { button: string; /** Over its panel. */ title: string; name: string; text: (v: number) => string; /** The least range to show, so small changes stay small. */ range: number; steps: number[]; zero?: boolean; /** From the stored value to the rider's units. */ from?: (v: number) => number }
const looks = (): Record<Line, Look> => ({
  cadence: { button: 'Cadence', title: 'Cadence while pedaling, rpm', name: 'cadence while pedaling', text: v => `${Math.round(v)} rpm`, range: 30, steps: [10, 20, 30, 50] },
  speed: { button: 'Speed', title: `Speed, ${measure().speed}`, name: 'speed', text: speed, range: inUnits(15, 25), steps: inUnits([5, 10, 20], [10, 20, 50]), zero: true, from: fromMph },
  steepness: { button: 'Gradient', title: 'Gradient, percent', name: 'gradient', text: v => `${(Math.abs(v) < 0.05 ? 0 : v).toFixed(1).replace('-', '−')}%`, range: 6, steps: [2, 5, 10, 20], zero: true },
  temperature: { button: 'Temperature', title: `Temperature at the device, ${measure().warmth}`, name: 'temperature at the device', text: temperature, range: inUnits(12, 7), steps: inUnits([5, 10, 20], [2, 5, 10]), from: fromFahrenheit },
  breathing: { button: 'Breathing', title: 'Breathing, breaths a minute', name: 'breaths a minute', text: v => String(Math.round(v)), range: 12, steps: [5, 10, 20] },
})
/** The range of a panel. Rare extremes run along its edge and do not flatten the rest. */
function rangeOf(y: number[], look: Look): [number, number] {
  const v = y.filter(Number.isFinite).sort((a, b) => a - b), at = (p: number) => v[Math.round(p * (v.length - 1))]!; const room = (at(0.99) - at(0.01)) / 2; let lo = Math.max(at(0), at(0.01) - room), hi = Math.min(at(1), at(0.99) + room)
  if (look.zero) { lo = Math.min(lo, 0); hi = Math.max(hi, 0) }
  const pad = (hi - lo) * 0.06, more = Math.max(0, look.range - (hi - lo)) / 2; return look.zero && lo === 0 ? [0, Math.max(hi + pad, look.range)] : [lo - Math.max(pad, more), hi + Math.max(pad, more)]
}

/** The shortest part that can be selected, in seconds. A shorter drag is taken for a slip of the hand. */
const LEAST = 10
/** Power over the shape of the land, with heart rate below, on one time axis. The rider can add more lines, each in a panel of its own. */
export function rideChart(t: Trace, secs: number, width: number, blocks: Block[] = [], o: { review?: RideControl; stretches?: Stretch[]; ftp?: number; /** The readings are not one second apart, so no times are written. */ untimed?: boolean; /** The averages of the whole ride, from every second. */ whole?: { watts: number; hr: number } } = {}): HTMLElement {
  const LOOKS = looks(), extras = new Map(LINES.flatMap(k => { const y = readLine(t.more, k), from = LOOKS[k].from; return y ? [[k, from ? y.map(from) : y] as const] : [] })), box = h('div', { class: 'chart ride-chart' })
  let held: { start: number; secs: number; stretch?: Stretch } | null = null
  const adds = h('div', { class: 'ride-chips ride-adds', role: 'group', 'aria-label': 'Add to the chart' }, h('span', {}, 'Add to the chart'), ...[...extras.keys()].map(k => { const b: HTMLElement = h('button', { type: 'button', 'aria-pressed': String(rideLines().includes(k)), click: () => { const on = !rideLines().includes(k); if (!saveRideLines(on ? [...rideLines(), k] : rideLines().filter(v => v !== k))) chosen = on ? [...chosen, k] : chosen.filter(v => v !== k); else chosen = rideLines(); b.setAttribute('aria-pressed', String(on)); draw(); b.focus({ preventScroll: true }) } }, h('i', { class: `ride-swatch ${k}` }), LOOKS[k].button); return b }))
  let chosen = rideLines(), view: { start: number; secs: number } | null = null
  // Power comes every 5 seconds. Files from before that have only the coarser steps.
  const fine = t.fine ? unpack(t.fine) : t.watts.map(num), every5 = t.fine ? FINE : t.step
  // Short repeats need more than a value every 5 seconds to look as they were ridden: here it is the average of the 5 seconds around every second.
  const raw = t.sharp ? unpack(t.sharp) : null, sharp = raw?.map((_, i) => average(raw.slice(Math.max(0, i - 2), i + 3).filter(Number.isFinite)))
  const stretches = o.stretches ?? blockStretches(blocks, false)
  const hr = t.hr.map(v => num(v) > 30 ? num(v) : NaN)
  const powerMean = binAverage(raw ?? fine, raw ? 1 : every5), hrMean = binAverage(hr, t.step, 0, 1)
  const known = o.whole ? [...stretches, o.whole] : stretches
  // A one-second peak or saved effort can be higher than the smoothed curve.
  const peak = (top: number, v: number) => Number.isFinite(v) ? Math.max(top, v) : top
  const ceiling = known.reduce((v, k) => peak(v, k.watts), (raw ?? fine).reduce(peak, 50))
  let measured: Selection | undefined
  function read(start: number, end: number): Averages {
    const seconds = end - start
    if (!(seconds > 0)) return { seconds: 0 }
    // A saved best effort or whole ride has a more precise average. The hard
    // parts of a set exclude recovery and must not stand in for the full set.
    const matches = (k: Stretch) => k.start === start && k.secs === seconds
    const k = held?.stretch && matches(held.stretch) ? held.stretch : stretches.find(matches)
    const exact = start === 0 && end === secs && o.whole ? o.whole : k
    const power = exact && (exact !== k || !k.label) && exact.watts >= 0 && Number.isFinite(exact.watts)
      ? { value: exact.watts, seconds } : powerMean(start, end)
    const pulse = exact && exact.hr > 0 && Number.isFinite(exact.hr)
      ? { value: exact.hr, seconds } : hrMean(start, end)
    return { seconds, power, pulse }
  }

  function draw() {
    const n = t.watts.length, narrow = width < 520, m = { l: 44, r: 10 }, v0 = view?.start ?? 0, span = view?.secs ?? secs, v1 = v0 + span, wide = width - m.l - m.r, X = (sec: number) => m.l + Math.min(span, Math.max(0, sec - v0)) / span * wide, seen = (i: number, size: number) => (i + 0.5) * size >= v0 && (i + 0.5) * size <= v1
    const brief = blocks.some(b => b.reps > 1 || b.secs <= 90) || stretches.some(k => k.kind === 'block' && (k.label || k.secs <= 90)), { join, power, peaks, lows } = sharp ? { join: 1, power: sharp, peaks: sharp, lows: sharp } : powerPoints(fine, span / every5 / wide, brief), grid = sharp ? 1 : every5 * join, gn = power.length
    const feet = t.feet.map(num)
    const hasHr = hr.some(Number.isFinite), hasFeet = feet.some(Number.isFinite), marked = stretches.filter(k => k.kind !== 'best'), hasPower = fine.some(Number.isFinite), rows = (['block', 'climb'] as const).filter(k => marked.some(v => v.kind === k))
    const top = 24 + rows.length * 20, P = hasPower ? narrow ? 210 : o.review ? 235 : 340 : narrow ? 160 : 260, base = top + (hasPower || hasFeet ? P : 0), hrTop = base + 34, HR = hasHr ? narrow ? 80 : o.review ? 96 : 130 : 0, under = hasHr ? hrTop + HR : base, E = narrow ? 56 : o.review ? 68 : 88
    // The added lines, each in its own low panel under the others.
    const added = [...extras].filter(([k]) => chosen.includes(k)).map(([k, y], i) => { const floor = under + (i + 1) * (E + 38), [lo, hi] = rangeOf(y, LOOKS[k]); return { k, y, look: LOOKS[k], floor, lo, hi, Y: (v: number) => floor - (Math.min(hi, Math.max(lo, v)) - lo) / (hi - lo) * E, value: s('text', { x: width - m.r, y: floor - E - 11, class: 'ride-name', 'text-anchor': 'end' }), dot: s('circle', { r: 4.5, class: `ride-on ${k}`, visibility: 'hidden' }) } }), end = under + added.length * (E + 38), H = end + 24
    const svg = s('svg', { viewBox: `0 0 ${width} ${H}`, width, height: H, tabindex: 0, role: 'group', class: 'ride-trace', 'aria-label': `${[hasPower && 'Power', hasHr && 'heart rate', hasFeet && 'elevation', ...added.map(p => p.look.button.toLowerCase())].filter(Boolean).join(', ')} through the ride. The arrow keys move through the ride, and Shift with the arrow keys selects a part of it. Enter zooms in on the part, and Escape shows the whole ride again.` })
    const path = (y: number[], Y: (v: number) => number, size = t.step) => { let d = '', pen = false; y.forEach((v, i) => { if (!Number.isFinite(v) || !seen(i, size)) { pen = false; return } d += `${pen ? 'L' : 'M'}${X((i + 0.5) * size).toFixed(1)},${Y(v).toFixed(1)}`; pen = true }); return d }
    const area = (y: number[], Y: (v: number) => number, floor: number, a = 0, b = n - 1) => { const p = y.map((v, i) => [i, v] as const).filter(([i, v]) => i >= a && i <= b && Number.isFinite(v) && seen(i, t.step)); return p.length < 2 ? '' : `${X((p[0]![0] + 0.5) * t.step).toFixed(1)},${floor} ${p.map(([i, v]) => `${X((i + 0.5) * t.step).toFixed(1)},${Y(v).toFixed(1)}`).join(' ')} ${X((p.at(-1)![0] + 0.5) * t.step).toFixed(1)},${floor}` }

    // The land fills the lower part of the power panel. Flat rides stay flat: 200 feet (61 m) is the least height shown.
    const high = hasFeet ? Math.max(...feet.filter(Number.isFinite)) : 0, recorded = t.high ?? high, low = hasFeet ? Math.min(...feet.filter(Number.isFinite)) : 0, F = (v: number) => base - 6 - (v - low) / Math.max(200, high - low) * (P - 10) * (hasPower ? 0.5 : 0.9)
    for (const k of marked) if (k.start < v1 && k.start + k.secs > v0) svg.append(s('rect', { x: X(k.start), width: Math.max(2, X(k.start + k.secs) - X(k.start)), y: top, height: end - top, class: `ride-band ${k.kind}` }))
    const most = Math.max(ceiling, (o.ftp ?? 0) * 1.05), step = tickStep(most, [50, 100, 200, 250, 500], 5), W = (v: number) => base - v / (most * 1.04) * P
    // The band goes behind the land, so the steepness colors stay plain.
    if (hasPower && join > 1) { const at = power.flatMap((v, i) => Number.isFinite(v) && seen(i, grid) ? [i] : []), place = (i: number, v: number) => `${X((i + 0.5) * grid).toFixed(1)},${W(v).toFixed(1)}`; svg.append(s('polygon', { points: [...at.map(i => place(i, peaks[i]!)), ...at.reverse().map(i => place(i, lows[i]!))].join(' '), class: 'ride-power-band' })) }
    if (hasFeet) {
      svg.append(s('polygon', { points: area(feet, F, base), class: 'ride-land' }))
      for (const k of marked) if (k.kind === 'climb') svg.append(s('polygon', { points: area(feet, F, base, Math.max(0, Math.round(k.start / t.step - 0.5)), Math.min(n - 1, Math.round((k.start + k.secs) / t.step - 0.5))), class: `ride-climb ${shade(k.grade ?? 0)}` }))
    }
    if (hasPower && o.review) {
      const target = s('rect', { x: m.l, width: wide, class: 'ride-target' })
      svg.append(target)
      const control = o.review
      control.setBand = band => {
        control.band = band
        const y = band ? Math.max(top, W(band[1])) : base
        target.setAttribute('y', String(y))
        target.setAttribute('height', String(band ? Math.max(0, W(band[0]) - y) : 0))
      }
      control.setBand(control.band)
    }
    if (hasPower) {
      for (let v = 0; v <= most; v += step) svg.append(s('line', { x1: m.l, x2: width - m.r, y1: W(v), y2: W(v), class: 'grid' }), s('text', { x: m.l - 8, y: W(v) + 4, class: 'tick', 'text-anchor': 'end' }, String(v)))
      if (o.ftp) svg.append(s('line', { x1: m.l, x2: width - m.r, y1: W(o.ftp), y2: W(o.ftp), class: 'ride-ftp' }))
      const line = path(power, W, grid)
      svg.append(s('path', { d: line, class: 'ride-case' }), s('path', { d: line, class: `ride-power-line${(sharp ? span / wide < 0.8 : span / grid / wide < 0.35) ? '' : ' thin'}` }))
      svg.append(s('text', { x: 0, y: 13, class: 'ride-name power' }, 'Power, watts'))
      if (o.ftp) svg.append(s('text', { x: width - m.r, y: 13, class: 'ride-label', 'text-anchor': 'end' }, `FTP, ${Math.round(o.ftp)} W`), s('line', { x1: width - m.r - 138, x2: width - m.r - 110, y1: 9, y2: 9, class: 'ride-ftp' }))
    } else if (hasFeet) {
      const foot = fromFeet(low), tall = fromFeet(Math.max(200, high - low)), every = inUnits([50, 100, 200, 250, 500, 1000, 2000], [20, 50, 100, 200, 250, 500]).find(k => tall / k <= 5) ?? inUnits(5000, 1000); for (let v = Math.ceil(foot / every) * every; v <= foot + tall; v += every) svg.append(s('line', { x1: m.l, x2: width - m.r, y1: F(toFeet(v)), y2: F(toFeet(v)), class: 'grid' }), s('text', { x: m.l - 8, y: F(toFeet(v)) + 4, class: 'tick', 'text-anchor': 'end' }, v.toLocaleString('en-US')))
      svg.append(s('path', { d: path(feet, F), class: 'ride-ridge' }), s('text', { x: 0, y: 13, class: 'ride-name' }, `Elevation, ${measure().upLong}`))
    }
    if (hasFeet && hasPower && seen(feet.indexOf(high), t.step)) { const i = feet.indexOf(high), x = X((i + 0.5) * t.step); svg.append(s('text', { x: Math.min(Math.max(x, m.l + 30), width - m.r - 30), y: Math.min(F(high) + 16, base - 6), class: 'ride-label', 'text-anchor': 'middle' }, heightOfFeet(recorded))) }
    const beats = hr.filter(Number.isFinite).concat(known.map(k => k.hr).filter(v => v > 0 && Number.isFinite(v))), hi = Math.max(...beats), lo = Math.min(...beats), b0 = Math.floor(Math.min(lo, hi - 30) / 10) * 10, b1 = Math.ceil(hi / 10) * 10, B = (v: number) => under - (v - b0) / (b1 - b0) * HR
    if (hasHr) {
            const every = tickStep(b1 - b0, [10, 20, 25, 50], 4); for (let v = Math.ceil(b0 / every) * every; v <= b1; v += every) svg.append(s('line', { x1: m.l, x2: width - m.r, y1: B(v), y2: B(v), class: 'grid' }), s('text', { x: m.l - 8, y: B(v) + 4, class: 'tick', 'text-anchor': 'end' }, String(v)))
      svg.append(s('polygon', { points: area(hr, B, under), class: 'ride-hr-fill' }), s('path', { d: path(hr, B), class: 'ride-hr-line' }))
    }
    for (const p of added) {
      const every = tickStep(p.hi - p.lo, p.look.steps, narrow ? 2.5 : 4)
      for (let v = Math.ceil(p.lo / every) * every; v <= p.hi; v += every) svg.append(s('line', { x1: m.l, x2: width - m.r, y1: p.Y(v), y2: p.Y(v), class: v === 0 && p.lo < 0 ? 'ride-level' : 'grid' }), s('text', { x: m.l - 8, y: p.Y(v) + 4, class: 'tick', 'text-anchor': 'end' }, String(v).replace('-', '−')))
      // A value between two gaps is still shown, as a short mark.
      svg.append(s('path', { d: path(p.y, p.Y).replace(/M([\d.]+),([\d.-]+)(?=M|$)/g, 'M$1,$2h1.5'), class: `ride-extra ${p.k}` }))
    }
    // Names are written out when all of them fit. Otherwise every label is a number, and the buttons below give the names.
    rows.forEach((kind, row) => {
      const all = marked.filter(k => k.kind === kind && k.start < v1 && k.start + k.secs > v0).sort((a, b) => a.start - b.start), order = marked.filter(k => k.kind === kind).sort((a, b) => a.start - b.start), needs = (k: Stretch) => k.name.length * 7.2 + 10, fit = all.every((k, i) => (i + 1 < all.length ? X(all[i + 1]!.start) : width) - X(k.start) >= (i + 1 < all.length ? needs(k) : 0)); let free = -99
      all.forEach(k => { const text = fit ? k.name : String(order.indexOf(k) + 1), w = text.length * 7.2, x = X(k.start); if (x < free) return; free = x + w + 3; svg.append(s('text', { x: Math.min(x, width - w), y: 24 + row * 20 + 13, class: 'ride-label' }, text)) })
    })
    const every = [30, 60, 120, 300, 600, 900, 1800, 3600, 7200].find(k => span / k <= width / 80) ?? 14400
    if (o.untimed) svg.append(s('text', { x: m.l, y: H - 5, class: 'tick' }, 'Start'), s('text', { x: width - m.r, y: H - 5, class: 'tick', 'text-anchor': 'end' }, 'Finish')); else for (let v = Math.ceil(v0 / every) * every; v < v1; v += every) svg.append(s('text', { x: X(v), y: H - 5, class: 'tick', 'text-anchor': !v ? 'start' : X(v) > width - 30 ? 'end' : 'middle' }, v ? every < 60 ? clock(v) : hoursMinutes(v) : 'Start'))

    const dim = [0, 1].map(() => s('rect', { y: top, height: end - top, width: 0, class: 'ride-dim' })), line = s('line', { class: 'cursor', y1: top, y2: end, visibility: 'hidden' }), onPower = s('circle', { r: 5, class: 'ride-on power', visibility: 'hidden' }), onHr = s('circle', { r: 5, class: 'ride-on hr', visibility: 'hidden' })
    const focusBox = s('rect', { y: top, height: end - top, class: 'ride-highlight', width: 0 })
    svg.append(...dim, focusBox, ...(hasHr ? [s('text', { x: 0, y: hrTop - 11, class: 'ride-name hr' }, 'Heart rate, bpm')] : []), line, onPower, onHr, ...added.flatMap(p => [s('text', { x: 0, y: p.floor - E - 11, class: 'ride-name' }, p.look.title), p.value, p.dot]))
    const out = h('div', { class: 'ride-readout', 'aria-live': 'polite' }), chips = h('div', { class: 'ride-parts' })
    const say = (title: string, time: string, w: number, beat: number, land: [string, string] | null, extra: [string, string][], label = 'power') => out.replaceChildren(h('div', { class: 'ride-where' }, h('b', {}, title), h('span', {}, time)), hasPower ? h('div', {}, h('b', { class: 'power' }, Number.isFinite(w) ? watts(w) : 'Not known'), h('span', {}, label)) : '', hasHr ? h('div', {}, h('b', { class: 'hr' }, Number.isFinite(beat) ? bpm(beat) : 'Not known'), h('span', {}, 'heart rate')) : '', ...(land ? [h('div', {}, h('b', {}, land[0]), h('span', {}, land[1]))] : []), ...extra.map(([v, name], i) => h('div', { class: 'ride-more' }, h('b', { class: `ride-read ${added[i]!.k}` }, v), h('span', {}, name))))
    const cells = (a: number, b: number) => [Math.max(0, Math.floor(a / t.step)), Math.min(n - 1, Math.max(Math.floor(a / t.step), Math.ceil(b / t.step) - 1))] as const
    let at = -1
    // A first selection keeps the chart at full scale. Only a repeated choice
    // zooms in. Dragging a custom range still zooms in one gesture.
    const refocus = (to = 'svg.ride-trace') => box.querySelector<HTMLElement>(to)?.focus({ preventScroll: true })
    const look = (part: { start: number; secs: number; stretch?: Stretch } | null, to?: string) => {
      held = part; measured = undefined
      if (part) {
        // A five-second sprint may contain just one chart sample. Show the approach
        // and exit while keeping the highlighted effort and its recorded watts exact.
        const padding = part.stretch?.kind === 'best' && part.secs < 30 ? 20 : part.secs * .05
        const start = Math.max(0, part.start - padding)
        view = { start, secs: Math.min(secs, part.start + part.secs + padding) - start }
      } else view = null
      draw()
      if (to !== '') refocus(to)
    }
    const back = h('button', { type: 'button', class: 'ride-unzoom', click: () => look(null, '.ride-parts button') }, s('svg', { viewBox: '0 0 16 16', width: 14, height: 14, 'aria-hidden': 'true' }, s('path', { d: 'M1 8h14M4.5 4.5 1 8l3.5 3.5M11.5 4.5 15 8l-3.5 3.5' })), 'Whole ride')
    // Only steps that lie mostly inside count, so what came before and after does not blur a short interval.
    const between = (y: number[], a: number, b: number) => { const v = y.filter((_, i) => (i + 0.5) * t.step >= a && (i + 0.5) * t.step <= b); return v.length ? v : y.slice(...(([i, j]) => [i, j + 1] as const)(cells(a, b))) }
    // Steepness is weighted by speed, which makes it the rise over the distance.
    const typical = (k: Line, a: number, b: number) => { if (k !== 'steepness' || !extras.has('speed')) return average(between(extras.get(k)!, a, b)); const g = between(extras.get(k)!, a, b), v = between(extras.get('speed')!, a, b); let up = 0, all = 0; g.forEach((x, i) => { const w = v[i]!; if (Number.isFinite(x) && w > 0) { up += x * w; all += w } }); return all ? up / all : average(g) }
    // Over a whole ride the steepness evens out to nothing, so its steepest step is given instead.
    const averages = (a: number, b: number, k?: Stretch) => added.map((p): [string, string] => { const top = p.k === 'steepness' && !held, word = top ? 'steepest' : 'average', v = top ? Math.max(...p.y.filter(Number.isFinite)) : p.k === 'steepness' && k?.grade ? k.grade : typical(p.k, a, b), text = Number.isFinite(v) ? p.look.text(v) : 'Not known'; p.value.textContent = Number.isFinite(v) ? `${word} ${text}` : text; return [text, top ? 'steepest' : `average ${p.look.name}`] })

    function rest(refresh = true) {
      if (refresh) band?.render(measured ?? (held ? { mode: 'part', start: held.start, end: held.start + held.secs } : undefined))
      at = -1; for (const e of [line, onPower, onHr, ...added.map(p => p.dot)]) e.setAttribute('visibility', 'hidden')
      const a = held ? X(held.start) : 0, b = held ? X(held.start + held.secs) : 0
      dim[0]!.setAttribute('x', String(m.l)); dim[0]!.setAttribute('width', String(held ? Math.max(0, a - m.l) : 0)); dim[1]!.setAttribute('x', String(b)); dim[1]!.setAttribute('width', String(held ? Math.max(0, width - m.r - b) : 0))
      focusBox.setAttribute('x', String(a))
      focusBox.setAttribute('width', String(held?.stretch && !view ? Math.max(1, b - a) : 0))
      for (const e of dim) e.classList.toggle('preview', !!held?.stretch && !view)
      o.review?.changed?.(held?.stretch, !!view)
      for (const b of buttons) b.el.setAttribute('aria-pressed', String(b.k ? b.k === held?.stretch : !held))
      if (!o.untimed) o.review?.moment?.(null, held, false)
      const result = read(held?.start ?? 0, held ? held.start + held.secs : secs)
      if (!held) return say('Whole ride', o.untimed ? '' : clock(secs), result.power?.value ?? NaN, result.pulse?.value ?? NaN, hasFeet ? [heightOfFeet(recorded), 'highest point'] : null, averages(0, secs))
      const [i, j] = cells(held.start, held.start + held.secs), k = held.stretch, rise = feet[j]! - feet[i]!
      say(k?.name ?? 'Selected part', o.untimed ? '' : !view && k ? `${clock(held.start)} to ${clock(held.start + held.secs)}` : `${clock(held.start)} to ${clock(held.start + held.secs)}, ${clock(held.secs)} long`, k?.label && Number.isFinite(k.watts) ? k.watts : result.power?.value ?? NaN, result.pulse?.value ?? NaN, k?.gain ? [height(k.gain), k.grade ? `climbed, at ${k.grade.toFixed(1)}%` : 'climbed'] : Math.round(fromFeet(rise)) === 0 ? [height(0), 'change in height'] : Number.isFinite(rise) ? [heightOfFeet(Math.abs(rise)), rise < 0 ? 'lower at the end' : 'higher at the end'] : null, averages(held.start, held.start + held.secs, k), k?.label)
    }
    // The cursor moves over the drawn points of the finest line.
    const size = hasPower ? grid : t.step, last = Math.min((hasPower ? gn : n) - 1, Math.ceil(v1 / size) - 1), begin = Math.floor(v0 / size)
    function point(i: number, sec = cursor(i)) {
      if (!o.untimed && !play?.playing()) o.review?.moment?.(sec, held, false)
      at = i; const c = Math.min(n - 1, Math.floor(sec / t.step)), watt = hasPower ? power[i]! : NaN, x = X(sec); line.setAttribute('x1', String(x)); line.setAttribute('x2', String(x)); line.setAttribute('visibility', 'visible')
      for (const [e, v, Y] of [[onPower, watt, W], [onHr, hr[c]!, B]] as const) { const ok = Number.isFinite(v); e.setAttribute('visibility', ok ? 'visible' : 'hidden'); if (ok) { e.setAttribute('cx', String(x)); e.setAttribute('cy', String(Y(v))) } }
      const now = added.map((p): [string, string] => { const v = p.y[c]!, ok = Number.isFinite(v), text = ok ? p.look.text(v) : p.k === 'cadence' && !(num(t.watts[c]) > 60) ? 'Not pedaling' : 'Not known'; p.value.textContent = text; p.dot.setAttribute('visibility', ok ? 'visible' : 'hidden'); if (ok) { p.dot.setAttribute('cx', String(x)); p.dot.setAttribute('cy', String(p.Y(v))) } return [text, p.look.name] })
      const inside = marked.find(k => sec >= k.start && sec <= k.start + k.secs)
      say(o.untimed ? inside?.name ?? 'This point' : clock(sec), o.untimed ? '' : inside?.name ?? 'into the ride', watt, hr[c]!, hasFeet && Number.isFinite(feet[c]!) ? [heightOfFeet(feet[c]!), 'elevation'] : null, now)
    }
    const hold = (a: number, b: number) => {
      const start = Math.max(v0, Math.min(a, b) * size), stop = Math.min(v1, (Math.max(a, b) + 1) * size)
      measured = undefined; held = { start, secs: stop - start }; rest()
    }
    const time = (e: PointerEvent) => {
      const b = svg.getBoundingClientRect()
      return Math.max(v0, Math.min(v1, v0 + ((e.clientX - b.left) * width / b.width - m.l) / wide * span))
    }
    const cell = (sec: number) => Math.min(last, Math.max(begin, Math.floor(sec / size)))
    const cursor = (i: number) => i === begin ? v0 : i === last ? v1 : Math.min(v1, Math.max(v0, (i + .5) * size))
    const marker = () => at >= 0 ? cursor(at) : measured ? measured.mode === 'from' ? measured.start : measured.end : held ? held.start + held.secs : v1
    const samples = [hasPower && `${raw ? 1 : every5} s power`, hasHr && `${t.step} s HR`].filter(Boolean)
    const band = (hasPower || hasHr) && span > 0 ? averageBand({
      start: v0, end: v1, x: X, top, bottom: under, marker, pause: () => play?.pause(),
      powerY: hasPower ? W : undefined, pulseY: hasHr ? B : undefined,
      series: [{ name: '', css: 'power', read }], samples: o.untimed ? secs : undefined,
      source: o.untimed ? 'Sample averages · timing unavailable' : 'Trace · ' + samples.join(' · '),
      change: value => {
        measured = value
        held = value && value.end > value.start ? { start: value.start, secs: value.end - value.start } : null
        rest(false)
      },
    }) : null
    if (band) svg.insertBefore(band.layer, line)
    const scrub = (i: number | null) => {
      if (i !== null) band?.marker(cursor(i))
      else if (measured) band?.clear()
    }
    const play = o.review && !o.untimed && last > begin
      ? ridePlay(begin, last, size, out, point, rest, i => o.review!.moment?.(cursor(i), held, true),
        { scrub, cursor, start: () => {
          if (measured && measured.mode !== 'range') {
            measured = measured.end > measured.start ? { ...measured, mode: 'range' } : undefined
            band?.render(measured)
          }
        } }) : null
    const restore = () => { if (play) play.restore(); else rest() }
    function select(stretch?: Stretch, focus = '') {
      measured = undefined
      if (!stretch) { look(null, focus); return }
      if (held?.stretch === stretch) {
        look(view ? null : held, focus)
        const rect = box.getBoundingClientRect()
        if (rect.top < -20 || rect.top > innerHeight / 2) {
          box.scrollIntoView({ block: 'start' }); refocus()
        }
        return
      }
      held = { start: stretch.start, secs: stretch.secs, stretch }
      if (view) {
        view = null; draw()
        if (focus) refocus(focus)
      } else if (play) play.clear()
      else rest()
    }
    if (o.review) o.review.select = select
    let drag: { id: number; from: number; anchor: number; x: number; moved: boolean; mode?: Selection['mode']
      keep: typeof held; prior?: Selection; touch: boolean } | undefined
    function move(p: PointerEvent) {
      if (!drag || drag.id !== p.pointerId) return
      const sec = time(p), i = cell(sec)
      if (Math.abs(p.clientX - drag.x) > 4) drag.moved = true
      if (drag.touch && !drag.moved && p.type !== 'pointerup') return
      if (play?.playing()) play.pause()
      if (drag.mode === 'range') band?.range(drag.anchor, sec)
      else if (drag.mode) { band?.marker(sec); point(i, sec) }
      else if (drag.moved && !drag.touch) hold(drag.from, i)
      else point(i)
    }
    svg.addEventListener('pointerdown', e => {
      const p = e as PointerEvent
      if (!p.isPrimary || p.button !== 0 || drag) return
      const sec = time(p), touch = p.pointerType === 'touch'
      if (!touch) play?.pause()
      const radius = (touch ? 22 : 12) * span * width / wide / svg.getBoundingClientRect().width
      // A drag across open space still zooms. Only the marker itself scrubs
      // on desktop, unless Range is armed. Touch also works away from the bar.
      const edge = measured?.mode === 'to' ? measured.end : measured?.start
      const grab = touch || edge !== undefined && Math.abs(sec - edge) <= radius
      const mode = (band && p.shiftKey || measured?.mode === 'range') ? 'range' : grab ? measured?.mode : undefined
      drag = { id: p.pointerId, from: cell(sec), anchor: band?.anchor(sec, radius) ?? sec,
        x: p.clientX, moved: false, mode,
        keep: held, prior: measured, touch }
      svg.setPointerCapture(p.pointerId)
      if (!touch) { e.preventDefault(); svg.focus({ preventScroll: true }) }
      move(p)
    })
    svg.addEventListener('pointermove', e => {
      const p = e as PointerEvent
      if (!p.isPrimary || play?.playing()) return
      if (drag) move(p)
      else if (p.pointerType === 'mouse') point(cell(time(p)))
    })
    svg.addEventListener('pointerup', e => {
      const p = e as PointerEvent
      if (!drag || drag.id !== p.pointerId) return
      move(p)
      const completed = drag
      drag = undefined
      if (completed.mode) return
      if (!completed.moved || completed.touch) {
        if (band && !completed.moved) { const sec = time(p); band.marker(sec); point(cell(sec), sec) }
        return
      }
      if (held && held.secs >= LEAST) look(held, '')
      else { held = completed.keep; measured = completed.prior; rest() }
    })
    const cancel = (e: Event) => {
      if (!drag || drag.id !== (e as PointerEvent).pointerId) return
      if (drag.touch && !drag.moved) { drag = undefined; return }
      held = drag.keep; measured = drag.prior; drag = undefined; rest()
    }
    svg.addEventListener('pointercancel', cancel); svg.addEventListener('lostpointercapture', cancel)
    svg.addEventListener('dblclick', () => { if (view) look(null, '') })
    svg.addEventListener('pointerleave', e => { if (!drag && (e as PointerEvent).pointerType !== 'touch') restore() })
    svg.addEventListener('blur', restore)
    let anchor = -1
    svg.addEventListener('keydown', e => {
      play?.pause()
      const k = e as KeyboardEvent, by = sharp ? Math.max(1, Math.round(span / 600)) : 1
      const go = k.key === 'ArrowRight' ? by : k.key === 'ArrowLeft' ? -by : 0
      if (k.key === 'Escape') {
        drag = undefined; anchor = -1
        if (measured) band?.clear()
        else if (view) look(null)
        else { held = null; rest() }
        return
      }
      if (k.key === 'Enter' && held && (anchor >= 0 || measured || held.stretch && !view)) { e.preventDefault(); look(held); return }
      if (!go) return
      e.preventDefault()
      const was = at, next = Math.min(last, Math.max(begin, at < 0 ? go > 0 ? begin : last : at + go))
      if (k.shiftKey) { if (anchor < 0) anchor = Math.max(begin, was); hold(anchor, next); at = next }
      else { anchor = -1; band?.marker(cursor(next)); point(next) }
    })
    const buttons: { el: HTMLElement; k?: Stretch }[] = [], chip = (text: string, k?: Stretch) => { const el = h('button', { type: 'button', 'aria-label': k?.name ?? text, click: () => select(k, `.ride-parts [aria-label="${CSS.escape(k?.name ?? text)}"]`) }, k && k.kind !== 'best' ? h('i', { class: `ride-dot ${k.kind === 'climb' ? shade(k.grade ?? 0) : 'workout'}` }) : null, text); buttons.push({ el, k }); return el }
    if (stretches.length) {
      const of = (kind: Stretch['kind']) => stretches.filter(k => k.kind === kind).sort((a, b) => a.start - b.start), climbs = of('climb'), large = [...climbs].sort((a, b) => b.gain! - a.gain!).slice(0, 6), group = (name: string, ...kids: HTMLElement[]) => kids.length > 0 && h('div', { class: 'ride-chips', role: 'group', 'aria-label': name }, h('span', {}, name), ...kids)
      chips.append(...[group('Show', chip('Whole ride'), ...stretches.filter(k => k.kind === 'best').map(k => chip(k.name, k))), group(of('block')[0]?.name.startsWith('Set') ? 'Sets' : 'Intervals', ...of('block').map((k, i) => chip(String(i + 1), k))), group(climbs.length > large.length ? 'Largest climbs' : 'Climbs', ...climbs.flatMap((k, i) => large.includes(k) ? [chip(climbs.length > 1 ? `${i + 1}. ${k.name}` : k.name, k)] : []))].filter(v => v !== false))
    }
    /** The whole ride in small under a part of it. Pressing or dragging moves the part. */
    function overview() {
      const tall = 46, O = (sec: number) => m.l + sec / secs * wide, coarse = hasPower ? t.watts.map(num) : feet, ok = coarse.filter(Number.isFinite), hi = Math.max(...ok, 1), lo = hasPower ? 0 : Math.min(...ok), points = coarse.flatMap((v, i) => Number.isFinite(v) ? [`${O(Math.min(secs, (i + 0.5) * t.step)).toFixed(1)},${(tall - 2 - (v - lo) / Math.max(1, hi - lo) * (tall - 6)).toFixed(1)}`] : [])
      const part = s('rect', { y: 1, height: tall - 2, rx: 3, class: 'ride-window' }), place = (start: number) => { part.setAttribute('x', String(O(start))); part.setAttribute('width', String(Math.max(3, O(start + span) - O(start)))) }; place(v0)
      const strip = s('svg', { viewBox: `0 0 ${width} ${tall}`, width, height: tall, class: 'ride-overview', role: 'img', 'aria-label': `The whole ride, with the part shown above marked, ${clock(v0)} to ${clock(v1)}` }, s('polygon', { points: `${m.l},${tall - 2} ${points.join(' ')} ${width - m.r},${tall - 2}` }), part)
      let grip = NaN, to = v0; const sec = (e: Event) => ((e as PointerEvent).clientX - strip.getBoundingClientRect().left - m.l) / wide * secs, go = (e: Event) => { to = Math.min(secs - span, Math.max(0, sec(e) - grip)); place(to) }
      strip.addEventListener('pointerdown', e => { const at = sec(e); grip = at >= v0 && at <= v1 ? at - v0 : span / 2; strip.setPointerCapture((e as PointerEvent).pointerId); e.preventDefault(); go(e) })
      strip.addEventListener('pointermove', e => { if (!Number.isNaN(grip)) go(e) }); strip.addEventListener('pointercancel', () => { grip = NaN; place(v0) })
      strip.addEventListener('pointerup', () => { if (Number.isNaN(grip)) return; grip = NaN; if (Math.abs(to - v0) < 1) return; measured = undefined; view = { start: to, secs: span }; held = { start: to, secs: span }; draw() })
      return strip
    }
    if (o.review && stretches.length) chips.append(h('span', { class: 'ride-instruction' }, 'Select once to highlight, again to zoom in.'))
    const tools = play ? h('div', { class: 'review-tools' }, play.el, extras.size > 0 && adds) : adds
    rest(); box.replaceChildren(h('div', { class: `ride-numbers${view ? ' zoomed' : ''}` }, out, view && back), ...(play || extras.size ? [tools] : []), svg, ...(view ? [overview()] : []), ...(band ? [band.controls] : []), ...(stretches.length ? [chips] : []))
  }
  draw(); return box
}

export const hoursMinutes = (v: number) => v < 3600 ? `${v / 60} min` : `${Math.floor(v / 3600)} h${v % 3600 ? ` ${v % 3600 / 60}` : ''}`

export const ZONES: [up: number, name: string][] = [[0.55, 'Very easy'], [0.75, 'Easy'], [0.9, 'Moderate'], [1.05, 'Near FTP'], [1.2, 'Hard'], [Infinity, 'Very hard']]

/** The share of the ride spent in each zone, counted from every second. Files from before that count have only the averages kept for drawing. */
export function zoneShares(f: Facts, ftp: number): number[] {
  if (f.spread) return sharesOf(f.spread, ZONES.map(z => z[0] * ftp))
  const t = f.trace, out = ZONES.map(() => 0); t.watts.forEach((v, i) => { out[ZONES.findIndex(z => (v ?? 0) < z[0] * ftp)]! += Math.min(t.step, f.secs - i * t.step) / f.secs }); return out
}

/** Time in each zone for this ride, next to what is usual. */
export function zoneChart(mine: number[], usual: number[] | null, secs: number, ftp: number, width: number): SVGElement {
  const row = 46, m = { l: width < 520 ? 112 : 170, r: 112 }, H = ZONES.length * row + 4, most = Math.max(...mine, ...(usual ?? [])), X = (v: number) => m.l + v / most * (width - m.l - m.r), top = (i: number) => Math.round(ZONES[i]![0] * ftp)
  const svg = s('svg', { viewBox: `0 0 ${width} ${H}`, width, height: H, role: 'img', 'aria-label': ZONES.map((z, i) => `${z[1]}: ${Math.round(100 * mine[i]!)}%${usual ? `, usually ${Math.round(100 * usual[i]!)}%` : ''}`).join('. ') })
  ;[...ZONES.keys()].reverse().forEach((i, k) => {
    const y = k * row + 23, x = X(mine[i]!), u = usual ? X(usual[i]!) : 0, range = i === 0 ? `under ${top(0)} W` : i === ZONES.length - 1 ? `over ${top(i - 1)} W` : `${top(i - 1)} to ${top(i)} W`
    svg.append(s('text', { x: 0, y: y - 2, class: 'value' }, ZONES[i]![1]), s('text', { x: 0, y: y + 14, class: 'tick' }, range), s('line', { x1: m.l, x2: width - m.r, y1: y, y2: y, class: 'grid' }), s('line', { x1: m.l, x2: x, y1: y, y2: y, class: 'ride-stem' }))
    if (usual) svg.append(s('path', { d: `M${u},${y - 9}v18`, class: 'ride-usual' }))
    svg.append(s('circle', { cx: x, cy: y, r: 7, class: 'ride-mine' }), s('text', { x: width, y: y + 4.5, class: 'value', 'text-anchor': 'end' }, mine[i]! > 0 ? `${clock(mine[i]! * secs)}` : 'None', mine[i]! > 0 ? s('tspan', { class: 'tick', dx: 6 }, `${mine[i]! < 0.005 ? 'under 1' : Math.round(100 * mine[i]!)}%`) : null))
  })
  return svg
}

export interface Spot { x: number; y: number; href: string; title: string; note: string; size?: number }

/** Every kind of ride keeps its shape, so color is never the only cue. */
export const SHAPE: Record<Kind, (x: number, y: number, k: number) => string> = {
  easy: (x, y, k) => `M${x - k},${y}a${k},${k} 0 1,0 ${2 * k},0a${k},${k} 0 1,0 ${-2 * k},0`, race: (x, y, k) => `M${x},${y - k * 1.5}L${x + k * 1.5},${y}L${x},${y + k * 1.5}L${x - k * 1.5},${y}Z`,
  workout: (x, y, k) => `M${x - k * 1.1},${y - k * 1.1}h${k * 2.2}v${k * 2.2}h${-k * 2.2}Z`,
}
/** Lets the rider move over many dots with a mouse, a finger, or the arrow keys. The nearest one is described and can be opened. */
export function explore(svg: SVGElement, spots: Spot[], width: number, H: number, size: number, miss: (x: number) => void = () => {}, seen: (i: number) => void = () => {}): HTMLElement {
  const ring = s('circle', { r: size + 5, class: 'ride-ring', visibility: 'hidden' }), tip = h('a', { class: 'tip ride-tip', hidden: true, 'aria-live': 'polite', tabindex: -1 }); svg.append(ring); svg.setAttribute('tabindex', '0')
  // Safari calls the click after a touch a mouse click, so the kind of pointer is kept from the press.
  let at = -1, pressed = ''
  const show = (i: number, touch = false) => {
    at = i; seen(i); const d = spots[i]; tip.hidden = !d; ring.setAttribute('visibility', d ? 'visible' : 'hidden'); svg.style.cursor = d ? 'pointer' : ''; if (!d) return
    ring.setAttribute('r', String((d.size ?? size) + 5)); ring.setAttribute('cx', String(d.x)); ring.setAttribute('cy', String(d.y)); tip.setAttribute('href', d.href); tip.classList.toggle('touch', touch)
    tip.replaceChildren(h('b', {}, d.title), h('br'), d.note, ...(touch ? [h('br'), h('u', {}, 'Open this ride')] : []))
    tip.style.left = `${Math.min(Math.max(d.x, 92), width - 92)}px`
    const box = svg.parentElement!.getBoundingClientRect(), own = svg.getBoundingClientRect(), y = own.top - box.top + d.y, low = d.y > H / 2; tip.style.top = low ? 'auto' : `${y + 14}px`; tip.style.bottom = low ? `${box.height - y + 14}px` : 'auto'
  }
  const place = (e: MouseEvent) => { const b = svg.getBoundingClientRect(); return [e.clientX - b.left, e.clientY - b.top] as const }
  const near = (e: MouseEvent, reach: number) => { const [x, y] = place(e); let best = -1, far = reach; spots.forEach((d, i) => { const k = Math.hypot(d.x - x, d.y - y); if (k < far) { far = k; best = i } }); return best }
  const open = (i: number) => { location.hash = spots[i]!.href.slice(1) }
  svg.addEventListener('pointermove', e => { if ((e as PointerEvent).pointerType !== 'touch') show(near(e as PointerEvent, 14)) })
  svg.addEventListener('pointerleave', e => { if ((e as PointerEvent).pointerType !== 'touch') show(-1) })
  svg.addEventListener('pointerdown', e => { pressed = (e as PointerEvent).pointerType })
  svg.addEventListener('click', e => { const touch = pressed === 'touch', i = near(e as MouseEvent, touch ? 24 : 14); if (i < 0) { show(-1); miss(place(e as MouseEvent)[0]) } else if (touch && i !== at) show(i, true); else open(i) })
  svg.addEventListener('keydown', e => {
    const k = (e as KeyboardEvent).key, to = k === 'ArrowRight' ? at + 1 : k === 'ArrowLeft' ? at < 0 ? spots.length - 1 : at - 1 : -1
    if (k === 'Enter' && spots[at]) open(at); else if (k === 'Escape') show(-1); else if (spots[to]) { e.preventDefault(); show(to) }
  })
  svg.addEventListener('blur', () => setTimeout(() => show(-1), 200)); return tip
}

export const INTENSITY = 'Intensity is normalized power as a share of your estimated FTP at the time, so 100% is about as hard as you could ride for one hour.'

const percent = (v: number) => `${Math.round(100 * v)}%`, MINUTES = [10, 15, 20, 30, 45, 60, 90, 120, 180, 240, 360, 480, 720], CLOSER = [10, 12, 15, 20, 25, 30, 35, 40, 45, 50, 55, 60, 65, 70, 75, 80, 90, 100, 110, 120, 135, 150, 165, 180, 210, 240, 300, 360, 480, 600, 720]
/** Lengths to write under a chart. When fewer than three of the usual ones fit, as for workouts of about an hour, closer ones are used. */
export function lengthMarks(x0: number, x1: number, X: (v: number) => number): number[] {
  const fit = (all: number[], gap: number) => { let last = -99; return all.filter(v => v >= x0 && v <= x1 && X(v) - last > gap && (last = X(v))) }, usual = fit(MINUTES, 46)
  return usual.length > 2 ? usual : fit(CLOSER, 72)
}
function lengthTicks(svg: SVGElement, X: (v: number) => number, x0: number, x1: number, y: number, right: number) {
  for (const v of lengthMarks(x0, x1, X)) svg.append(s('text', { x: X(v), y, class: 'tick', 'text-anchor': X(v) > right - 20 ? 'end' : 'middle' }, v < 60 ? `${v} min` : hoursMinutes(v * 60)))
}
const shareLines = (svg: SVGElement, Y: (v: number) => number, y0: number, y1: number, a: number, b: number, names: boolean) => { const step = [0.05, 0.1, 0.2].find(k => (y1 - y0) / k <= 6) ?? 0.25; for (let k = Math.ceil(y0 / step - 1e-9); k * step <= y1; k++) { const v = k * step; svg.append(s('line', { x1: a, x2: b, y1: Y(v), y2: Y(v), class: Math.abs(v - 1) < 1e-6 ? 'ride-ftp' : 'grid' })); if (names) svg.append(s('text', { x: a - 8, y: Y(v) + 4, class: 'tick', 'text-anchor': 'end' }, percent(v))) } }

export interface Hard { href: string; name: string; date: string; /** Start, in milliseconds. */ at: number; kind: Kind; indoor: boolean; minutes: number; share: number; /** Minutes above threshold. */ above: number }
/** Forty minutes at over 110% can't be right by what a threshold is, so the estimate was too low then. */
const isOdd = (r: Hard) => r.minutes >= 40 && r.share > 1.1

/** Rides that no longer ride matched, from short to long. Every other ride is under the line that joins them. */
export function hardest(rides: Hard[]): Hard[] {
  let most = 0; return rides.filter(r => !isOdd(r)).sort((a, b) => b.minutes - a.minutes || b.share - a.share).filter(r => r.share > most && (most = r.share)).reverse()
}

/** Intensity by length, and the same rides by date. Pointing at a ride in one marks it in both. */
export function intensityPlots(rides: Hard[], from: number, to: number, width: number): { el: HTMLElement; odd: number } {
  if (!rides.length) return { el: h('p', { class: 'note' }, 'There are no rides with power and an FTP to show.'), odd: 0 }
  const beside = width >= 900, narrow = width < 520, w = beside ? Math.round((width - 24) * 0.62) : width, w2 = beside ? width - 24 - w : width, H = narrow ? 240 : 316, H2 = beside ? H : 146, t = 26, b = AXIS
  const fair = rides.filter(r => !isOdd(r)), shares = (fair.length ? fair : rides).map(r => r.share), y0 = Math.min(...shares, 0.7) - 0.03, y1 = Math.max(...shares, 1.02) + 0.05, x0 = Math.min(...rides.map(r => r.minutes)) * 0.93, x1 = Math.max(...rides.map(r => r.minutes), x0 * 2) * 1.05, k = narrow ? 0.72 : rides.length > 350 ? 0.9 : 1.1
  const size = (above: number) => k * (2.6 + 5 * Math.sqrt(Math.min(above, 40) / 40)), edge = rides.length >= 5 ? hardest(rides) : [], top = new Set(edge), ml = 46, mr = 8
  const X = (v: number) => ml + Math.log(v / x0) / Math.log(x1 / x0) * (w - ml - mr), l2 = beside ? 6 : ml, T = (v: number) => l2 + 6 + (v - from) / (to - from) * (w2 - l2 - mr - 12), level = (height: number, low: number) => (v: number) => height - low - (Math.min(v, y1) - y0) / (y1 - y0) * (height - t - low), Y = level(H, b), Y2 = level(H2, b)
  const spot = (r: Hard, x: number, y: number) => ({ r, x, y, size: size(r.above), href: r.href, title: r.name, note: `${r.date}, ${hours(r.minutes)}. ${percent(r.share)} of FTP, ${r.above >= 0.5 ? `${Math.round(r.above)} min above it` : 'none of it above'}.${top.has(r) ? ' The hardest at this length or longer.' : ''}` })
  const one = rides.map(r => spot(r, X(r.minutes), Y(r.share))).sort((a, c) => a.x - c.x), two = rides.map(r => spot(r, T(r.at), Y2(r.share))).sort((a, c) => a.x - c.x)
  const picture = (W: number, height: number, label: string) => s('svg', { viewBox: `0 0 ${W} ${height}`, width: W, height, role: 'group', class: 'ride-among', 'aria-label': `${rides.length.toLocaleString('en-US')} ${label}. The arrow keys move from ride to ride, and Enter opens one.` }), svg = picture(w, H, 'rides by length and intensity'), svg2 = picture(w2, H2, 'rides by date and intensity')
  const dots = (to: SVGElement, all: typeof one, share = 1) => { for (const kind of ['easy', 'workout', 'race'] as const) for (const indoor of [false, true]) to.append(s('path', { class: `ride-hard ${kind}${indoor ? ' indoor' : ''}`, d: all.filter(d => d.r.kind === kind && d.r.indoor === indoor).map(d => SHAPE[kind](+d.x.toFixed(1), +d.y.toFixed(1), +((kind === 'easy' ? 1 : 0.85) * share * d.size).toFixed(1))).join('') })) }

  shareLines(svg, Y, y0, y1, ml, w - mr, true); lengthTicks(svg, X, x0, x1, H - 20, w - mr); dots(svg, one)
  if (edge.length > 1) svg.append(s('polyline', { points: edge.map(r => `${X(r.minutes).toFixed(1)},${Y(r.share).toFixed(1)}`).join(' '), class: 'ride-edge' }))
  svg.append(s('text', { x: 0, y: 12, class: 'ride-name' }, 'Intensity, share of FTP'), s('text', { x: w - mr, y: H - 3, class: 'tick', 'text-anchor': 'end' }, 'Length of the ride'))
  svg2.append(timeAxis(from, to - 1, T, t, H2 - b, to - from > 400 * 864e5)); shareLines(svg2, Y2, y0, y1, l2, w2 - mr, !beside); dots(svg2, two, beside ? 0.85 : 0.75); svg2.append(s('text', { x: beside ? l2 : 0, y: 12, class: 'ride-name' }, 'The same rides by date'))

  // Marks the ride pointed at in the other picture.
  const twin = (to: SVGElement, all: typeof one) => { const ring = s('circle', { class: 'ride-ring twin', visibility: 'hidden' }), line = s('path', { class: 'ride-ring twin', visibility: 'hidden' }), where = new Map(all.map(d => [d.r, d])); to.append(line, ring); return (r?: Hard) => { const d = r && where.get(r); for (const e of [ring, line]) e.setAttribute('visibility', d ? 'visible' : 'hidden'); if (d) { ring.setAttribute('cx', String(d.x)); ring.setAttribute('cy', String(d.y)); ring.setAttribute('r', String(d.size + 5)); line.setAttribute('d', `M${d.x},${t - 8}V${d.y - d.size - 5}`) } } }
  const inOne = twin(svg, one), inTwo = twin(svg2, two), none = () => {}
  const a = h('div', { class: 'chart' }, svg), c = h('div', { class: 'chart' }, svg2); a.append(explore(svg, one, w, H, 4, none, i => inTwo(one[i]?.r))); c.append(explore(svg2, two, w2, H2, 4, none, i => inOne(two[i]?.r)))
  const icon = (r: number, css = '') => s('svg', { width: 2 * r + 4, height: 2 * r + 4, 'aria-hidden': 'true' }, s('circle', { cx: r + 2, cy: r + 2, r, class: `ride-size ${css}` }))
  const key = h('ul', { class: 'key ride-hardkey' }, edge.length > 1 && h('li', {}, h('i', { class: 'line gold' }), 'The hardest at each length'), h('li', {}, h('i', { class: 'ride-dots' }), 'FTP'), h('li', {}, icon(5, 'full'), 'Outdoors'), h('li', {}, icon(5), 'Indoors'), h('li', {}, icon(size(0)), icon(size(10)), icon(size(30)), '0, 10, and 30 min above your FTP'))
  return { el: h('div', { class: 'ride-intensity' }, key, h('div', { class: 'ride-linked', style: beside ? `grid-template-columns:${w}px ${w2}px` : '' }, a, c)), odd: rides.length - fair.length }
}

/** Rides by length and intensity, with one picked out. */
export function amongChart(others: { minutes: number; share: number; href: string; title: string; note: string }[], mine: { minutes: number; share: number }, width: number): HTMLElement {
  const H = 270, m = { l: 46, r: 14, t: 26, b: 42 }, all = [...others, mine], xs = all.map(v => v.minutes), ys = all.map(v => v.share), x0 = Math.min(...xs) * 0.92, x1 = Math.max(...xs) * 1.06, mid = (Math.min(...ys) + Math.max(...ys)) / 2, half = Math.max(0.1, (Math.max(...ys) - Math.min(...ys)) / 2 * 1.12), y0 = mid - half, y1 = mid + half
  const X = (v: number) => m.l + Math.log(v / x0) / Math.log(x1 / x0) * (width - m.l - m.r), Y = (v: number) => H - m.b - (v - y0) / (y1 - y0) * (H - m.t - m.b)
  const svg = s('svg', { viewBox: `0 0 ${width} ${H}`, width, height: H, role: 'group', class: 'ride-among', 'aria-label': 'Similar rides by length and intensity. The arrow keys move from ride to ride, and Enter opens one.' })
  shareLines(svg, Y, y0, y1, m.l, width - m.r, true); lengthTicks(svg, X, x0, x1, H - 22, width)
  if (y0 < 1 && y1 > 1) svg.append(s('text', { x: width - m.r - 4, y: Y(1) - 6, class: 'ride-label', 'text-anchor': 'end' }, 'FTP'))
  svg.append(s('text', { x: 0, y: 12, class: 'ride-name' }, 'Intensity, share of FTP'), s('text', { x: width - m.r, y: H - 3, class: 'tick', 'text-anchor': 'end' }, 'Length of the ride'))
  const spots = others.map(o => ({ x: X(o.minutes), y: Y(o.share), href: o.href, title: o.title, note: o.note })).sort((a, b) => a.x - b.x)
  for (const d of spots) svg.append(s('circle', { cx: d.x, cy: d.y, r: 4.5, class: 'ride-other' }))
  const x = X(mine.minutes), y = Y(mine.share), left = x > width - 100; svg.append(s('circle', { cx: x, cy: y, r: 9, class: 'ride-mine' }), s('text', { x: x + (left ? -14 : 14), y: y + 5, class: 'ride-label big', 'text-anchor': left ? 'end' : 'start' }, 'This ride'))
  return h('div', { class: 'chart' }, svg, explore(svg, spots, width, H, 4.5))
}
