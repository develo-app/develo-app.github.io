// Power at the replay clock. The separate profile below compares the rides at a common distance.
import { FINE, unpack } from '../calc/lines.ts'
import { clamp } from './climb3d-road.ts'
import type { Attempt, Effort, Player } from './climb-play.ts'
import { h, s, unseen } from './dom.ts'
import { clock, watts } from './format.ts'

interface Sample { t: number; w: number }
interface Power { samples: Sample[]; finish: number; fine: boolean }

export function replayPower({ climb, fine }: Attempt): Power {
  const { start, end } = climb, { secs, watts } = climb.detail!
  const offset = secs[0]!, finish = secs.at(-1)! - offset
  if (fine === null) return { samples: [], finish, fine: false }
  // Five-second averages use riding time. Only use complete buckets inside this climb,
  // and only if riding seconds and elapsed seconds agree (no stops or truncated ends).
  // Matching the start and finish gates rounds the two stream indices independently.
  if (fine && offset === 0 && Math.abs(finish - (end - start)) < 1 && start >= 0) {
    const first = Math.ceil(start / FINE), last = Math.floor((end + 1) / FINE)
    if (last > first && last * 2 <= fine.length) {
      const samples = unpack(fine.slice(2 * first, 2 * last)).map((w, i) => ({
        t: (first + i) * FINE + (FINE - 1) / 2 - start, w,
      }))
      if (samples.some(p => Number.isFinite(p.w))) {
        samples.unshift({ t: 0, w: samples[0]!.w })
        samples.push({ t: finish, w: samples.at(-1)!.w })
        return { samples, finish, fine: true }
      }
    }
  }
  const samples: Sample[] = []
  for (let i = 0; i < secs.length; i++) {
    const t = secs[i]! - offset
    if (!Number.isFinite(t) || t < 0 || t > finish || t < (samples.at(-1)?.t ?? 0)) continue
    // Keep the last sample for repeated timestamps, as the replay does.
    if (samples.at(-1)?.t === t) samples.pop()
    samples.push({ t, w: Number.isFinite(watts[i]) ? watts[i]! : NaN })
  }
  return { samples, finish, fine: false }
}

/** Read the same line that is drawn. Do not bridge gaps or carry power past a rider's finish. */
export function wattsAt({ samples, finish }: Power, time: number) {
  if (!samples.length || !(time >= 0 && time <= finish)) return NaN
  let lo = 0, hi = samples.length - 1
  while (hi - lo > 1) {
    const mid = (lo + hi) >> 1
    if (samples[mid]!.t <= time) lo = mid
    else hi = mid
  }
  const a = samples[lo]!, b = samples[hi]!
  if (time === a.t) return a.w
  if (time === b.t) return b.w
  if (time < a.t || time > b.t) return NaN
  return a.w + (b.w - a.w) * (time - a.t) / (b.t - a.t)
}

const show = (el: HTMLElement, value: string) => { if (el.textContent !== value) el.textContent = value }
const label = (line: Power, t: number, w: number) => t > line.finish ? 'Finished' : Number.isFinite(w) ? watts(w) : 'No power'

// Use the original five-second means, never interpolated or padded ends of the
// plotted line. Windows must fit entirely inside this attempt's elapsed clock.
export function bestEfforts(line: Power, rider: number, durations: number[]): Effort[] {
  if (!line.fine) return []
  const data = line.samples.slice(1, -1)
  const result: Effort[] = []
  for (const seconds of durations) {
    const n = seconds / FINE
    if (!Number.isInteger(n) || n < 1 || n > data.length) continue
    let total = 0, count = 0, best: Effort | undefined
    for (let i = 0; i < data.length; i++) {
      const { w, t } = data[i]!
      if (!Number.isFinite(w) || w < 0) { total = count = 0; continue }
      if (i && t - data[i - 1]!.t !== FINE) total = count = 0
      total += w
      if (++count > n) total -= data[i - n]!.w
      if (count < n) continue
      const start = data[i + 1 - n]!.t - (FINE - 1) / 2
      if (start < 0 || start + seconds > line.finish) continue
      if (!best || total / n > best.watts) best = { rider, start, end: start + seconds, watts: total / n }
    }
    if (best) result.push(best)
  }
  return result
}

