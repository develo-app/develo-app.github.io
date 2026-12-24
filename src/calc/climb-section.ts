import { sectionStats, sectionValue as at } from './climb-splits.ts'
import type { Climb, ClimbDetail, Point } from './climbs.ts'

const STEPS = 60

/** The same stretch of road for every rider, with each clock and elevation starting from zero. */
export function climbSection(c: Climb, from: number, to: number): Climb {
  const d = c.detail
  if (!d || !(c.meters > 0) || !Number.isFinite(c.meters) || !Number.isFinite(from) || !Number.isFinite(to)) return c
  from = Math.max(0, from); to = Math.min(1, to)
  if (from >= to || from === 0 && to === 1 || d.secs.length < 2 || d.meters.length < 2) return c
  if (!d.meters.every(Number.isFinite) || d.secs.some((t, i) => !Number.isFinite(t) || t < 0 || i > 0 && t < d.secs[i - 1]!)) return c

  // Round the same two gates as climbSplits so adjacent section times add up to the whole replay.
  const first = at(d.secs, from), last = at(d.secs, to)
  const begin = Math.round(first - d.secs[0]!), finish = Math.round(last - d.secs[0]!), secs = finish - begin
  if (!(secs > 0)) return c
  const take = (v: number[], n = STEPS) => Array.from({ length: n + 1 }, (_, k) => at(v, k === n ? to : from + (to - from) * k / n))
  const relative = (v: number[]) => v.map(x => x - v[0]!)
  const time = take(d.secs).map(t => (t - first) / (last - first) * secs)
  const meters = relative(take(d.meters)), rise = meters[STEPS]!
  const shape = [.25, .5, .75].map(f => rise ? meters[STEPS * f]! / rise : 0) as Climb['shape']

  // Sample the fine route directly so the small bends survive even on a short section.
  const source = d.road.length >= 2 ? d.road : d.path
  const lat = source.map(p => p[0]), lng = source.map(p => p[1])
  const longitude = take(lng)
  const path: Point[] = source.length < 2 ? [] : take(lat).map((x, i) => [x, longitude[i]!])
  const road: ClimbDetail['road'] = []
  if (d.road.length >= 2) {
    const n = Math.max(STEPS, d.road.length - 1)
    const x = take(lat, n), y = take(lng, n), z = relative(take(d.road.map(p => p[2]), n))
    for (let i = 0; i <= n; i++) road.push([x[i]!, y[i]!, z[i]!])
  }

  // Stops, offset clocks and simulated attempts cannot address five-second samples of riding time.
  const aligned = c.start >= 0 && d.secs[0] === 0 && Math.abs(d.secs.at(-1)! - (c.end - c.start)) < 1
  const simulated = c.start < 0 && !Number.isFinite(c.hr)
  const { watts, hr } = sectionStats(c, { from, to }, simulated)
  const power = d.watts.map(v => v >= 0 ? v : NaN), pulse = simulated ? [] : d.hr.map(v => v >= 1 ? v : NaN)
  return {
    // The last rounded gate can overshoot the original stream by one sample.
    start: aligned ? c.start + begin : -1, end: aligned ? Math.min(c.end, c.start + finish) : -1,
    secs, meters: c.meters * (to - from), gain: Math.max(0, rise), shape,
    watts, hr,
    detail: { from: path[0] ?? null, to: path.at(-1) ?? null, path, road, meters, secs: time,
      watts: take(power).map(Math.round), hr: take(pulse).map(Math.round) },
  }
}
