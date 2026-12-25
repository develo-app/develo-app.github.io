// Illustrative relief. Only the road itself has measured elevations. Construct a
// surface in local coordinates, keeping a clear corridor below the road deck.
import { onGrid } from '../calc/land.ts'
import { clamp, ease, fit, poseOf, type Frame, type Orbit, type Road3, type Vec } from './climb3d-road.ts'
import type { Land } from './land.ts'

// A deterministic field gives the same spurs and hollows after rotating or resizing.
function noise(x: number, z: number) {
  const i = Math.floor(x), j = Math.floor(z), a = ease(x - i), b = ease(z - j)
  function value(u: number, v: number) {
    const n = Math.sin(127.1 * u + 311.7 * v) * 43758.5453
    return 2 * (n - Math.floor(n)) - 1
  }
  const row = (v: number) => value(i, v) * (1 - a) + value(i + 1, v) * a
  return row(j) * (1 - b) + row(j + 1) * b
}

export function relief(r: Road3) {
  const cell = 0.56, rim = 23, [x0, , z0] = r.box.lo, [x1, top, z1] = r.box.hi
  const cols = Math.ceil((x1 - x0 + 2 * rim) / cell) + 1, rows = Math.ceil((z1 - z0 + 2 * rim) / cell) + 1
  const positions = new Float32Array(rows * cols * 3), triangles: number[] = []
  // Smooth between adjacent hairpins. The nearest low stretch caps the surface
  // even if the closest road in plan view is much higher.
  const samples = r.few, shoulder = r.width * 0.5 + cell
  for (let j = 0; j < rows; j++) for (let i = 0; i < cols; i++) {
    const x = x0 - rim + i * cell, z = z0 - rim + j * cell, k = j * cols + i
    let near = Infinity, roof = Infinity, weight = 0, value = 0
    for (const p of samples) {
      const dx = x - p[0], dz = z - p[2], d2 = dx * dx + dz * dz
      if (d2 < near) near = d2
      if (d2 > 1600) continue
      const w = (1 - d2 / 1600) ** 2 / ((d2 + 6) ** 2)
      weight += w; value += w * p[1]
      roof = Math.min(roof, p[1] - 0.36 + Math.max(0, Math.sqrt(d2) - shoulder) * 0.85)
    }
    const d = Math.sqrt(near)
    // Broad folds and finer ridges give the model a shaded, topographic surface.
    const u = x + 3 * noise(x / 13, z / 10), v = z + 3 * noise(z / 15, x / 12)
    const ridge = noise(u / 10, v / 12), detail = noise(u / 5, v / 6) + .5 * noise(u / 2, v / 3)
    const rough = (.22 * ridge + .09 * detail) * ease((d - 1) / 4)
    const fall = 1 - ease((d - 1) / (rim - 6 + 3.7 * ridge + 1.2 * detail))
    const h = value / (weight || 1) - .5
    const y = Math.min(roof, h + Math.min(h, 8) * rough)
    positions.set([x, clamp(y * fall, 0, top), z], k * 3)
    if (i && j) {
      const a = k - cols - 1, b = k - cols, c = k - 1
      if (positions[k * 3 + 1] || positions[a * 3 + 1] || positions[b * 3 + 1] || positions[c * 3 + 1])
        triangles.push(a, c, b, c, k, b)
    }
  }
  return { positions, triangles }
}

