// Climbs and terrain from distance and elevation. The R versions are find_climbs() in
// lib_race.R, and climb_signature(), same_climb(), and terrain_of() in lib_debrief.R.
import { average, interpolate, mean, rollingMean, runs } from './stats.ts'

const RULE = { grade: 0.02, length: 250, gain: 20, dip: 300, step: 10, smooth: 100, extend: 300 }
export const LONG_CLIMB = 300

/** `shape` is the share of the gain reached a quarter, half, and three quarters of the way up. */
export interface Climb { start: number; end: number; secs: number; meters: number; gain: number; watts: number; hr: number; shape: [number, number, number]; detail?: ClimbDetail }
export type Point = [lat: number, lng: number]
/** For drawing and for telling one road from another. Every list runs from the foot to the top in even steps of distance. */
export interface ClimbDetail { from: Point | null; to: Point | null; path: Point[]; meters: number[]; watts: number[]; hr: number[];
  /** Seconds since the foot at each step. */
  secs: number[];
  /** The road in fine steps, for the 3-D view: latitude, longitude, and meters above the foot. Empty without positions. */
  road: [lat: number, lng: number, up: number][] }
export interface Route { watts: ArrayLike<number>; hr: ArrayLike<number>; meters: ArrayLike<number>; altitude: ArrayLike<number>; lat?: ArrayLike<number>; lng?: ArrayLike<number>; /** Seconds from the start of the ride, stops included. Without it, every value counts as one second. */ clock?: ArrayLike<number> }

export const elapsed = (r: Route, start: number, end: number) => (r.clock ? r.clock[end]! - r.clock[start]! : end - start) + 1

export function findClimbs(r: Route): Climb[] {
  const n = r.watts.length, pts: { d: number; a: number }[] = []
  for (let i = 0; i < n; i++) if (Number.isFinite(r.meters[i]!) && Number.isFinite(r.altitude[i]!)) pts.push({ d: r.meters[i]!, a: r.altitude[i]! })
  pts.sort((p, q) => p.d - q.d)
  const d = pts.map(p => p.d), a = pts.map(p => p.a), first = d[0]!, total = d.at(-1)! - first
  if (pts.length < 10 || total < RULE.length) return []
  const ng = Math.floor(total / RULE.step + 1e-10) + 1, grid = Array.from({ length: ng }, (_, i) => first + i * RULE.step), raw = grid.map(v => interpolate(d, a, v))
  const width = 2 * (Math.round(RULE.smooth / RULE.step) >> 1) + 1, half = width >> 1, flat = Array.from(rollingMean(raw, width, 'center'), (v, i) => Math.round((Number.isNaN(v) ? raw[i]! : v) * 1e9) / 1e9)   // rounding error must not read as a slope
  const up = runs(ng, i => i < ng - 1 && (flat[i + 1]! - flat[i]!) / RULE.step > RULE.grade), joined: [number, number][] = []
  for (const [s, e] of up) { const last = joined.at(-1); if (last && (s - last[1]) * RULE.step <= RULE.dip) last[1] = e; else joined.push([s, e]) }
  const reach = RULE.extend / RULE.step
  const found = joined.map(([s0, e0]) => {
    let s = s0, e = e0
    while (s > 0 && s > s0 - reach && flat[s - 1]! < flat[s]!) s--
    while (e < ng - 1 && e < e0 + reach && flat[e + 1]! > flat[e]!) e++
    // Smoothing spreads the rise, so settle on the last low point and the first high one nearby.
    const bottom = raw.slice(s, s + half + 1), low = Math.min(...bottom) + 0.05, from = Math.max(0, e - half), top = raw.slice(from, e + 1), high = Math.max(...top) - 0.05
    return { s: s + bottom.findLastIndex(v => v <= low), e: from + top.findIndex(v => v >= high) }
  }).filter(c => (c.e - c.s) * RULE.step >= RULE.length && flat[c.e]! - flat[c.s]! >= RULE.gain)
    // Two that run into each other are one climb. (R keeps the first and drops the second, which loses a mountain that starts with a bump.)
    .reduce<{ s: number; e: number }[]>((all, c) => { const last = all.at(-1); if (last && c.s <= last.e) last.e = Math.max(last.e, c.e); else all.push(c); return all }, [])

  const out: Climb[] = []
  for (const c of found) {
    let start = -1, end = -1
    for (let i = 0; i < n; i++) { const v = r.meters[i]!; if (start < 0 && v >= grid[c.s]!) start = i; if (v <= grid[c.e]!) end = i }
    if (start < 0 || end <= start) continue
    const part = (x: ArrayLike<number>) => Array.from({ length: end - start + 1 }, (_, i) => x[start + i]!), power = part(r.watts), w = power.some(Number.isFinite) ? power.map(v => Number.isFinite(v) ? v : 0) : [NaN], dist = part(r.meters), alt = part(r.altitude)
    const ok = dist.map((v, i) => Number.isFinite(v) && Number.isFinite(alt[i]!)), x = dist.filter((_, i) => ok[i]), y = alt.filter((_, i) => ok[i]), lo = Math.min(...x), len = Math.max(...x) - lo
    const shape = [0.25, 0.5, 0.75].map(k => (interpolate(x, y, lo + len * k) - alt[0]!) / (alt.at(-1)! - alt[0]!)) as Climb['shape']
    out.push({ start, end, secs: elapsed(r, start, end), meters: len, gain: flat[c.e]! - flat[c.s]!, watts: mean(w), hr: average(part(r.hr)), shape })
  }
  return out
}

