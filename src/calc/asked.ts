// Looks in a recording for the workout the plan asked for. The general search in workouts.ts has to tell every format apart, so
// it needs power above a share of FTP. Here the format, its rests and its power are known, so intervals that were uneven, or
// ridden with an FTP that is too high, can still be found.
import type { RideSummary } from './evaluate.ts'
import type { Facts } from './facts.ts'
import { blockSeconds, isDecreasing, LIBRARY, workoutTitle, type WorkoutId } from './library.ts'
import { FINE, unpack } from './lines.ts'
import { finite, mean, sum } from './stats.ts'
import type { Block, Workout } from './workouts.ts'

/** `watts` is null for a workout by feel. */
export interface Prescribed { workout: WorkoutId; watts: number | null; blocks: number }
/** Judgments, checked on made-up rides: the least share of the planned power, less when it was only a guide, the most power in the rests
    and right before and after the workout, compared with the efforts beside them, the share of the time in an effort that may be below 70% of its power, and how far apart the efforts may be. */
export const ASKED = { least: 0.85, leastFeel: 0.8, rest: 0.8, edge: 0.88, edgeSecs: 45, weak: 0.7, weakShare: 0.15, apart: 1.2 }

/** The seconds of each effort in one interval or set, from its start. */
function efforts(id: WorkoutId, index: number): [number, number][] {
  const phases = (LIBRARY[id].sequence[index] ?? LIBRARY[id].sequence[0]!).phases, out: [number, number][] = []; let t = 0
  for (const [secs, kind] of phases) { if (kind !== 'short' && kind !== 'recovery' && kind !== 'float') out.push([t, t + secs]); t += secs }
  return out
}
const restBefore = (id: WorkoutId, index: number) => sum((LIBRARY[id].sequence[index] ?? LIBRARY[id].sequence[0]!).before.map(([s]) => s)) + (id === '30/15' && index ? 15 : 0)

/** Places `n` intervals or sets where their power stands out most from the rests between them. Times are in steps of 5 seconds. */
function place(total: Float64Array, bins: number, id: WorkoutId, n: number): { start: number; length: number; w: number }[] | null {
  const avg = (a: number, b: number) => b > a ? (total[b]! - total[a]!) / (b - a) : 0
  const parts = Array.from({ length: n }, (_, i) => ({ length: Math.round(blockSeconds(id, i) / FINE), on: efforts(id, i).map(([a, b]) => [Math.round(a / FINE), Math.round(b / FINE)] as const), rest: restBefore(id, i) / FINE }))
  const work = (i: number, t: number) => { const { on } = parts[i]!; let s = 0, k = 0; for (const [a, b] of on) { s += total[t + b]! - total[t + a]!; k += b - a } return s / k }
  let score = Float64Array.from({ length: bins }, (_, t) => t + parts[0]!.length <= bins ? work(0, t) : -Infinity); const from: Int32Array[] = []
  for (let i = 1; i < n; i++) {
    const { length, rest } = parts[i]!, before = parts[i - 1]!.length, low = Math.max(2, Math.round(0.6 * rest)), high = Math.round(1.6 * rest) + 12, next = new Float64Array(bins).fill(-Infinity), back = new Int32Array(bins).fill(-1)
    for (let t = before + low; t + length <= bins; t++) {
      let best = -Infinity, at = -1
      for (let gap = low; gap <= high && t - gap - before >= 0; gap++) { const s = t - gap - before, v = score[s]! - avg(t - gap, t); if (v > best) { best = v; at = s } }
      if (at >= 0) { next[t] = best + work(i, t); back[t] = at }
    }
    score = next; from.push(back)
  }
  let t = score.reduce((a, v, i) => v > score[a]! ? i : a, 0); if (!Number.isFinite(score[t]!)) return null
  const out = [{ start: t, length: parts[n - 1]!.length, w: work(n - 1, t) }]
  for (let i = n - 1; i > 0; i--) { t = from[i - 1]![t]!; out.unshift({ start: t, length: parts[i - 1]!.length, w: work(i - 1, t) }) }
  return out
}

