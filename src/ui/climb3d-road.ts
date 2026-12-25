// The shapes behind the 3-D climb: the road in space, where the camera stands, and what can be seen from there.
// Plain numbers only, so this file stays light. Drawing is in climb3d-scene.ts.
import type { Climb } from '../calc/climbs.ts'
import { bands, gradesOf } from './draw-climb.ts'

/** The longer side of every climb is this many units long in the picture. */
export const SIZE = 100
export type Vec = [x: number, y: number, z: number]
/** Where the camera is, what it looks at, and how wide it sees, in degrees from top to bottom. */
export interface Pose { at: Vec; to: Vec; fov: number }
/** The camera as a place on a ball around the point it looks at. */
export interface Orbit { turn: number; tilt: number; far: number; to: Vec }
export interface Frame { width: number; height: number; top: number; right: number; bottom: number; left: number; weight: number; /** Room for the flag and its label above the top, in pixels. */ flag: number }

export const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v))
export const mix = (a: number, b: number, k: number) => a + (b - a) * k
export const ease = (v: number) => { const x = clamp(v, 0, 1); return x * x * x * (x * (6 * x - 15) + 10) }
/** A gentle start and a gentle stop, with one even move between them. */
export const sway = (v: number) => (1 - Math.cos(Math.PI * clamp(v, 0, 1))) / 2
export const mixVec = (a: Vec, b: Vec, k: number): Vec => [mix(a[0], b[0], k), mix(a[1], b[1], k), mix(a[2], b[2], k)]
/** The value at a share of the way along a list, skipping over places without one. */
export function along(v: ArrayLike<number | null>, share: number): number {
  const x = clamp(share, 0, 1) * (v.length - 1), i = Math.min(v.length - 2, Math.floor(x)), a = v[i], b = v[i + 1]
  if (!Number.isFinite(a)) return Number.isFinite(b) ? b! : NaN
  return Number.isFinite(b) ? mix(a!, b!, x - i) : a!
}

/** Smooths a list with a bell curve whose width is given in steps. The ends stay where they are. */
export function soften(v: ArrayLike<number>, width: number): number[] {
  const n = v.length, reach = Math.ceil(width * 3)
  if (width < 0.2) return Array.from(v)
  const bell = Array.from({ length: reach + 1 }, (_, i) => Math.exp(-i * i / (2 * width * width)))
  return Array.from({ length: n }, (_, i) => {
    const r = Math.min(reach, i, n - 1 - i); let sum = v[i]!, weight = 1
    for (let k = 1; k <= r; k++) { sum += (v[i - k]! + v[i + k]!) * bell[k]!; weight += 2 * bell[k]! }
    return sum / weight
  })
}

/** A stretch of road with one color, by shares of the climb. */
export interface Block { from: number; to: number; css: string }
/** The same blocks of color as in the flat profile. */
const blocksOf = (c: Climb): Block[] => { const all = bands(c), n = all.at(-1)!.to; return all.map(b => ({ from: b.from / n, to: b.to / n, css: b.css })) }

/** Like soften(), but the ends are smoothed as well. */
export function calmer(v: ArrayLike<number>, width: number): number[] {
  const pad = Math.ceil(width * 3), n = v.length
  return soften(Array.from({ length: n + 2 * pad }, (_, i) => v[clamp(i - pad, 0, n - 1)]!), width).slice(pad, pad + n)
}

export interface Road3 {
  n: number; x: number[]; y: number[]; z: number[]
  /** Direction across the road, and how far each edge is from the middle. */
  ax: number[]; az: number[]; left: number[]; right: number[]
  width: number; base: number; slab: number; meters: number
  /** Units for a meter along the ground, and how many times taller the heights are drawn. */
  scale: number; tall: number
  /** Average steepness in 60 even steps, and the stretches that share a color. */
  grades: number[]; blocks: Block[]
  box: { lo: Vec; hi: Vec }
  /** Turns a place on the map into a place in the picture, and back. */
  spot(lat: number, lng: number): [x: number, z: number]; place(x: number, z: number): [lat: number, lng: number]
  /** The height in the picture of so many meters above the foot. */
  level(up: number): number
  /** The road in fewer pieces, to find what is hidden behind what. */
  few: Vec[]
}

/** How many times taller to draw a climb. Big climbs stay big and small ones still rise clearly. */
export function tallness(gain: number, extent: number) {
  const wanted = 0.15 + 0.0085 * Math.sqrt(Math.max(gain, 20)), need = clamp(wanted / (gain / extent), 1, 6)
  return need < 1.25 ? 1 : Math.round(need * 2) / 2
}

