// The road from above, with the attempts going up it. It plays, pauses, and shows the same things as the 3-D view.
import type { Attempt, Player } from './climb-play.ts'
import { slide } from './climb-play.ts'
import { dash, type ViewOptions } from './climb-dash.ts'
import { h, s } from './dom.ts'
import { roadMap } from './draw-climb.ts'

/** Null when the road has no positions. */
export function climbMap(climbs: Attempt[], play: Player, width: number, height: number, large: boolean, options: ViewOptions): { el: HTMLElement; stop: () => void } | null {
  const press = () => play.playing ? play.pause() : play.play(), ui = dash(climbs, play, press, v => play.hand(v), options), corner: [number, number] = [Math.min(width * .46, 215), 100]
  const map = roadMap(options.road, width, height, corner); if (!map) return null
  // The road is as wide as the space between its hairpins allows.
  const wide = Math.max(large ? 8 : 6, Math.min(large ? 13 : 10, map.room * 0.6))
  // White as far as both have come, then in the color of the one ahead, which shows the gap.
  const under = s('polyline', { class: 'climb3d-under' }), both = s('polyline', { class: `climb3d-done ${play.duo ? '' : climbs[0]!.css}` }), gap = s('polyline', {}); map.svg.append(under, both, gap)
  const stage = h('div', { class: 'climb3d-stage climb3d-flat', style: `height:${height}px; --wide: ${wide.toFixed(1)}px` }, map.svg, h('div', { class: 'climb3d-labels' }, ...[...ui.marks].reverse()))
  const el = h('div', { class: `climb3d ready${large ? ' large' : ''}${play.duo ? ' duo' : ''}` },
    h('div', { class: 'climb3d-top' }, stage, ui.corner, h('span', { class: 'replay-caption' }, 'North is up')), ui.transport)
  function draw() {
    const at = climbs.map((_, i) => play.belongs(i)), low = Math.min(...at), top = Math.max(...at), lead = at.indexOf(top)
    under.setAttribute('points', map!.line(0, top)); both.setAttribute('points', map!.line(0, low)); gap.setAttribute('points', top > low ? map!.line(low, top) : ''); gap.setAttribute('class', `climb3d-done ${climbs[lead]!.css}`)
    ui.marks.forEach((m, i) => { const [x, y] = map!.xy(at[i]!); m.style.opacity = '1'; m.style.transform = `translate3d(${x.toFixed(2)}px, ${y.toFixed(2)}px, 0)` })
  }
  const screen = { change() { ui.update(); if (!play.running) draw() }, draw }

  // A click on the road chooses a place, and so does dragging along it. While it plays, a click moves the attempts there and they go on, and a drag pauses them.
  let held = -2, from: [number, number] = [0, 0], grip: [number, number] = [0, 0], pulled = false
  const here = (e: PointerEvent): [number, number] => { const b = stage.getBoundingClientRect(); return [e.clientX - b.left, e.clientY - b.top] }, away = (x: number, y: number) => (v: number) => { const p = map.xy(v); return Math.hypot(p[0] - x, p[1] - y) }
  stage.addEventListener('pointerdown', e => {
    if (e.button) return; const [x, y] = here(e), far = climbs.map((_, i) => away(x, y)(play.belongs(i))), near = Math.min(...far); held = -2; pulled = false; from = [x, y]; grip = [0, 0]
    if (near < 20) { held = far.indexOf(near); const p = map.xy(play.belongs(held)); grip = [p[0] - x, p[1] - y] } else { const v = map.nearest(x, y, 34); if (v === null) return; held = -1; if (play.playing) play.go(v); else play.hand(v) }
    stage.setPointerCapture(e.pointerId); stage.classList.add('held')
  })
  stage.addEventListener('pointermove', e => {
    const [x, y] = here(e); if (held === -2) { stage.classList.toggle('near', map.nearest(x, y, 34) !== null); return }
    if (!pulled && Math.hypot(x - from[0], y - from[1]) < 5) return; pulled = true
    const i = Math.max(0, held), to = slide(held < 0 ? play.place : play.belongs(i), away(x + grip[0], y + grip[1])); if (held < 0) play.hand(to); else play.drag(i, to)
  })
  const drop = () => { held = -2; stage.classList.remove('held') }; stage.addEventListener('pointerup', drop); stage.addEventListener('pointercancel', drop)

  const seen = new IntersectionObserver(list => play.hold(!list.at(-1)!.isIntersecting)); seen.observe(stage)
  let placed = false; const gone = new MutationObserver(() => { if (el.isConnected) placed = true; else if (placed) stop() }); gone.observe(document.body, { childList: true, subtree: true })
  const stop = () => { seen.disconnect(); gone.disconnect(); play.leave(screen) }
  play.show(screen); ui.update(); draw()
  return { el, stop }
}
