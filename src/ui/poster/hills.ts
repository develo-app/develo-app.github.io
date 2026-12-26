// Short hills for posters. Climbs under 5 minutes that rise less than 60 m are not on the Climbs page and have no picture, but the way of
// their ride is kept, and it holds all that a poster needs.
import { allAttempts } from '../../calc/attempts.ts'
import { sameRoad, type Climb, type Point } from '../../calc/climbs.ts'
import type { RideSummary } from '../../calc/evaluate.ts'
import { FINE, unpack } from '../../calc/lines.ts'
import { attemptOf, wayOf } from '../../calc/track.ts'
import { height } from '../format.ts'
import type { Road } from '../state.ts'

/** Meters of climbing, and the average gradient. Lower or flatter ones are bumps that nobody would hang on a wall. */
const LEAST = { gain: 20, grade: .035 }, MOST = 40, POINTS = 60
/** A climb with the road and the numbers of its ride, read from the way of the ride. Null when a part of the way is missing. */
export function withRoad(ride: RideSummary, c: Climb): Climb | null {
  const t = ride.facts?.trace ?? ride.basics?.trace; if (!t?.track) return null
  const w = wayOf(t.track), a = Math.max(0, c.start / FINE), b = Math.min(w.lat.length - 1, c.end / FINE), first = Math.floor(a), last = Math.ceil(b); if (last - first < 4) return null
  for (let i = first; i <= last; i++) if (!Number.isFinite(w.lat[i]!)) return null
  const mix = (v: Float64Array, i: number) => { const k = Math.min(v.length - 2, Math.floor(i)); return v[k]! + (v[k + 1]! - v[k]!) * (i - k) }, from = mix(w.far, a), far = mix(w.far, b) - from; if (far < 100) return null
  // Even steps of distance, each with its moment in the ride.
  const at: number[] = []; let i = first; for (let k = 0; k <= POINTS; k++) { const d = from + far * k / POINTS; while (i < last - 1 && w.far[i + 1]! < d) i++; const step = w.far[i + 1]! - w.far[i]!; at.push(Math.min(b, Math.max(a, i + (step > 0 ? Math.min(1, Math.max(0, (d - w.far[i]!) / step)) : 0)))) }
  const place = (v: number): Point => [+mix(w.lat, v).toFixed(6), +mix(w.lng, v).toFixed(6)], path = at.map(place), road = path.map((p, k): [number, number, number] => [p[0], p[1], +(c.gain * k / POINTS).toFixed(1)])
  const known: Climb = { ...c, detail: { from: path[0]!, to: path.at(-1)!, path, meters: road.map(p => p[2]), watts: [], hr: [], secs: [], road } }
  return { ...attemptOf(known, { at }, w, ride.facts?.trace.fine ? unpack(ride.facts.trace.fine) : [], t.hr, t.step), start: c.start, end: c.end }
}
/** Every short hill outdoors with all its times, the ones ridden most often first. */
export function hillsOf(rides: readonly RideSummary[]): Road[] {
  const roads: Road[] = []
  for (const ride of rides) if (!ride.indoor) for (const c of [...ride.climbs].sort((a, b) => b.start - a.start)) {
    if (c.detail || c.gain < LEAST.gain || c.gain / c.meters < LEAST.grade) continue
    const climb = withRoad(ride, c); if (!climb) continue
    const time = { id: `${ride.id}-${c.start}`, ride, climb }, had = roads.find(r => sameRoad(climb, r.climb)); if (had) had.times.push(time); else roads.push({ id: time.id, climb, indoor: false, where: ride.name, name: '', named: false, times: [time] })
  }
  const all = allAttempts(roads, rides); for (const r of all) { r.id = r.times.at(-1)!.id; r.name = `${height(r.climb.gain)} hill` }
  return all.sort((a, b) => b.times.length - a.times.length || b.climb.gain - a.climb.gain).slice(0, MOST)
}
