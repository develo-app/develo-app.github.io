// The road from above, with the attempts going up it. It plays, pauses, and shows the same things as the 3-D view.
import type { Attempt, Player } from './climb-play.ts'
import { slide } from './climb-play.ts'
import { dash, type ViewOptions } from './climb-dash.ts'
import { h, s } from './dom.ts'
import { roadMap } from './draw-climb.ts'
import { beyond } from '../calc/land.ts'
import { awayTag, landAllowed, landFor, nameTag, whereFor, paintMap, paintRelief } from './land.ts'
import { dark } from './settings.ts'

/** Null when the road has no positions. */
export function climbMap(climbs: Attempt[], play: Player, width: number, height: number, large: boolean, options: ViewOptions): { el: HTMLElement; stop: () => void } | null {
  const press = () => play.playing ? play.pause() : play.play(), ui = dash(climbs, play, press, v => play.hand(v), options), corner: [number, number] = [Math.min(width * .46, 215), 100]
  const map = roadMap(options.road, width, height, corner); if (!map) return null
  // The road is as wide as the space between its hairpins allows.
  const wide = Math.max(large ? 8 : 6, Math.min(large ? 13 : 10, map.room * 0.6))
  // White as far as both have come, then in the color of the one ahead, which shows the gap.
  const under = s('polyline', { class: 'climb3d-under' }), both = s('polyline', { class: `climb3d-done ${play.duo ? '' : climbs[0]!.css}` }), gap = s('polyline', {}); map.svg.append(under, both, gap)
  const stage = h('div', { class: 'climb3d-stage climb3d-flat', style: `height:${height}px; --wide: ${wide.toFixed(1)}px` }, map.svg, h('div', { class: 'climb3d-labels' }, ...[...ui.marks].reverse()))
  const note = h('span', { class: 'replay-caption' }, 'North is up'), names = h('div', { class: 'climb3d-labels' }), land = h('div', { class: 'climb3d-land' }); let left = false
  stage.prepend(land); stage.querySelector('.climb3d-labels')!.before(names)
  /** The real land under the road, with its names where they cover neither the road nor each other. */
  async function bring() {
    note.textContent = 'Loading the real terrain'
    try {
      const [north, west] = map!.earth(0, 0), [south, east] = map!.earth(width, height), k = await landFor({ south, west, north, east }, options.road, 420); if (left) return
      options.foot = k.foot; land.replaceChildren(paintRelief(k, 0, dark.matches), paintMap(k, Math.min(2048, Math.round(Math.max(width, height) * Math.min(2, devicePixelRatio))))); stage.classList.add('real'); note.textContent = 'Real terrain · North is up'; ui.update()
      const road = Array.from({ length: 80 }, (_, i) => map!.xy(i / 79)), taken: [number, number, number, number][] = [[0, 0, corner[0] + 14, corner[1] + 14], [0, height - 40, 190, height]], count: Record<string, number> = {}
      const far = beyond(await whereFor(options.road), k.grid.area); if (left) return
      for (const t of far) {
        const [x0, y0] = map!.place(...t.edge), tag = awayTag(t); names.append(tag); const w = tag.offsetWidth / 2 + 4, half = tag.offsetHeight / 2 + 3, cx = width / 2, cy = height / 2
        // From its place near the edge the label moves outward and then to the sides, until it covers nothing.
        const spots = [1, 1.14, 1.27].flatMap(k => [0, 70, -70, 150, -150].map(side => { const dx = (x0 - cx) * k, dy = (y0 - cy) * k, q = Math.hypot(dx, dy) || 1; return [Math.min(width - w - 6, Math.max(w + 6, cx + dx - dy / q * side)), Math.min(height - half - 6, Math.max(half + 6, cy + dy + dx / q * side))] as const }))
        const free = spots.find(([x, y]) => !taken.some(b => x - w < b[2] && x + w > b[0] && y - half < b[3] && y + half > b[1]) && !road.some(p => p[0] > x - w - wide && p[0] < x + w + wide && p[1] > y - half - wide && p[1] < y + half + wide)); if (!free) { tag.remove(); continue }
        const [x, y] = free; taken.push([x - w, y - half, x + w, y + half]); tag.style.transform = `translate(${(x - w + 4).toFixed(1)}px, ${(y - half + 3).toFixed(1)}px)`
      }
      for (const n of k.names) {
        if ((count[n.kind] ?? 0) >= 6 || n.kind === 'town' && n.rank > 3) continue
        const [cx, cy] = map!.place(...n.at), tag = nameTag(n); names.append(tag); const w = tag.offsetWidth / 2 + 4, t = tag.offsetHeight / 2 + 3
        // A town may stand a little beside its place when the road runs through it.
        const spots = n.kind === 'town' ? [[0, 0], [0, -26], [0, 26], [w + 16, 0], [-w - 16, 0], [w + 30, -26], [-w - 30, 26]] : [[0, 0]]
        const open = (x: number, y: number) => x - w >= 0 && x + w <= width && y - t >= 0 && y + t <= height && !taken.some(b => x - w < b[2] && x + w > b[0] && y - t < b[3] && y + t > b[1]) && !road.some(p => p[0] > x - w - wide && p[0] < x + w + wide && p[1] > y - t - wide && p[1] < y + t + wide)
        const free = spots.map(v => [cx + v[0]!, cy + v[1]!] as const).find(v => open(...v)); if (!free) { tag.remove(); continue } const [x, y] = free
        taken.push([x - w, y - t, x + w, y + t]); tag.style.transform = `translate(${(x - w + 4).toFixed(1)}px, ${(y - t + 3).toFixed(1)}px)`; count[n.kind] = (count[n.kind] ?? 0) + 1
      }
    } catch { if (!left) note.textContent = 'The real terrain could not be loaded · North is up' }
  }
  const el = h('div', { class: `climb3d ready${large ? ' large' : ''}${play.duo ? ' duo' : ''}` },
    h('div', { class: 'climb3d-top' }, stage, ui.corner, note), ui.transport)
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
  const stop = () => { left = true; seen.disconnect(); gone.disconnect(); play.leave(screen) }
  play.show(screen); ui.update(); draw()
  // The names are measured, so the picture has to be on the page first.
  if (options.real && landAllowed()) requestAnimationFrame(() => { if (!left) void bring() })
  return { el, stop }
}