export function buildRoad(c: Climb): Road3 | null {
  const road = c.detail?.road
  if (!road || road.length < 20) return null
  const m = road.length - 1, step = c.meters / m, lat0 = road[0]![0], lng0 = road[0]![1], east = Math.cos(lat0 * Math.PI / 180) * 111195
  const gx = soften(road.map(p => (p[1] - lng0) * east), 14 / step), gz = soften(road.map(p => -(p[0] - lat0) * 111195), 14 / step), gy = soften(road.map(p => p[2]), 40 / step)
  const w = Math.max(...gx) - Math.min(...gx), d = Math.max(...gz) - Math.min(...gz), extent = Math.max(w, d)
  if (!(extent > 50)) return null
  const scale = SIZE / extent, gain = Math.max(...gy) - Math.min(...gy), tall = tallness(gain, extent)
  const cx = (Math.max(...gx) + Math.min(...gx)) / 2, cz = (Math.max(...gz) + Math.min(...gz)) / 2, low = Math.min(...gy)
  // A smooth curve through the points, in finer steps than the ride has.
  const n = clamp(Math.round(m * 5), 600, 2400), curve = (v: number[], at: number) => {
    const t = at / n * m, i = Math.min(m - 1, Math.floor(t)), f = t - i, a = v[Math.max(0, i - 1)]!, b = v[i]!, e = v[i + 1]!, g = v[Math.min(m, i + 2)]!
    return b + 0.5 * f * (e - a + f * (2 * a - 5 * b + 4 * e - g + f * (3 * (b - e) + g - a)))
  }
  const list = (v: number[], map: (q: number) => number) => Array.from({ length: n + 1 }, (_, i) => map(curve(v, i)))
  const slab = 1.1, x = list(gx, q => (q - cx) * scale), z = list(gz, q => (q - cz) * scale), y = list(gy, q => slab + (q - low) * scale * tall)
  // The road is as wide as the space between its hairpins allows.
  const gaps: number[] = [], hop = Math.max(1, Math.round(n / 300)), unit = c.meters * scale / n
  for (let i = 0; i <= n; i += hop) { let near = Infinity; for (let j = 0; j <= n; j += hop) { const arc = Math.abs(i - j) * unit; if (arc < 5) continue; const q = Math.hypot(x[i]! - x[j]!, z[i]! - z[j]!); if (arc > q * 2.2 && q < near) near = q } if (near < Infinity) gaps.push(near) }
  gaps.sort((a, b) => a - b)
  const room = gaps.length > 15 ? gaps[Math.floor(gaps.length * 0.12)]! : Infinity, width = clamp(room * 0.62, 1.15, 2.3), half = width / 2
  const ax: number[] = [], az: number[] = [], turn: number[] = []
  for (let i = 0; i <= n; i++) { const a = Math.max(0, i - 2), b = Math.min(n, i + 2), dx = x[b]! - x[a]!, dz = z[b]! - z[a]!, q = Math.hypot(dx, dz) || 1; ax.push(-dz / q); az.push(dx / q); turn.push(Math.atan2(dz, dx)) }
  for (let i = 1; i <= n; i++) { while (turn[i]! - turn[i - 1]! > Math.PI) turn[i]! -= 2 * Math.PI; while (turn[i]! - turn[i - 1]! < -Math.PI) turn[i]! += 2 * Math.PI }
  // In a tight bend the inner edge stops short of the center of the bend, so the road can't fold over itself.
  const bend = turn.map((_, i) => { const a = Math.max(0, i - 3), b = Math.min(n, i + 3); return (turn[b]! - turn[a]!) / ((b - a) * unit) })
  const edge = (side: number) => soften(bend.map(k => k * side > 0 ? Math.min(half, 0.8 / (k * side)) : half), 2.5)
  const every = Math.max(1, Math.floor(n / 260)), few: Vec[] = []
  for (let i = 0; i <= n; i += every) few.push([x[i]!, y[i]!, z[i]!])
  if ((few.length - 1) * every < n) few.push([x[n]!, y[n]!, z[n]!])
  return { n, x, y, z, ax, az, left: edge(-1), right: edge(1), width, base: 0, slab, meters: c.meters, scale, tall, grades: gradesOf(c), blocks: blocksOf(c), box: { lo: [Math.min(...x), 0, Math.min(...z)], hi: [Math.max(...x), Math.max(...y), Math.max(...z)] }, few,
    spot: (lat, lng) => [((lng - lng0) * east - cx) * scale, (-(lat - lat0) * 111195 - cz) * scale], place: (px, pz) => [lat0 - (pz / scale + cz) / 111195, lng0 + (px / scale + cx) / east], level: v => slab + (v - low) * scale * tall }
}