const lengthLabel = (s: number) => s < 60 ? `${s} s` : `${s / 60} min`
function moments(lines: Power[], runs: Attempt[], play: Player, track: HTMLElement) {
  const lengths = [30, 60, 180, 300, 600, 1200]
  const peaks = lines.map((line, i) => bestEfforts(line, i, lengths))
  const available = lengths.filter(d => peaks.some(row => row.some(p => p.end - p.start === d)))
  // Keep a short climb useful and leave room for the longer sustained efforts.
  const columns = available.length > 4 ? available.filter(v => v >= 60 && (v !== 180 || !available.includes(1200))) : available
  if (!columns.length) return {
    el: h('p', { class: 'note moment-empty' }, 'Best efforts need at least 30 seconds of continuous five-second power aligned with the climb clock.'),
    update() {},
  }
  const band = h('div', { class: 'moment-band', hidden: true })
  track.prepend(band)
  const hint = h('span', {}, 'Select a best average to highlight it on the timeline.')
  const status = h('span', { class: 'moment-status', role: 'status' })
  const actions = h('div', { class: 'moment-actions', hidden: true })
  const clear = h('button', { type: 'button', click: () => {
    const selected = grid.querySelector<HTMLButtonElement>('[aria-pressed=true]')
    play.selectEffort(null); selected?.focus({ preventScroll: true })
  } }, 'Clear')
  const replay = h('button', { type: 'button', click: () => {
    if (!play.effort) return
    if (play.playing) { play.pause(); return }
    play.seekTime(play.effort.start)
    track.closest('.climbs-picture')?.scrollIntoView({ block: 'start' })
    play.play()
  } })
  actions.append(replay, clear)
  const grid = h('div', { class: 'moment-grid', style: `--durations:${columns.length}` },
    h('strong', {}, 'Best power'), ...columns.map(s => h('span', {}, lengthLabel(s))))
  const cells: { button: HTMLButtonElement; effort: Effort }[] = []
  peaks.forEach((row, i) => {
    if (!row.length) return
    const run = runs[i]!
    grid.append(h('span', { class: 'moment-ride' }, h('i', { class: `climbs-swatch ${run.css}` }), run.name))
    for (const d of columns) {
      const effort = row.find(p => p.end - p.start === d)
      if (!effort) { grid.append(h('span', {}, unseen(`No best for ${lengthLabel(d)}`))); continue }
      const label = `${run.name}, best ${lengthLabel(d)}, ${watts(effort.watts)}, ${clock(effort.start)} to ${clock(effort.end)}`
      const button = h('button', { type: 'button', 'aria-label': label, title: label,
        click: () => {
          if (button.getAttribute('aria-pressed') === 'true') replay.click()
          else play.selectEffort(effort)
        },
      }, watts(effort.watts))
      cells.push({ button, effort })
      grid.append(button)
    }
  })
  const missing = runs.filter((_, i) => !peaks[i]!.length)
  const el = h('div', { class: 'moments', role: 'group', 'aria-label': 'Key moments' },
    h('div', { class: 'moment-heading' }, h('b', {}, 'Key moments'), hint, status, actions), grid,
    missing.length > 0 && h('span', { class: 'moment-empty' }, `${missing[0]!.name} lacks continuous five-second power aligned with the climb clock.`))
  let previous: Effort | null | undefined
  function update() {
    const e = play.effort
    for (const { button, effort } of cells) {
      if (previous !== e) button.setAttribute('aria-pressed', String(e?.rider === effort.rider && e.start === effort.start && e.end === effort.end))
      const active = !e && play.playing && play.time >= effort.start && play.time < effort.end
      if (button.classList.contains('in-effort') !== active) button.classList.toggle('in-effort', active)
    }
    if (e) show(replay, play.playing ? 'Pause effort' : 'Replay effort')
    else show(hint, play.playing ? 'Underlined efforts are in progress.' : 'Select a best average to highlight it on the timeline.')
    if (previous === e) return
    previous = e
    hint.hidden = !!e
    actions.hidden = band.hidden = !e
    status.textContent = e ? `${runs[e.rider]!.name} · ${lengthLabel(e.end - e.start)} at ${watts(e.watts)} · ${clock(e.start)} to ${clock(e.end)}` : ''
    if (e) {
      band.style.left = 100 * e.start / play.finish + '%'
      band.style.width = 100 * (e.end - e.start) / play.finish + '%'
    }
  }
  return { el, update }
}

