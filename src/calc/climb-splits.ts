// Each climb records elapsed seconds at evenly spaced points along the road.
// Compare the same fractions of the climb even if the two distances differ slightly.
import type { Climb } from './climbs.ts'

export interface ClimbSection { from: number; to: number; first: number }
export interface ClimbSplit extends ClimbSection {
  second: number
  /** Seconds gained by the first attempt on this section alone. */
  gained: number
}
export interface SectionStats {
  grade: number; watts: number; hr: number
  /** Time-weighted power for each half of the distance. */
  firstHalf: number; secondHalf: number
}

function usable(t: number[] | undefined): t is number[] {
  if (!t || t.length < 3 || t.at(-1)! <= t[0]!) return false
  for (let i = 0; i < t.length; i++) if (!Number.isFinite(t[i]) || t[i]! < 0 || i > 0 && t[i]! < t[i - 1]!) return false
  return true
}

// The usual 60 steps put every other eighth halfway between two samples.
export function sectionValue(values: number[], share: number) {
  if (values.length < 2) return NaN
  const x = share * (values.length - 1), i = Math.floor(x), f = x - i
  const a = values[i]!, b = values[i + 1]!
  if (f < 1e-10) return Number.isFinite(a) ? a : NaN
  if (1 - f < 1e-10) return Number.isFinite(b) ? b : NaN
  return Number.isFinite(a) && Number.isFinite(b) ? a + (b - a) * f : NaN
}

// Round at the shared boundaries so the sections add up to the recorded time.
const elapsed = (t: number[], share: number) => Math.round(sectionValue(t, share) - t[0]!)

/** Eight sections by distance, or fewer when the recording is sparse. */
export function climbSections(a: Climb, max = 8): ClimbSection[] {
  const x = a.detail?.secs
  if (!(Number.isFinite(a.meters) && a.meters > 0 && usable(x))) return []
  const count = Math.min(8, x.length - 1, max)
  return Array.from({ length: count }, (_, i) => {
    const from = i / count, to = (i + 1) / count
    return { from, to, first: elapsed(x, to) - elapsed(x, from) }
  })
}

/** Empty if either attempt is missing the times needed to reconstruct sections. */
export function climbSplits(a: Climb, b: Climb): ClimbSplit[] {
  const y = b.detail?.secs
  if (!(Number.isFinite(b.meters) && b.meters > 0 && usable(y))) return []
  return climbSections(a, y.length - 1).map(r => {
    const second = elapsed(y, r.to) - elapsed(y, r.from)
    return { ...r, second, gained: second - r.first }
  })
}

// Integrate the linear change between readings, clipping each segment to the
// selected distance. Never count missing heart rate as zero, or discard coasting.
function weighted(t: number[], v: number[], from: number, to: number, heart = false) {
  if (v.length !== t.length) return NaN
  const start = from * (t.length - 1), end = to * (t.length - 1)
  let total = 0, seconds = 0
  for (let i = Math.floor(start); i < end; i++) {
    const a = v[i]!, b = v[i + 1]!
    if (!Number.isFinite(a) || !Number.isFinite(b) || Math.min(a, b) < (heart ? 1 : 0)) continue
    const left = Math.max(0, start - i), right = Math.min(1, end - i)
    const duration = (t[i + 1]! - t[i]!) * (right - left)
    total += duration * (a + (b - a) * (left + right) / 2)
    seconds += duration
  }
  return seconds ? total / seconds : NaN
}

/** Estimates from the stored profile. A simulated ride has no measured pulse. */
export function sectionStats(c: Climb, { from, to }: Pick<ClimbSection, 'from' | 'to'>, simulated = false): SectionStats {
  const d = c.detail
  if (!d || !usable(d.secs) || !(0 <= from && from < to && to <= 1))
    return { grade: NaN, watts: NaN, hr: NaN, firstHalf: NaN, secondHalf: NaN }
  const mid = (from + to) / 2
  const grade = c.meters > 0 && d.meters.length > 1 ? 100 * (sectionValue(d.meters, to) - sectionValue(d.meters, from)) / ((to - from) * c.meters) : NaN
  return { grade, watts: weighted(d.secs, d.watts, from, to), hr: simulated ? NaN : weighted(d.secs, d.hr, from, to, true),
    firstHalf: weighted(d.secs, d.watts, from, mid), secondHalf: weighted(d.secs, d.watts, mid, to) }
}