export function placeOn(r: Road3, share: number, side = 0): Vec {
  const t = clamp(share, 0, 1) * r.n, i = Math.min(r.n - 1, Math.floor(t)), f = t - i, at = (v: number[]) => mix(v[i]!, v[i + 1]!, f)
  return [at(r.x) + at(r.ax) * side, at(r.y), at(r.z) + at(r.az) * side]
}

// Camera --------------------------------------------------------------------------------------------------------
export const poseOf = (o: Orbit, fov: number): Pose => ({ at: [o.to[0] + o.far * Math.cos(o.tilt) * Math.cos(o.turn), o.to[1] + o.far * Math.sin(o.tilt), o.to[2] + o.far * Math.cos(o.tilt) * Math.sin(o.turn)], to: [...o.to], fov })

export interface Eye { pose: Pose; f: Vec; r: Vec; u: Vec; tan: number; aspect: number }
export function eyeOf(pose: Pose, aspect: number): Eye {
  const d: Vec = [pose.to[0] - pose.at[0], pose.to[1] - pose.at[1], pose.to[2] - pose.at[2]], q = Math.hypot(...d) || 1, f: Vec = [d[0] / q, d[1] / q, d[2] / q], g = Math.hypot(f[0], f[2]) || 1, r: Vec = [-f[2] / g, 0, f[0] / g]
  return { pose, f, r, u: [r[1] * f[2] - r[2] * f[1], r[2] * f[0] - r[0] * f[2], r[0] * f[1] - r[1] * f[0]], tan: Math.tan(pose.fov * Math.PI / 360), aspect }
}
/** Where a point lands in the picture, from -1 to 1 each way, and how far away it is. */
export function project(e: Eye, p: Vec): [x: number, y: number, depth: number] {
  const a = p[0] - e.pose.at[0], b = p[1] - e.pose.at[1], c = p[2] - e.pose.at[2], z = a * e.f[0] + b * e.f[1] + c * e.f[2], q = Math.max(z, 1e-3) * e.tan
  return [(a * e.r[0] + c * e.r[2]) / (q * e.aspect), (a * e.u[0] + b * e.u[1] + c * e.u[2]) / q, z]
}
/** Where along a line of sight from `a` toward `b` it meets the wall between two points of the road, seen from above. */
function cross(a: Vec, b: Vec, p: Vec, q: Vec): [far: number, along: number] | null {
  const dx = b[0] - a[0], dz = b[2] - a[2], ex = q[0] - p[0], ez = q[2] - p[2], k = dx * ez - dz * ex
  if (Math.abs(k) < 1e-9) return null
  const far = ((p[0] - a[0]) * ez - (p[2] - a[2]) * ex) / k, s = ((p[0] - a[0]) * dz - (p[2] - a[2]) * dx) / k
  return s >= 0 && s <= 1 && far > 0 ? [far, s] : null
}
/** Whether a wall stands between the camera and a point just above the road. */
export function hidden(r: Road3, at: Vec, p: Vec): boolean {
  const q: Vec = [p[0], p[1] + r.width * 0.25, p[2]], f = r.few
  for (let i = 1; i < f.length; i++) { const hit = cross(at, q, f[i - 1]!, f[i]!); if (hit && hit[0] < 0.985 && mix(at[1], q[1], hit[0]) < mix(f[i - 1]![1], f[i]![1], hit[1])) return true }
  return false
}
/** The share of the climb under a place in the picture, or null away from the road. */
export function pick(r: Road3, e: Eye, sx: number, sy: number, reachX: number, reachY: number): number | null {
  const k = sx * e.tan * e.aspect, v = sy * e.tan, b: Vec = [0, 1, 2].map(i => e.pose.at[i]! + e.f[i]! + e.r[i]! * k + e.u[i]! * v) as Vec, f = r.few
  let best = Infinity, found: number | null = null
  for (let i = 1; i < f.length; i++) {
    const hit = cross(e.pose.at, b, f[i - 1]!, f[i]!); if (!hit || hit[0] >= best) continue
    const y = mix(e.pose.at[1], b[1], hit[0]); if (y >= r.base && y <= mix(f[i - 1]![1], f[i]![1], hit[1]) + r.width * 0.5) { best = hit[0]; found = (i - 1 + hit[1]) / (f.length - 1) }
  }
  if (found !== null) return found
  best = 1
  for (let i = 0; i < f.length; i++) { const p = project(e, f[i]!), q = Math.hypot((p[0] - sx) / reachX, (p[1] - sy) / reachY); if (p[2] > 0 && q < best) { best = q; found = i / (f.length - 1) } }
  return found
}

