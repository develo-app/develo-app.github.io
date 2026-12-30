import { h } from './dom.ts'
import { clock } from './format.ts'

/** Play the visible samples. Scrubbing and hovering use the chart's existing
 * cursor and values, including gaps in any of the recorded channels. `move` is
 * called in every frame with the exact position, for pictures that move evenly. */
export function ridePlay(first: number, last: number, step: number, out: HTMLElement, point: (i: number) => void, rest: () => void, move?: (i: number) => void,
  selection?: { scrub(i: number | null): void; cursor(i: number): number; start(): void }) {
  let frame = 0, position = first, saved = -1, previous = 0
  const rates = [1, 5, 10, 30, 60, 120, 240, 480]
  const speed = h('select', { 'aria-label': 'Replay speed' }, ...rates.map(v =>
    h('option', { value: v }, `${v}×`)))
  speed.value = String(rates.find(v => v >= (last - first) * step / 45) ?? rates.at(-1))
  const button = h('button', { type: 'button', click: toggle }, 'Play')
  const bar = h('input', { type: 'range', min: first, max: last, step: 1, value: first, 'aria-label': 'Time into ride',
    input: () => { pause(); selection?.scrub(bar.valueAsNumber); saved = -1; show(bar.valueAsNumber) } })
  const reset = h('button', { type: 'button', class: 'review-stop', 'aria-label': 'Reset replay', title: 'Reset replay', click: () => { selection?.scrub(null); clear() } }, '↺')
  const el = h('div', { class: 'review-play', role: 'group', 'aria-label': 'Ride replay' }, button, bar, speed, reset)
  const label = (i: number) => bar.setAttribute('aria-valuetext', clock(selection?.cursor(i) ?? i * step))
  label(first)
  function pause() {
    cancelAnimationFrame(frame); frame = 0
    button.textContent = 'Play'
    out.setAttribute('aria-live', 'polite')
  }
  function clear() {
    pause(); position = first; saved = -1
    bar.valueAsNumber = first; label(first); rest()
  }
  function show(i: number) {
    position = i
    const j = Math.floor(i)
    if (j !== saved) { saved = j; bar.valueAsNumber = j; label(j); point(j) }
    move?.(i)
  }
  function tick(time: number) {
    if (!el.isConnected || document.hidden) return pause()
    show(Math.min(last, position + Math.max(0, time - previous) * Number(speed.value) / (step * 1000)))
    if (position >= last) return pause()
    previous = time; frame = requestAnimationFrame(tick)
  }
  function toggle() {
    if (frame) return pause()
    selection?.start()
    out.setAttribute('aria-live', 'off')
    button.textContent = 'Pause'
    show(position >= last ? first : position)
    previous = performance.now(); frame = requestAnimationFrame(tick)
  }
  return { el, pause, clear, seek: (i: number) => { pause(); show(Math.max(first, Math.min(last, i))) }, playing: () => !!frame, restore: () => saved < 0 ? rest() : point(saved) }
}
