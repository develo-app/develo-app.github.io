// What kind of ride it was, and a ride in miniature. Shared by every page.
import { intervalRide } from '../calc/interval-tags.ts'
import type { RideSummary } from '../calc/evaluate.ts'
import type { Trace } from '../calc/facts.ts'
import { mean } from '../calc/stats.ts'
import { s } from './dom.ts'

export type Kind = 'race' | 'workout' | 'easy'

export const kindOf = (r: RideSummary): Kind => r.race ? 'race' : intervalRide(r) ? 'workout' : 'easy'

export const KIND = { race: 'Race', workout: 'Workout', easy: 'Ride' }

/** A ride in miniature: elevation as a hill, power as a line. */
export function thumb(t: Trace): SVGElement {
  const n = t.watts.length, W = 200, H = 46, line = (v: number[], a: number, b: number, zero: boolean) => { const f = v.filter(x => Number.isFinite(x) && x !== null); if (!f.length) return ''; const lo = zero ? 0 : Math.min(...f), hi = Math.max(...f, lo + (zero ? 1 : 60)); return v.map((x, i) => x === null || !Number.isFinite(x) ? '' : `${(i / (n - 1) * W).toFixed(1)},${(b - (x - lo) / (hi - lo) * (b - a)).toFixed(1)}`).filter(Boolean).join(' ') }
  const k = Math.max(1, Math.round(n / 90)), w = t.watts.map((_, i) => mean(t.watts.slice(Math.max(0, i - k), i + k + 1).map(v => v ?? 0))), hill = line(t.feet, 10, H - 4, false)
  return s('svg', { viewBox: `0 0 ${W} ${H}`, preserveAspectRatio: 'none', class: 'thumb', 'aria-hidden': 'true' }, hill ? s('polygon', { points: `0,${H} ${hill} ${W},${H}`, class: 'hill' }) : null, s('polyline', { points: line(w, 4, H - 4, true), 'vector-effect': 'non-scaling-stroke' }))
}
