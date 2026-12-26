// The roads around the made-up town that the made-up riders live in: crossings in kilometers east and north of home, and the loops they ride.
// A ride only knows how far it has gone, so each loop gives a position for a distance. Loops share roads, as real ones do.
type P = readonly [east: number, north: number]
const AT: Record<string, P> = {
  H: [0, 0], A: [2.2, 1.4], B: [5.2, 2.2], C: [8.6, 1.2], D: [11.8, 3.4], E: [13.5, 7.2], F: [10.6, 9.4], G: [6.8, 8], I: [3.6, 6.2], J: [.8, 5], K: [-2.6, 3.6], L: [-5.8, 5.4], M: [-9.4, 3.8], N: [-11.6, .2],
  O: [-9.8, -4.2], P: [-5.6, -5.8], Q: [-2.2, -3.4], R: [1.6, -4.6], S: [5.4, -5.2], T: [9.2, -3.8], U: [-1.4, 9.4], V: [3, 11.2], W: [-6.2, 9.8], X: [-12.4, 7.6], Y: [1.2, -9.2], Z: [-4.6, -10], a: [7.4, -9.4], b: [12.9, -1]
}
/** The first letters are the same within a name, up to where its climbs are, so a climb is always the same road. */
const LOOPS: Record<string, string[]> = {
  'River loop': ['HABCDFGIAH', 'HABCDFGIJKH', 'HABCDFGVUJH', 'HABCDEFGVUJKH', 'HABCDFGVUWLKH'],
  'Lake loop': ['HQRSTbCBAH', 'HQRYaTbCAH', 'HQPZYaTCBAH', 'HQPZYaTbCBAH', 'HRSaTbDGIAH'],
  'Out and back': ['HKLMNOPQH', 'HKLMNOPQRH', 'HKLMNOPZQH', 'HKLMNOPZYRH', 'HKLMNOPZYaSRH']
}
const BEND = [[.055, 1.7], [-.035, 3.1], [.022, 5.3]] as const, STEP = 24
const roads = new Map<string, P[]>()
/** The road between two crossings. It bends a little, always in the same way, from either end. */
function roadBetween(a: string, b: string): P[] {
  const key = a < b ? a + b : b + a, turn = key !== a + b; let had = roads.get(key)
  if (!had) {
    const p = AT[key[0]!]!, q = AT[key[1]!]!, dx = q[0] - p[0], dy = q[1] - p[1], odd = (key.charCodeAt(0) * 7 + key.charCodeAt(1) * 13) % 17 / 17 * 6.28
    roads.set(key, had = Array.from({ length: STEP + 1 }, (_, i) => { const t = i / STEP, off = Math.sin(Math.PI * t) * BEND.reduce((s, [size, turns]) => s + size * Math.sin(turns * 2 * t + odd * turns), 0); return [p[0] + dx * t - dy * off, p[1] + dy * t + dx * off] as const }))
  }
  return turn ? [...had].reverse() : had
}
interface Loop { at: P[]; far: number[] }
const loops = new Map<string, Loop[]>()
function loopsOf(name: string): Loop[] {
  let had = loops.get(name)
  if (!had) loops.set(name, had = LOOPS[name]!.map(way => {
    // At the end the same loop starts again.
    const once = [...way].slice(1).flatMap((c, i) => roadBetween(way[i]!, c).slice(i ? 1 : 0)), at = way.endsWith('H') ? [...once, ...once.slice(1)] : [...once, ...roadBetween('J', 'H').slice(1), ...once.slice(1)], far = [0]
    for (let i = 1; i < at.length; i++) far.push(far[i - 1]! + 1000 * Math.hypot(at[i]![0] - at[i - 1]![0], at[i]![1] - at[i - 1]![1])); return { at, far }
  }))
  return had
}
const longOf = (name: string, i: number) => { const l = loopsOf(name)[i]!; return l.far[(l.at.length - 1) / 2 | 0]! }
/** Meters around each loop, for checking. */
export const loopLengths = (name: string) => loopsOf(name).map((_, i) => longOf(name, i))
export const hasLoops = (name: string) => Object.hasOwn(LOOPS, name)
/** Meters north and east of home after each distance of a ride. The loop whose length fits the whole ride best is taken. */
export function alongLoop(name: string, meters: ArrayLike<number>): { north: Float64Array; east: Float64Array } {
  const n = meters.length, whole = meters[n - 1]!, all = loopsOf(name), pick = all.map((_, i) => i).reduce((a, b) => Math.abs(longOf(name, b) - whole) < Math.abs(longOf(name, a) - whole) ? b : a), { at, far } = all[pick]!, north = new Float64Array(n), east = new Float64Array(n)
  for (let i = 0, k = 1; i < n; i++) { const d = meters[i]!; while (k < far.length - 1 && far[k]! < d) k++; const f = Math.min(1, (d - far[k - 1]!) / (far[k]! - far[k - 1]!)), p = at[k - 1]!, q = at[k]!; east[i] = 1000 * (p[0] + (q[0] - p[0]) * f); north[i] = 1000 * (p[1] + (q[1] - p[1]) * f) }
  return { north, east }
}
