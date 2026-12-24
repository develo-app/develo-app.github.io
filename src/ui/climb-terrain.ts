// Illustrative relief. Only the road itself has measured elevations. Construct a
// surface in local coordinates, keeping a clear corridor below the road deck.
import { clamp, ease, type Road3 } from './climb3d-road.ts'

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