/** The planned workout as it was ridden, or null when at least two of its intervals, and half of them, cannot be found. `ftp` stands in when there
    was no target. Sprints are too short for power kept every 5 seconds. */
export function findAsked(f: Facts, p: Prescribed, ftp: number): Workout | null {
  const r = LIBRARY[p.workout]; if (!f.trace.fine || r.sprint) return null
  const watts = p.watts ?? r.start * ftp, least = (p.watts ? ASKED.least : ASKED.leastFeel) * watts; if (!(watts > 0)) return null
  const w = unpack(f.trace.fine).map(v => Number.isFinite(v) ? v : 0), total = new Float64Array(w.length + 1); w.forEach((v, i) => { total[i + 1] = total[i]! + v })
  const avg = (a: number, b: number) => { const x = Math.max(0, a), y = Math.min(w.length, b); return y > x ? (total[y]! - total[x]!) / (y - x) : 0 }, edge = ASKED.edgeSecs / FINE
  for (let n = Math.min(p.blocks, r.blocks); n >= Math.max(2, Math.ceil(p.blocks / 2)); n--) {
    const found = place(total, w.length, p.workout, n); if (!found) continue
    const [first, last] = [found[0]!, found.at(-1)!]
    if (found.some(v => v.w < least) || !isDecreasing(p.workout) && Math.max(...found.map(v => v.w)) > ASKED.apart * Math.min(...found.map(v => v.w))) continue
    if (found.some((v, i) => i > 0 && avg(found[i - 1]!.start + found[i - 1]!.length, v.start) > ASKED.rest * Math.min(v.w, found[i - 1]!.w))) continue
    // A steady ride has the same power before and after, so the first and the last effort have to stand out too.
    if (avg(first.start - edge, first.start) > ASKED.edge * first.w || avg(last.start + last.length, last.start + last.length + edge) > ASKED.edge * last.w) continue
    const blocks = found.map((v, i): Block | null => {
      const on = efforts(p.workout, i).map(([a, b]) => w.slice(v.start + Math.round(a / FINE), v.start + Math.round(b / FINE))), all = on.flat()
      if (all.filter(x => x < ASKED.weak * v.w).length > ASKED.weakShare * all.length) return null
      const beats = finite(f.trace.hr.slice(Math.floor(v.start * FINE / f.trace.step), Math.ceil((v.start + v.length) * FINE / f.trace.step)))
      return { start: v.start * FINE, secs: blockSeconds(p.workout, i), w: v.w, hr: beats.length ? Math.max(...beats) : NaN, reps: p.workout === '30/15' ? on.filter(x => mean(x) >= least).length : 1 }
    })
    if (blocks.every(b => b !== null)) return { id: p.workout, kind: r.kind, label: workoutTitle(p.workout, n), blocks }
  }
  return null
}

/** Whether the power of a ride rules out that the planned workout was ridden: its best few minutes stay well below an interval or set. */
export function ruledOut(f: Facts, p: Prescribed, ftp: number): boolean {
  const r = LIBRARY[p.workout]; if (r.sprint) return false
  const watts = p.watts ?? r.start * ftp, secs = blockSeconds(p.workout, 0), on = sum(efforts(p.workout, 0).map(([a, b]) => b - a)) / secs, average = watts * (on + (1 - on) / 2)
  const best = f.efforts.filter(e => e.secs <= secs && e.secs >= 60).at(-1); return !best || best.watts < ASKED.leastFeel * average
}

const found = new WeakMap<RideSummary, { key: string; ride: RideSummary }>()
/** The ride with the planned workout filled in, when it can be found. A recognized format of its own stays as it is. */
export function withAsked(ride: RideSummary, p: Prescribed, ftp: number): RideSummary {
  if (!ride.facts || ride.race || ride.commute || ride.facts.workout?.id) return ride
  const key = JSON.stringify([p.workout, p.watts, p.blocks, p.watts ? 0 : ftp]), was = found.get(ride); if (was?.key === key) return was.ride
  const workout = findAsked(ride.facts, p, ftp), next = workout ? { ...ride, facts: { ...ride.facts, workout } } : ride
  found.set(ride, { key, ride: next }); return next
}
