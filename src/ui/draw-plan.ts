// Workouts drawn as power over time: small for each day, and large with values to explore.
import type { PlanDay, Step } from '../calc/plan.ts'
import { h, s } from './dom.ts'
import { clock, watts } from './format.ts'

/** Time as a rider would say it, without empty parts. */
export const planTime = (hours: number) => { const t = Math.round(hours * 60), a = Math.floor(t / 60), m = t % 60; return a ? m ? `${a} h ${m} min` : `${a} h` : `${m} min` }

/** One day in miniature. Every day has the same scales, so a longer ride is wider and a harder one is taller. */
export function dayShape(d: PlanDay, steps: Step[], longest: number, most: number): SVGElement {
  const W = 200, H = 64, X = (secs: number) => Math.max(1, secs / longest * W), Y = (w: number) => H - 2 - w / most * (H - 6), svg = s('svg', { viewBox: `0 0 ${W} ${H}`, preserveAspectRatio: 'none', class: `plan-shape ${d.kind}`, 'aria-hidden': 'true' })
  svg.append(s('line', { x1: 0, x2: W, y1: H - 1, y2: H - 1, class: 'plan-floor' }))
  // The power of a race is not known ahead, so only its length is drawn.
  if (d.kind === 'race') svg.append(s('rect', { x: 1, y: 12, width: X(d.hours * 3600) - 2, height: H - 14, class: 'plan-unknown' }))
  let t = 0; const line = steps.flatMap(v => {
    const a = t, y = v.reference === false ? 4 : Y(v.watts)
    t += v.secs
    return [`${X(a) - (a ? 0 : 1)},${y}`, `${X(t)},${y}`]
  })
  if (line.length) svg.append(s('polygon', { points: `0,${H - 1} ${line.join(' ')} ${X(t)},${H - 1}`, class: 'plan-area' }), s('polyline', { points: line.join(' '), class: 'plan-line' }))
  return svg
}

/** Each step uses the same whole seconds as the exported file. A sprint record is a comparison, never a target. */
export function profileSteps(steps: Step[], threshold: number) {
  let t = 0
  return steps.map(v => {
    const start = t, label = v.label || v.text || (v.hard ? 'Hard effort' : 'Easy riding')
    t += v.secs
    const duration = v.secs % 60 === 0 ? `${v.secs / 60} min` : v.secs < 60 ? `${v.secs} s` : `${Math.floor(v.secs / 60)} min ${v.secs % 60} s`
    const unknown = v.reference === false || !Number.isFinite(v.watts)
    const power = unknown ? 'By feel' : watts(v.watts)
    const percent = threshold > 0 ? `${Math.round(100 * v.watts / threshold)}% FTP` : ''
    const basis = unknown ? '' : v.reference ? `Best ${duration}` : v.free ? percent ? `Guide · ${percent}` : 'Guide' : percent
    const when = `${clock(start)} to ${clock(t)}`
    return { ...v, start, end: t, label, unknown, power, basis, duration, when }
  })
}
type Part = ReturnType<typeof profileSteps>[number]

/** Above the recovery bars, allow a few pixels either side of a narrow effort. Below, keep the exact time. */
export function partAt(parts: Part[], time: number, tolerance = 0) {
  const at = Math.max(0, parts.findLastIndex(v => v.start <= time))
  if (!tolerance || parts[at]!.hard) return at
  let index = at, nearest = Infinity
  for (const i of [at - 1, at + 1]) {
    const v = parts[i]
    if (!v?.hard || v.secs > 30) continue
    const gap = Math.max(v.start - time, time - v.end)
    if (gap <= tolerance && gap < nearest) { index = i; nearest = gap }
  }
  return index
}