export interface RealRelief { positions: Float32Array; uvs: Float32Array; triangles: number[]; /** The height of the land in the picture. */ ground: (x: number, z: number) => number; /** The lowest and highest point. */ low: number; high: number; /** Where the lines of equal elevation start. */ sea: number }
/** The real land at the scale of the road. The two sources never agree to the meter, so the land is raised or lowered near the road until the road lies on it. */
export function realRelief(r: Road3, land: Land): RealRelief {
  const { area } = land.grid, [x0, z0] = r.spot(area.north, area.west), [x1, z1] = r.spot(area.south, area.east), cell = Math.max(.42, Math.max(x1 - x0, z1 - z0) / 250), cols = Math.round((x1 - x0) / cell) + 1, rows = Math.round((z1 - z0) / cell) + 1
  const raw = (x: number, z: number) => { const [lat, lng] = r.place(x, z); return r.level(onGrid(land.grid, lat, lng) - land.foot) }, f = r.few, off = f.map(p => p[1] - raw(p[0], p[2]))
  const positions = new Float32Array(rows * cols * 3), uvs = new Float32Array(rows * cols * 2), triangles: number[] = [], reach = 15, shoulder = r.width * .5 + cell * 1.1; let low = Infinity, high = -Infinity
  for (let j = 0; j < rows; j++) for (let i = 0; i < cols; i++) {
    const x = x0 + (x1 - x0) * i / (cols - 1), z = z0 + (z1 - z0) * j / (rows - 1), k = j * cols + i; let near = Infinity, roof = Infinity, beside = 0, sum = 0, all = 0
    for (let s = 1; s < f.length; s++) {
      const p = f[s - 1]!, q = f[s]!, ex = q[0] - p[0], ez = q[2] - p[2], t = clamp(((x - p[0]) * ex + (z - p[2]) * ez) / (ex * ex + ez * ez || 1), 0, 1), d2 = (p[0] + ex * t - x) ** 2 + (p[2] + ez * t - z) ** 2; if (d2 > reach * reach) continue
      const d = Math.sqrt(d2), w = (1 - d / reach) ** 2 / (d2 + .4); sum += w * (off[s - 1]! + (off[s]! - off[s - 1]!) * t); all += w; const y = p[1] + (q[1] - p[1]) * t; if (d < near) { near = d; beside = y }
      if (d < shoulder) roof = Math.min(roof, y - .3)
    }
    // Beside the nearest stretch of road the land may rise like a steep cutting, but it never covers the road.
    if (near < shoulder + 3) roof = Math.min(roof, beside - .3 + Math.max(0, near - shoulder) * 2.2)
    const y = Math.min(roof, raw(x, z) + (all ? sum / all * (1 - ease((near - 2) / (reach - 2))) : 0)); positions.set([x, y, z], k * 3); uvs.set([i / (cols - 1), 1 - j / (rows - 1)], k * 2); if (y < low) low = y; if (y > high) high = y
    if (i && j) { const a = k - cols - 1, b = k - cols, c = k - 1; triangles.push(a, c, b, c, k, b) }
  }
  const ground = (x: number, z: number) => {
    const u = (x - x0) / (x1 - x0) * (cols - 1), v = (z - z0) / (z1 - z0) * (rows - 1); if (u < 0 || v < 0 || u > cols - 1 || v > rows - 1) return -Infinity
    const i = Math.min(cols - 2, Math.floor(u)), j = Math.min(rows - 2, Math.floor(v)), a = u - i, b = v - j, at = (m: number, n: number) => positions[(n * cols + m) * 3 + 1]!; return (at(i, j) * (1 - a) + at(i + 1, j) * a) * (1 - b) + (at(i, j + 1) * (1 - a) + at(i + 1, j + 1) * a) * b
  }
  return { positions, uvs, triangles, ground, low, high, sea: r.level(-land.foot) }
}
/** Whether the land stands between the camera and a point. */
export function behindLand(ground: (x: number, z: number) => number, at: Vec, p: Vec): boolean {
  for (let i = 1; i < 60; i++) { const t = i / 60, y = at[1] + (p[1] - at[1]) * t; if (ground(at[0] + (p[0] - at[0]) * t, at[2] + (p[2] - at[2]) * t) > y + .5) return true } return false
}
/** The height the camera needs, so that it stays above the land and still sees the point it looks at. */
export function liftOver(ground: (x: number, z: number) => number, at: Vec, to: Vec): number {
  let y = Math.max(at[1], ground(at[0], at[2]) + 2.5); for (let i = 1; i < 30; i++) { const t = i / 36, h = ground(at[0] + (to[0] - at[0]) * t, at[2] + (to[2] - at[2]) * t) + .7; if (Number.isFinite(h)) y = Math.max(y, (h - to[1] * t) / (1 - t)) } return Math.min(y, at[1] + 70)
}
/** The view from which most of the road can be seen over the hills in front of it. */
export function openView(r: Road3, ground: RealRelief['ground'], best: Orbit, fov: number, f: Frame): Orbit {
  const some = r.few.filter((_, i) => i % 6 === 0); let top = fit(r, best.turn, best.tilt, fov, f), most = -1
  for (const turn of [0, .5, -.5, 1, -1]) for (let tilt = best.tilt; tilt < 1.12; tilt += .08) { const o = fit(r, best.turn + turn, tilt, fov, f), at = poseOf(o, fov).at, seen = some.filter(p => !behindLand(ground, at, [p[0], p[1] + .5, p[2]])).length / some.length - Math.abs(turn) * .06 - (tilt - best.tilt) * .22; if (seen > most + 1e-6) { most = seen; top = o } }
  return top
}