/** Moves the camera back until the whole climb fits in the free part of the picture. */
export function fit(r: Road3, turn: number, tilt: number, fov: number, frame: Frame): Orbit {
  const pts = r.few.flatMap((p, i): Vec[] => i % 4 === 0 || i === r.few.length - 1 ? [p, [p[0], 0, p[2]]] : []), end = r.few.at(-1)!, aspect = frame.width / frame.height
  const o: Orbit = { turn, tilt, far: SIZE * 5, to: [0, r.box.hi[1] * 0.4, 0] }, x0 = -1 + 2 * frame.left / frame.width, x1 = 1 - 2 * frame.right / frame.width, y0 = -1 + 2 * frame.bottom / frame.height, y1 = 1 - 2 * frame.top / frame.height
  for (let k = 0; k < 14; k++) {
    const e = eyeOf(poseOf(o, fov), aspect); let l = 9, b = 9, rt = -9, t = -9
    for (const p of pts) { const q = project(e, p); l = Math.min(l, q[0]); rt = Math.max(rt, q[0]); b = Math.min(b, q[1]); t = Math.max(t, q[1]) }
    const q = project(e, end); t = Math.max(t, q[1] + 2 * frame.flag / frame.height); rt = Math.max(rt, q[0] + frame.flag / frame.width)
    const dx = ((l + rt) / 2 - (x0 + x1) / 2) * o.far * e.tan * aspect, dy = ((b + t) / 2 - (y0 + y1) / 2) * o.far * e.tan
    o.to = [0, 1, 2].map(i => o.to[i]! + e.r[i]! * dx + e.u[i]! * dy) as Vec
    o.far = clamp(o.far * Math.max((rt - l) / (x1 - x0), (t - b) / (y1 - y0)), 40, 2400)
  }
  return o
}

/** The angle that shows the most of this climb: little hidden, the road spread wide over every frame, and the foot on the left, as in the flat profile. */
export function overview(r: Road3, fov: number, frames: Frame[]): Orbit {
  const pts = r.few.filter((_, i) => i % 3 === 0), foot = r.few[0]!, top = r.few.at(-1)!, all: { o: Orbit; spread: number[]; score: number }[] = []
  for (const tilt of [0.34, 0.46, 0.58]) for (let k = 0; k < 36; k++) {
    const each = frames.map(f => fit(r, k * Math.PI / 18, tilt, fov, f)), o = each[0]!, at = poseOf(o, fov).at, open = pts.map(p => !hidden(r, at, p)), eye = eyeOf(poseOf(o, fov), frames[0]!.width / frames[0]!.height), right = (project(eye, top)[0] - project(eye, foot)[0]) / 2, near = ((foot[0] - top[0]) * Math.cos(o.turn) + (foot[2] - top[2]) * Math.sin(o.turn)) / SIZE
    // The length of road in the picture, counting only what can be seen.
    const spread = frames.map((f, j) => { const e = eyeOf(poseOf(each[j]!, fov), f.width / f.height), q = pts.map(p => project(e, p)); let sum = 0; for (let i = 1; i < q.length; i++) if (open[i] && open[i - 1]) sum += Math.hypot((q[i]![0] - q[i - 1]![0]) * f.width, (q[i]![1] - q[i - 1]![1]) * f.height); return sum })
    all.push({ o, spread, score: open.filter(Boolean).length / pts.length * 1.5 + right * 0.6 + near * 0.4 })
  }
  const most = frames.map((_, i) => Math.max(...all.map(v => v.spread[i]!))), total = (v: typeof all[number]) => v.score + v.spread.reduce((a, q, i) => a + q / most[i]! * frames[i]!.weight, 0) * 2
  return all.reduce((a, b) => total(b) > total(a) ? b : a).o
}