/** The whole workout. Point, touch, or use the arrow keys to read each part. */
export function workoutShape(steps: Step[], kind: PlanDay['kind'], threshold: number, width: number, sharedPeak = 0, height?: number, /** Nothing is known about the rider's power, so only effort and time are shown. */ plain = false): HTMLElement {
  const parts = profileSteps(steps, threshold).map(v => plain ? { ...v, power: v.hard ? 'By feel' : 'Easy pace', basis: '' } : v), total = parts.at(-1)?.end ?? 0
  if (!total) return h('div')
  const H = height ?? (width < 500 ? 190 : 242), left = 54, right = width - 8, bottom = H - 25
  const peak = Math.max(sharedPeak, threshold, ...parts.map(v => v.unknown ? 0 : v.watts), 1)
  const Y = (w: number) => bottom - (bottom - 36) * w / peak
  let now = Math.max(0, parts.findIndex(v => v.hard)), zoomed = false, start = 0, end = total
  const X = (t: number) => left + (t - start) * (right - left) / (end - start)
  const label = h('b'), power = h('b'), when = h('span'), basis = h('span')
  const readout = h('div', { class: 'profile-step' }, label, power, when, basis)
  const previous = h('button', { type: 'button', 'aria-label': 'Previous step', click: () => choose(now - 1) }, '←')
  const next = h('button', { type: 'button', 'aria-label': 'Next step', click: () => choose(now + 1) }, '→')
  const zoom = h('button', { type: 'button', class: 'profile-zoom', click: () => {
    zoomed = !zoomed
    zoom.textContent = zoomed ? 'Full ride' : 'Zoom in'
    draw(); show()
  } }, 'Zoom in')
  const cursor = h('span', { class: 'profile-position' }), tip = h('div', { class: 'tip', hidden: true, 'aria-hidden': 'true' })
  const mark = s('rect', { class: 'plan-mark' }), svg = s('svg', {
    viewBox: `0 0 ${width} ${H}`, width, height: H, class: `plan-big ${kind}`, tabindex: 0, role: 'slider',
    'aria-label': 'Workout step. Use the arrow keys to change steps.', 'aria-valuemin': 1, 'aria-valuemax': parts.length,
  })
  const say = h('span', { class: 'hide', role: 'status' })

  function draw() {
    const center = parts[now]!.start + parts[now]!.secs / 2, span = zoomed ? Math.min(300, total) : total
    start = Math.max(0, Math.min(total - span, Math.round(center - span / 2)))
    end = start + span
    svg.replaceChildren()
    const tick = [50, 100, 200, 250, 500].find(n => peak / n <= (H - 36) / 28) ?? 1000
    for (let v = 0; v <= peak; v += tick) {
      svg.append(s('line', { x1: left, x2: right, y1: Y(v), y2: Y(v), class: 'plan-grid' }))
      if (!plain) svg.append(s('text', { x: left - 7, y: Y(v) + 4, class: 'tick', 'text-anchor': 'end' }, watts(v)))
    }
    const every = [15, 30, 60, 120, 300, 600, 900, 1800, 3600].find(k => span / k * 75 <= right - left) ?? 7200
    const time = (t: number, anchor: string) => svg.append(s('text', { x: X(t), y: H - 6, class: 'tick', 'text-anchor': anchor }, clock(t)))
    time(start, 'start')
    for (let t = Math.ceil(start / every) * every; t < end; t += every) if (X(t) - left > 66 && right - X(t) > 66) time(t, 'middle')
    time(end, 'end')

    // The bars for sprints without a recorded power are timing marks only.
    const line: string[] = []
    for (const v of parts) {
      if (v.end <= start || v.start >= end) continue
      const x = X(Math.max(start, v.start)), stop = X(Math.min(v.end, end)), y = v.unknown ? 36 : Y(v.watts)
      const cls = v.unknown ? 'profile-sprint' : v.hard ? v.free ? 'plan-hard plan-free' : 'plan-hard' : 'plan-area'
      svg.append(s('rect', { x, width: stop - x, y, height: bottom - y, class: cls }))
      if (v.unknown) line.push(`M${stop},${bottom}`)
      else line.push(`${line.length ? 'L' : 'M'}${x},${y} H${stop}`)
    }
    svg.append(s('path', { d: line.join(' '), class: 'plan-line' }),
      ...(plain ? [] : [s('line', { x1: left, x2: right, y1: Y(threshold), y2: Y(threshold), class: 'plan-threshold' })]), mark)
  }

  function show(pointing = false) {
    const v = parts[now]!, a = X(Math.max(start, v.start)), b = X(Math.min(end, v.end))
    const y = v.unknown ? 36 : Y(v.watts), n = `Step ${now + 1} of ${parts.length}`
    for (const [k, value] of Object.entries({ x: Math.min(a, right - 2), width: Math.max(2, b - a), y, height: bottom - y })) mark.setAttribute(k, String(value))
    label.textContent = v.label; power.textContent = v.power
    when.textContent = `${v.when} · ${v.duration}`; basis.textContent = v.basis
    cursor.textContent = n
    previous.setAttribute('aria-disabled', String(now === 0)); next.setAttribute('aria-disabled', String(now === parts.length - 1))
    svg.setAttribute('aria-valuenow', String(now + 1))
    const text = [n, v.label, v.duration, v.basis, v.power, `Starts at ${clock(v.start)}`].filter(Boolean).join(', ')
    svg.setAttribute('aria-valuetext', text)
    if (!pointing && document.activeElement !== svg) say.textContent = text
    tip.hidden = !pointing
    if (pointing) {
      tip.textContent = v.reference ? `${v.basis} · ${v.power}` : [v.free && !v.unknown && !plain && 'Guide', v.power, v.duration].filter(Boolean).join(' · ')
      const half = tip.offsetWidth / 2 + 2, size = svg.getBoundingClientRect().width
      tip.style.left = `${Math.max(half, Math.min(size - half, (a + b) / 2 / width * size))}px`
    }
  }
  function choose(index: number) {
    now = Math.max(0, Math.min(index, parts.length - 1))
    if (zoomed) draw()
    show()
  }
  function point(e: PointerEvent) {
    const r = svg.getBoundingClientRect(), x = (e.clientX - r.left) / r.width * width
    if (x < left || x > right) { tip.hidden = true; return }
    const t = start + (x - left) / (right - left) * (end - start), radius = e.pointerType === 'touch' ? 7 : 2
    const tolerance = e.clientY < r.top + r.height * .53 ? radius * width / r.width / (right - left) * (end - start) : 0
    const i = partAt(parts, Math.min(end - 0.001, t), tolerance)
    if (parts[i]!.end <= start || parts[i]!.start >= end || now === i && !tip.hidden) return
    now = i; show(true)
  }
  const hide = () => { tip.hidden = true }
  svg.addEventListener('pointermove', point as EventListener); svg.addEventListener('pointerdown', point as EventListener)
  svg.addEventListener('pointerleave', hide); svg.addEventListener('blur', hide)
  svg.addEventListener('keydown', ((e: KeyboardEvent) => {
    const dest: Record<string, number> = { ArrowRight: now + 1, ArrowLeft: now - 1, ArrowUp: now + 1, ArrowDown: now - 1, Home: 0, End: parts.length - 1 }
    if (e.key === 'Escape') hide()
    if (Object.hasOwn(dest, e.key)) { e.preventDefault(); choose(dest[e.key]!) }
  }) as EventListener)
  draw(); show()
  return h('div', { class: 'plan-chart workout-profile' }, readout, h('div', { class: 'profile-plot' }, svg, tip),
    h('div', { class: 'profile-controls' }, !plain && h('span', { class: 'profile-threshold' }, `FTP ${watts(threshold)}`),
      parts.some(v => v.hard && v.secs <= 30) && zoom, cursor, previous, next), say)
}

