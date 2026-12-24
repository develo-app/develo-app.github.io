// Two attempts at the same road rarely start and end at exactly the same point, so the shorter one
// would look faster. Every attempt with positions is cut to the part that all of them share.
import { apart, type Climb, type Point } from './climbs.ts'

const STEPS = 60, REACH = 400
type Detailed = Climb & { detail: NonNullable<Climb['detail']> }
const hasRoad = (c: Climb): c is Detailed => (c.detail?.road.length ?? 0) > 5

/** Meters from the foot at which a climb passes closest to a point, looking only near its start or its end. */
function passes(c: Detailed, p: Point, end: boolean) {
  const road = c.detail.road, step = c.meters / (road.length - 1), reach = Math.min(REACH, c.meters * 0.35); let best = Infinity, at = end ? c.meters : 0
  for (let k = 0; k < road.length - 1; k++) {
    const d = k * step; if (end ? d + step < c.meters - reach : d > reach) continue
    // The closest point on this short piece of road, treating it as flat ground.
    const a = road[k]!, b = road[k + 1]!, east = Math.cos(p[0] * Math.PI / 180), bx = (b[1] - a[1]) * east, by = b[0] - a[0], px = (p[1] - a[1]) * east, py = p[0] - a[0], long = bx * bx + by * by
    const f = long ? Math.min(1, Math.max(0, (px * bx + py * by) / long)) : 0, gap = apart([a[0] + by * f, a[1] + (b[1] - a[1]) * f], p); if (gap < best) { best = gap; at = d + f * step }
  }
  return at
}
const value = (x: readonly number[], share: number) => { const i = Math.min(x.length - 2, Math.max(0, Math.floor(share * (x.length - 1)))), f = share * (x.length - 1) - i, a = x[i]!, b = x[i + 1]!; return f <= 0 ? a : f >= 1 ? b : a + (b - a) * f }
const pointAt = (c: Detailed, d: number): Point => { const s = d / c.meters; return [value(c.detail.road.map(v => v[0]), s), value(c.detail.road.map(v => v[1]), s)] }

/** Cuts a climb to the part from `from` to `to`, in meters from its foot. Changes the climb itself. */
function cut(c: Detailed, from: number, to: number) {
  const d = c.detail, share = (k: number) => (from + (to - from) * k / STEPS) / c.meters, take = (x: readonly number[]) => Array.from({ length: STEPS + 1 }, (_, k) => value(x, share(k)))
  const up = take(d.meters), time = take(d.secs), low = up[0]!, first = time[0]!, secs = time[STEPS]! - first, before = first, after = d.secs.at(-1)! - time[STEPS]!
  // The averages of the part that is left, from the whole and the pieces cut off.
  const left = (whole: number, x: readonly number[]) => { const head = value(x, share(0) / 2), tail = value(x, (share(STEPS) + 1) / 2), v = (whole * (secs + before + after) - (before ? head * before : 0) - (after ? tail * after : 0)) / secs; return Number.isFinite(v) ? v : whole }
  const n = d.road.length - 1, inside = d.road.filter((_, k) => k / n * c.meters > from + 1 && k / n * c.meters < to - 1), edge = (m: number): [number, number, number] => { const p = pointAt(c, m); return [+p[0].toFixed(6), +p[1].toFixed(6), value(d.road.map(v => v[2]), m / c.meters)] }
  const road = [edge(from), ...inside, edge(to)].map(v => [v[0], v[1], +(v[2] - low).toFixed(1)] as [number, number, number]), top = d.meters.at(-1)!, watts = left(c.watts, d.watts), hr = left(c.hr, d.hr)
  Object.assign(c, { start: c.start + Math.round(before), end: c.end - Math.round(after), secs: Math.round(secs), meters: to - from, gain: c.gain - Math.max(0, low) - Math.max(0, top - up[STEPS]!), watts, hr,
    detail: { from: [road[0]![0], road[0]![1]], to: [road.at(-1)![0], road.at(-1)![1]], path: Array.from({ length: STEPS + 1 }, (_, k) => { const v = road[Math.round(k / STEPS * (road.length - 1))]!; return [v[0], v[1]] as Point }), meters: up.map(v => +(v - low).toFixed(1)), watts: take(d.watts).map(Math.round), hr: take(d.hr).map(Math.round), secs: time.map(v => +(v - first).toFixed(1)), road } })
}

/** Cuts all attempts at one road to the stretch they share, so that their times can be compared. */
export function shareGates(attempts: readonly Climb[]) {
  const all = attempts.filter(hasRoad); if (all.length < 2) return
  const guide = all.reduce((a, c) => c.meters > a.meters ? c : a), start = Math.max(...all.map(c => passes(guide, pointAt(c, 0), false))), end = Math.min(...all.map(c => passes(guide, pointAt(c, c.meters), true)))
  if (!(end - start > guide.meters * 0.5)) return
  const foot = pointAt(guide, start), top = pointAt(guide, end), cuts = all.map(c => [passes(c, foot, false), passes(c, top, true)] as const)
  all.forEach((c, i) => { const [a, b] = cuts[i]!; if (b - a > c.meters * 0.5) cut(c, a, b) })
}