export const mixOrbit = (a: Orbit, b: Orbit, k: number): Orbit => ({ turn: mix(a.turn, b.turn, k), tilt: mix(a.tilt, b.tilt, k), far: mix(a.far, b.far, k), to: mixVec(a.to, b.to, k) })

/** Where a slow turn toward the overview starts: to the side and a little farther away, so the whole climb is in the picture all the way. */
export function aside(r: Road3, o: Orbit, degrees: number, fov: number, frame: Frame): Orbit {
  const pts = r.few.flatMap((p): Vec[] => [p, [p[0], 0, p[2]]]), end = r.few.at(-1)!, aspect = frame.width / frame.height
  const inside = (v: Orbit) => { const e = eyeOf(poseOf(v, fov), aspect), top = 1 - 2 * frame.flag / frame.height; return pts.every(p => { const q = project(e, p); return Math.abs(q[0]) < 1 - 24 / frame.width && Math.abs(q[1]) < 1 - 12 / frame.height }) && project(e, end)[1] < top + 0.04 }
  const from = (side: number) => {
    const turn = o.turn + side * degrees * Math.PI / 180, v = { ...fit(r, turn, o.tilt, fov, frame), turn, tilt: o.tilt }; v.far = Math.max(v.far, o.far) * 1.06
    for (let k = 0; k < 24; k++) { let ok = true; for (let i = 0; i < 16 && ok; i++) ok = inside(mixOrbit(v, o, i / 16)); if (ok) break; v.far *= 1.03 }
    return v
  }
  const a = from(1), b = from(-1); return a.far <= b.far ? a : b
}

/** The camera for following the marker up the climb, in even steps of time. */
export interface Track { secs: number; turn: number[]; focus: Vec[]; lift: number[] }
/** Follows the marker from high behind. The direction is averaged over many seconds, so hairpins pass under a camera that hardly turns. */
export function track(r: Road3, shares: number[], secs: number): Track {
  const n = shares.length - 1, step = secs / n, spots = shares.map(v => placeOn(r, v)), axis = (i: number) => calmer(spots.map(p => p[i]!), 2.2 / step), x = axis(0), y = axis(1), z = axis(2), reach = Math.round(4.5 / step)
  let turn = x.map((_, i) => { const a = Math.max(0, i - reach), b = Math.min(n, i + reach); return Math.atan2(z[b]! - z[a]!, x[b]! - x[a]!) })
  for (let i = 1; i <= n; i++) { while (turn[i]! - turn[i - 1]! > Math.PI) turn[i]! -= 2 * Math.PI; while (turn[i]! - turn[i - 1]! < -Math.PI) turn[i]! += 2 * Math.PI }
  const raw = turn, limit = 12 * Math.PI / 180 * step
  for (let wide = 2; wide < secs; wide *= 1.25) { turn = calmer(raw, wide / step); if (turn.every((v, i) => !i || Math.abs(v - turn[i - 1]!) <= limit)) break }
  const focus = x.map((v, i): Vec => [v, y[i]!, z[i]!])
  // Where a wall stands close to the camera, the camera goes over it, and starts to climb well before.
  const need = focus.map((f, i) => { const at = behind(f, turn[i]!, 0).at; return Math.max(0, ...r.few.map(q => { const d = Math.hypot(q[0] - at[0], q[2] - at[2]); return d < 9 ? (q[1] + 3 - at[1]) * ease((9 - d) / 5) : 0 })) })
  const hold = Math.round(3 / step), wide = need.map((_, i) => Math.max(...need.slice(Math.max(0, i - hold), i + hold + 1)))
  return { secs, turn, focus, lift: calmer(wide, 1.8 / step) }
}
const behind = (f: Vec, turn: number, lift: number): Pose => { const dx = Math.cos(turn), dz = Math.sin(turn), back = 44; return { at: [f[0] - dx * back, f[1] + 25 + lift, f[2] - dz * back], to: [f[0] + dx * 5, f[1] + lift * 0.6, f[2] + dz * 5], fov: 24 } }
export function trackPose(t: Track, share: number): Pose {
  const n = t.focus.length - 1, v = clamp(share, 0, 1) * n, i = Math.min(n - 1, Math.floor(v)), f = v - i
  return behind(mixVec(t.focus[i]!, t.focus[i + 1]!, f), mix(t.turn[i]!, t.turn[i + 1]!, f), mix(t.lift[i]!, t.lift[i + 1]!, f))
}