/** The last session, interval by interval, with the next target as a dashed line. */
export function targetShape(powers: number[], target: number): SVGElement {
  const W = 300, H = 110, r = 74, all = [...powers, target], mid = (Math.max(...all) + Math.min(...all)) / 2, half = Math.max(12, (Math.max(...all) - Math.min(...all)) / 2), Y = (w: number) => 62 - (w - mid) / half * 30, X = (i: number) => 22 + i / Math.max(1, powers.length - 1) * (W - r - 44)
  const label = (v: number, i: number) => s('text', { x: X(i), y: Y(v) + (v <= target ? 19 : -10), class: 'tick', 'text-anchor': 'middle' }, String(Math.round(v)))
  return s('svg', { viewBox: `0 0 ${W} ${H}`, class: 'plan-target', role: 'img', 'aria-label': `${powers.length ? `Last time: ${powers.map(p => Math.round(p)).join(', ')} watts. ` : ''}Next target: ${target} watts.` },
    s('line', { x1: 4, x2: W - r, y1: Y(target), y2: Y(target), class: 'plan-next' }), s('text', { x: W - r + 8, y: Y(target) + 6, class: 'plan-goal' }, `${target} W`),
    powers.length > 1 ? s('polyline', { points: powers.map((v, i) => `${X(i)},${Y(v)}`).join(' '), class: 'curve workout' }) : null, ...powers.flatMap((v, i) => [s('circle', { cx: X(i), cy: Y(v), r: 5, class: 'spot workout' }), label(v, i)]))
}