/** A climb goes on after a flat stretch or a small dip, when that part is short for the climb and little height is lost in it. */
export const JOIN = { share: 0.15, most: 1500, drop: 0.1 }
export function joinLong(r: Route, climbs: readonly Climb[]): Climb[] {
  const all = climbs.map(c => ({ start: c.start, end: c.end, gain: c.gain, one: c as Climb | null })), far = (i: number) => r.meters[i]!, up = (i: number) => r.altitude[i]!
  for (;;) {
    let best = -1, least = Infinity
    for (let i = 0; i + 1 < all.length; i++) {
      const a = all[i]!, b = all[i + 1]!, gap = far(b.start) - far(a.end), whole = far(b.end) - far(a.start); let low = Infinity; for (let k = a.end; k <= b.start; k++) if (up(k) < low) low = up(k)
      if (gap >= 0 && gap <= Math.min(JOIN.most, JOIN.share * whole) && up(a.end) - low <= JOIN.drop * Math.min(a.gain, b.gain) && gap < least) { least = gap; best = i }
    }
    if (best < 0) break
    const a = all[best]!, b = all[best + 1]!; all.splice(best, 2, { start: a.start, end: b.end, gain: Math.max(a.gain, b.gain, up(b.end) - up(a.start)), one: null })
  }
  return all.map(c => {
    if (c.one) return c.one
    const n = c.end - c.start + 1, at = (x: ArrayLike<number>) => Array.from({ length: n }, (_, i) => x[c.start + i]!), power = at(r.watts), meters = far(c.end) - far(c.start), low = up(c.start), rise = up(c.end) - low, x = at(r.meters), y = at(r.altitude), ok = x.map((v, i) => Number.isFinite(v) && Number.isFinite(y[i]!)), xs = x.filter((_, i) => ok[i]), ys = y.filter((_, i) => ok[i])
    return { start: c.start, end: c.end, secs: elapsed(r, c.start, c.end), meters, gain: c.gain, watts: mean(power.some(Number.isFinite) ? power.map(v => Number.isFinite(v) ? v : 0) : [NaN]), hr: average(at(r.hr)), shape: [.25, .5, .75].map(k => (interpolate(xs, ys, far(c.start) + meters * k) - low) / rise) as Climb['shape'] }
  })
}

/** Whether two climbs are the same road, by length, gain, and shape. Safe indoors, where a course never changes. */
export const sameClimb = (a: Climb, b: Climb) => Math.abs(a.meters / b.meters - 1) <= 0.02 && Math.abs(a.gain / b.gain - 1) <= 0.02 && a.shape.every((v, i) => Math.abs(v - b.shape[i]!) <= 0.03)

export interface Terrain { kind: 'climb' | 'flat' | 'descent'; secs: number; watts: number; hr: number }
export function terrainOf(r: Route, climbs: readonly Climb[]): Terrain[] {
  const n = r.watts.length, x: number[] = [], y: number[] = [], seen = new Set<number>()
  for (let i = 0; i < n; i++) { const d = r.meters[i]!; if (!seen.has(d)) { seen.add(d); if (Number.isFinite(d) && Number.isFinite(r.altitude[i]!)) { x.push(d); y.push(r.altitude[i]!) } } }
  if (x.length < 2) return []
  const lo = x[0]!, hi = x.at(-1)!, kind = Array.from({ length: n }, (_, i): Terrain['kind'] => {
    const d = r.meters[i]!, a = Math.max(d - 50, lo), b = Math.min(d + 50, hi)
    return (interpolate(x, y, b) - interpolate(x, y, a)) / Math.max(b - a, 1) < -0.02 ? 'descent' : 'flat'
  })
  for (const c of climbs) kind.fill('climb', c.start, c.end + 1)
  return (['climb', 'flat', 'descent'] as const).map(k => {
    const at = kind.flatMap((v, i) => v === k ? [i] : [])
    return { kind: k, secs: at.length, watts: at.length ? mean(at.map(i => Number.isFinite(r.watts[i]!) ? r.watts[i]! : 0)) : NaN, hr: average(at.map(i => r.hr[i]!)) }
  }).filter(t => t.secs > 0)
}