export function powerTimeline(runs: Attempt[], play: Player, showMoments = true) {
  const lines = runs.map(replayPower), end = play.finish
  const values = lines.flatMap(line => line.samples.map(p => p.w).filter(Number.isFinite))
  const readings = runs.map(() => 'No power')
  if (!values.length || !(end > 0)) {
    return { el: h('p', { class: 'note' }, 'No power recorded on this climb.'), readings, update() {} }
  }

  const low = Math.min(...values), high = Math.max(...values)
  const padding = Math.max(0, (40 - (high - low)) / 2)
  const bottom = Math.max(0, Math.floor((low - padding) / 10) * 10)
  const top = Math.max(bottom + 40, Math.ceil((high + padding) / 10) * 10)
  const x = (t: number) => 100 * t / end, y = (w: number) => 94 - 88 * (w - bottom) / (top - bottom)
  const grid = [bottom, (top + bottom) / 2, top].map(w => h('span', {
    class: 'power-rule', style: `top:${y(w)}%`,
  }, h('span', {}, String(w))))
  const axis = h('div', { class: 'power-times' }, h('span', {}, '0:00'), h('span', {}, clock(end)))
  const interval = [5, 10, 15, 20, 30, 45, 60, 90, 120, 180, 240, 300, 450, 600, 900, 1200, 1800, 2700, 3600]
    .find(v => v >= end / 6) ?? 7200
  for (let t = interval; t < end * .84; t += interval) {
    axis.append(h('span', { class: 'power-tick', style: `left:${x(t)}%` }, clock(t)))
  }

  // Draw both paths once. Reveal the travelled part and move the dots on each frame.
  const paths = lines.map(({ samples }, i) => {
    let d = '', start = true
    for (const p of samples) {
      if (!Number.isFinite(p.w)) { start = true; continue }
      const xy = `${x(p.t).toFixed(4)} ${y(p.w).toFixed(3)}`
      d += start ? `M${xy}l0 0` : `L${xy}`
      start = false
    }
    return s('path', { class: `climbs-line ${runs[i]!.css}`, d, 'vector-effect': 'non-scaling-stroke' })
  })
  // The dashed line stays on top when two efforts coincide, even after swapping.
  if (runs[0]!.css === 'easy') paths.reverse()
  const plot = s('svg', { viewBox: '0 0 100 100', preserveAspectRatio: 'none', 'aria-hidden': 'true' }, ...paths)
  const ahead = plot.cloneNode(true) as SVGElement
  ahead.classList.add('power-ahead')
  const dots = runs.map((v, i) => h('i', { class: `power-dot ${v.css}${i ? ' ring' : ''}` }))
  const cursor = h('div', { class: 'power-cursor' }, ...dots)
  const elapsed = h('b'), live = runs.map(() => h('strong'))
  const legend = h('div', { class: 'power-legend' }, h('span', { class: 'power-clock' }, 'Power ', h('span', {}, elapsed, ' elapsed')),
    ...runs.map((r, i) => h('span', {
      title: lines[i]!.fine ? 'Five-second average power' : lines[i]!.samples.length ? 'Power from the timed climb samples' : undefined,
    }, h('i', { class: `climbs-swatch ${r.css}` }), h('span', {}, r.name), live[i]!)))
  const tip = h('div', { class: 'power-preview', hidden: true, 'aria-hidden': 'true' })
  const track = h('div', {
    class: 'power-track', role: 'slider', tabindex: 0, 'aria-label': 'Elapsed time on the power chart',
    'aria-valuemin': 0, 'aria-valuemax': end,
  }, ...grid, ahead, plot, cursor, tip)
  const highlights = showMoments ? moments(lines, runs, play, track) : null
  const el = h('div', { class: 'replay-power' }, legend, track, axis, highlights?.el)

  let previous = -1
  function update() {
    highlights?.update()
    const t = play.time
    if (t === previous) return
    previous = t
    const at = x(t)
    cursor.style.left = at + '%'
    plot.style.clipPath = `inset(0 ${100 - at}% 0 0)`
    show(elapsed, clock(t))
    lines.forEach((line, i) => {
      const w = wattsAt(line, t), dot = dots[i]!
      dot.hidden = !Number.isFinite(w)
      if (!dot.hidden) dot.style.top = y(w) + '%'
      readings[i] = label(line, t, w)
      show(live[i]!, readings[i]!)
    })
    track.setAttribute('aria-valuenow', String(Math.min(end, +t.toFixed(1))))
    track.setAttribute('aria-valuetext', [clock(t), ...runs.map((r, i) => r.name + ' ' + readings[i])].join(', '))
  }
  const time = (e: PointerEvent) => {
    const box = track.getBoundingClientRect()
    return end * clamp((e.clientX - box.left) / box.width, 0, 1)
  }
  track.addEventListener('pointerdown', e => {
    if (!e.isPrimary || e.button !== 0) return
    tip.hidden = true
    track.setPointerCapture(e.pointerId)
    play.seekTime(time(e))
  })
  track.addEventListener('pointermove', e => {
    if (!e.isPrimary) return
    const t = time(e)
    if (track.hasPointerCapture(e.pointerId)) { play.seekTime(t); return }
    if (e.pointerType !== 'mouse') return
    // Inspect another moment without changing the running replay or its live readings.
    tip.hidden = false
    tip.style.left = x(t) + '%'
    tip.classList.toggle('left', t > end / 2)
    tip.replaceChildren(h('div', {}, h('b', {}, clock(t)), ...runs.map((r, i) => h('span', {},
      h('i', { class: `climbs-swatch ${r.css}` }), label(lines[i]!, t, wattsAt(lines[i]!, t))))))
  })
  track.addEventListener('pointerleave', () => { tip.hidden = true })
  track.addEventListener('keydown', e => {
    const t = play.time
    const keys: Record<string, number> = {
      Home: 0, End: end, ArrowRight: t + 5, ArrowUp: t + 5, ArrowLeft: t - 5, ArrowDown: t - 5,
      PageUp: t + 60, PageDown: t - 60,
    }
    if (!Object.hasOwn(keys, e.key)) return
    e.preventDefault()
    tip.hidden = true
    play.seekTime(keys[e.key]!)
  })
  update()
  return { el, readings, update }
}
