// The map beside the chart of a ride. It shows where the rider was at the moment under the cursor, during a replay, and in a selected part.
import type { RideSummary } from '../calc/evaluate.ts'
import { FINE } from '../calc/lines.ts'
import { wayOfRide } from '../calc/routes.ts'
import type { Way } from '../calc/track.ts'
import type { RideControl } from './draw-ride.ts'
import { flatMap, lineOf, startOf, X, Y, type FlatMap } from './flat-map.ts'
import type { Look } from './streets.ts'

/** The place on the map after some seconds of riding. Null where the positions are missing. */
export function placeAt(way: Way, second: number): [x: number, y: number] | null {
  const n = way.lat.length - 1, t = Math.max(0, Math.min(n, second / FINE)), i = Math.min(n - 1, Math.floor(t)), f = t - i, a = way.lat[i]!, b = way.lat[i + 1]!
  if (Number.isNaN(a) || Number.isNaN(b)) { const k = Number.isNaN(a) ? i + 1 : i; return Number.isNaN(way.lat[k]!) ? null : [X(way.lng[k]!), Y(way.lat[k]!)] }
  return [X(way.lng[i]!) + (X(way.lng[i + 1]!) - X(way.lng[i]!)) * f, Y(a) + (Y(b) - Y(a)) * f]
}
/** Draws the way between two moments on top of the map. */
export function drawPart(map: FlatMap, g: CanvasRenderingContext2D, way: Way, from: number, to: number, color: string, wide: number) {
  const dpr = g.canvas.width / map.W; let open = false; g.save(); g.setTransform(dpr, 0, 0, dpr, 0, 0); g.beginPath()
  const add = (p: [number, number] | null) => { if (!p) { open = false; return } const q = map.at(...p); if (open) g.lineTo(...q); else g.moveTo(...q); open = true }
  add(placeAt(way, from)); for (let i = Math.floor(from / FINE) + 1; i * FINE < to && i < way.lat.length; i++) add(Number.isNaN(way.lat[i]!) ? null : [X(way.lng[i]!), Y(way.lat[i]!)]); add(placeAt(way, to))
  g.lineJoin = g.lineCap = 'round'; g.strokeStyle = color; g.lineWidth = wide; g.stroke(); g.restore()
}
export function drawDot(map: FlatMap, g: CanvasRenderingContext2D, p: [number, number], color: string, edge: string, size: number, text = '', ink = '#fff') {
  const dpr = g.canvas.width / map.W, [x, y] = map.at(...p); g.save(); g.setTransform(dpr, 0, 0, dpr, 0, 0); g.beginPath(); g.arc(x, y, size, 0, 7); g.fillStyle = color; g.shadowColor = '#0007'; g.shadowBlur = 5 * dpr; g.fill(); g.shadowBlur = 0; g.lineWidth = 2.5; g.strokeStyle = edge; g.stroke()
  if (text) { g.fillStyle = ink; g.font = `750 ${Math.round(size * 1.25)}px 'Archivo Variable', system-ui, sans-serif`; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(text, x, y + .5) } g.restore()
}
/** The colors of one ride: the way still ahead, the way done, a selected part, and the line around them. */
const INK: Record<Look, [ahead: string, done: string, part: string, edge: string]> = { rides: ['#5d6796', '#7db4ff', '#fac849', '#10122a'], dark: ['#8d99d0', '#7db4ff', '#fac849', '#10122a'], street: ['#7f8fbd', '#1d47d6', '#d3122f', '#ffffff'] }

export function rideMap(r: RideSummary, width: number, control: RideControl): HTMLElement | null {
  const way = wayOfRide(r); if (!way || !((way.far.at(-1) ?? 0) > 300)) return null
  const mid = startOf(way), line = lineOf(way, mid); let now: number | null = null, part: { start: number; secs: number } | null = null, still = 0
  const H = Math.round(Math.min(380, Math.max(250, width * .42))), map = flatMap(width, H, {
    mid, box: line.box, calm: true, label: `Map of ${r.name}`,
    tracks(g, look) { const [ahead, done, , edge] = INK[look]; map.line(g, line, edge, 7); map.line(g, line, now === null && !part ? done : ahead, 3.6) },
    over(g, look) {
      const [, done, some, edge] = INK[look]
      if (part) { drawPart(map, g, way, part.start, part.start + part.secs, edge, 8.5); drawPart(map, g, way, part.start, part.start + part.secs, some, 5) }
      if (now === null) { const p = placeAt(way, 0); if (p && !part) drawDot(map, g, p, done, edge, 6); return }
      if (!part) drawPart(map, g, way, 0, now, done, 4.4)
      const p = placeAt(way, now); if (p) drawDot(map, g, p, part ? some : done, '#ffffff', 9)
    }
  })
  control.moment = (second, held, moving) => {
    const rest = now === null && !part; now = second; part = held; const p = second === null ? null : placeAt(way, second); if (!map.el.isConnected) return
    // The way ahead turns pale when something is shown on it, and that is part of the picture below. One change of it is enough for each frame.
    if (rest !== (now === null && !part)) { cancelAnimationFrame(still); still = requestAnimationFrame(() => map.el.isConnected && map.draw()); return }
    if (moving && p) map.follow(...p); map.show()
  }
  return map.el
}