const STEPS = 60
/** Adds what a climb's picture needs, for climbs of 5 minutes or 60 m and up. */
export function addDetail(r: Route, c: Climb): Climb {
  if (c.secs < LONG_CLIMB && c.gain < 60) return c
  const rows = Array.from({ length: c.end - c.start + 1 }, (_, i) => c.start + i).filter(i => Number.isFinite(r.meters[i]!) && Number.isFinite(r.altitude[i]!))
  const x = rows.map(i => r.meters[i]!), lo = x[0]!, hi = x.at(-1)!, places = Array.from({ length: STEPS + 1 }, (_, k) => k === STEPS ? hi : lo + (hi - lo) * k / STEPS)
  const along = (v: ArrayLike<number>) => places.map(d => interpolate(x, rows.map(i => v[i]!), d)), base = r.altitude[rows[0]!]!
  // Power and heart rate are averaged over the stretch around each place, since single seconds jump about.
  const near = (v: ArrayLike<number>) => places.map(d => { const half = (hi - lo) / STEPS * 1.5; return Math.round(average(rows.filter((_, k) => Math.abs(x[k]! - d) <= half).map(i => v[i]!))) })
  const time = rows.map(i => r.clock ? r.clock[i]! - r.clock[c.start]! : i - c.start), secs = places.map(d => Math.round(interpolate(x, time, d)))
  // About every 25 m, so hairpins keep their shape, and at most 500 points.
  const fine = Math.min(500, Math.max(STEPS, Math.round((hi - lo) / 25))), up = rows.map(i => r.altitude[i]! - base), lats = r.lat ? rows.map(i => r.lat![i]!) : [], lngs = r.lng ? rows.map(i => r.lng![i]!) : [], road = !r.lat || !r.lng ? [] : Array.from({ length: fine + 1 }, (_, k) => k === fine ? hi : lo + (hi - lo) * k / fine).flatMap((d): ClimbDetail['road'] => {
    const a = interpolate(x, lats, d), b = interpolate(x, lngs, d), m = interpolate(x, up, d)
    return Number.isFinite(a) && Number.isFinite(b) ? [[+a.toFixed(6), +b.toFixed(6), +m.toFixed(1)]] : []
  })
  const lat = r.lat ? along(r.lat) : [], lng = r.lng ? along(r.lng) : [], path = lat.flatMap((v, i): Point[] => Number.isFinite(v) && Number.isFinite(lng[i]!) ? [[+v.toFixed(5), +lng[i]!.toFixed(5)]] : [])
  return { ...c, detail: { from: path[0] ?? null, to: path.at(-1) ?? null, path, meters: along(r.altitude).map(v => +(v - base).toFixed(1)), watts: near(r.watts), hr: near(r.hr), secs, road } }
}

export const apart = (a: Point, b: Point) => Math.hypot(a[0] - b[0], (a[1] - b[1]) * Math.cos(a[0] * Math.PI / 180)) * 111195
/** The same road: by where it starts and ends when both rides have positions, and by shape otherwise. */
export function sameRoad(a: Climb, b: Climb) {
  const p = a.detail, q = b.detail
  if (p?.from && p.to && q?.from && q.to) return apart(p.from, q.from) < 150 && apart(p.to, q.to) < 150 && Math.abs(a.meters / b.meters - 1) < 0.06
  return sameClimb(a, b)
}

/** Whether a climb starts where a longer one does and stops partway along the same road. */
export function firstPartOf(short: Climb, long: Climb) {
  const p = short.detail, q = long.detail
  return !!p?.from && !!p.to && !!q?.from && short.meters < long.meters * 0.9 && apart(p.from, q.from) < 150 && q.road.some(v => apart(p.to!, [v[0], v[1]]) < 60)
}
