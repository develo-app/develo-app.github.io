import type { Climb } from './climbs.ts'
import { sectionValue } from './climb-splits.ts'
import { FINE, unpack } from './lines.ts'

interface Sample { t: number; w: number }
export interface Power { samples: Sample[]; finish: number; fine: boolean }

export function replayPower<T extends { climb: Climb; fine?: string | null }>({ climb, fine }: T): Power {
  const { start, end } = climb, { secs, watts } = climb.detail!
  const offset = secs[0]!, finish = secs.at(-1)! - offset
  if (fine === null) return { samples: [], finish, fine: false }
  // Five-second averages use riding time. Only use complete buckets inside this climb,
  // and only if riding seconds and elapsed seconds agree (no stops or truncated ends).
  // Matching the start and finish gates rounds the two stream indices independently.
  if (fine && offset === 0 && Math.abs(finish - (end - start)) < 1 && start >= 0) {
    const first = Math.ceil(start / FINE), last = Math.floor((end + 1) / FINE)
    if (last > first && last * 2 <= fine.length) {
      const samples = unpack(fine.slice(2 * first, 2 * last)).map((w, i) => ({
        t: (first + i) * FINE + (FINE - 1) / 2 - start, w,
      }))
      if (samples.some(p => Number.isFinite(p.w))) {
        samples.unshift({ t: 0, w: samples[0]!.w })
        samples.push({ t: finish, w: samples.at(-1)!.w })
        return { samples, finish, fine: true }
      }
    }
  }
  const samples: Sample[] = []
  for (let i = 0; i < secs.length; i++) {
    const t = secs[i]! - offset
    if (!Number.isFinite(t) || t < 0 || t > finish || t < (samples.at(-1)?.t ?? 0)) continue
    // Keep the last sample for repeated timestamps, as the replay does.
    if (samples.at(-1)?.t === t) samples.pop()
    samples.push({ t, w: Number.isFinite(watts[i]) ? watts[i]! : NaN })
  }
  return { samples, finish, fine: false }
}

/** Only seconds with a usable reading contribute to a mean. Zero power is a reading. */
export interface Mean { value: number; seconds: number }
export interface Averages { seconds: number; power?: Mean; pulse?: Mean }
const mean = (total: number, seconds: number) => seconds > 0 ? { value: total / seconds, seconds } : undefined

/** Average saved bins over [start, end). Keep partial bins in proportion to their
 * overlap. Two prefix sums keep dragging cheap even on a long one-second recording. */
export function binAverage(values: number[], step: number, origin = 0, minimum = 0) {
  const sums = new Float64Array(values.length + 1), counts = new Float64Array(sums.length)
  for (let i = 0; i < values.length; i++) {
    const v = values[i]!, valid = Number.isFinite(v) && v >= minimum
    sums[i + 1] = sums[i]! + (valid ? v : 0)
    counts[i + 1] = counts[i]! + Number(valid)
  }
  const at = (a: Float64Array, t: number) => {
    const x = Math.max(0, Math.min(values.length, (t - origin) / step))
    const i = Math.floor(x)
    return i === values.length ? a[i]! : a[i]! + (x - i) * (a[i + 1]! - a[i]!)
  }
  return (start: number, end: number): Mean | undefined => {
    if (!(Number.isFinite(step) && step > 0 && end > start)) return
    return mean((at(sums, end) - at(sums, start)) * step, (at(counts, end) - at(counts, start)) * step)
  }
}

/** Integrate the plotted profile in elapsed time, clipping the first and last
 * segment. There is no line through a gap and no extrapolation past either end. */
function profileAverage(samples: Sample[], start: number, end: number, minimum: number) {
  let total = 0, seconds = 0
  for (let i = 1; i < samples.length; i++) {
    const a = samples[i - 1]!, b = samples[i]!
    if (a.t >= end) break
    const left = Math.max(start, a.t), right = Math.min(end, b.t)
    if (!(right > left && Number.isFinite(a.w) && Number.isFinite(b.w) && Math.min(a.w, b.w) >= minimum)) continue
    const mid = ((left + right) / 2 - a.t) / (b.t - a.t)
    total += (right - left) * (a.w + mid * (b.w - a.w))
    seconds += right - left
  }
  return mean(total, seconds)
}

/** The replay uses a shared clock. The profile uses a shared piece of road,
 * so convert both gates with this rider's own clock before doing any arithmetic. */
export function attemptAverages(climb: Climb, line: Power, virtual = false) {
  const { secs, hr } = climb.detail!, offset = secs[0]!
  const pulse: Sample[] = []
  if (!virtual && hr.length === secs.length) secs.forEach((value, i) => {
    const t = value - offset
    if (!Number.isFinite(t) || t < (pulse.at(-1)?.t ?? 0) || t > line.finish) return
    if (t === pulse.at(-1)?.t) pulse.pop()
    pulse.push({ t, w: hr[i]! })
  })
  // The first and last plotted points only extend the line to the edges of the
  // chart. The middle points represent complete, unsmoothed five-second buckets.
  const bins = line.fine ? binAverage(line.samples.slice(1, -1).map(v => v.w), FINE,
    line.samples[1]!.t - (FINE - 1) / 2) : undefined
  function time(from: number, to: number): Averages {
    const start = Math.max(0, from), end = Math.min(to, line.finish)
    if (!(end > start)) return { seconds: 0 }
    return {
      seconds: end - start,
      power: bins ? bins(start, end) : profileAverage(line.samples, start, end, 0),
      pulse: profileAverage(pulse, start, end, 1),
    }
  }
  const gate = (share: number) => sectionValue(secs, share) - offset
  return { time, road: (from: number, to: number) => time(gate(from), gate(to)) }
}
