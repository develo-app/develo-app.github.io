import type { RideSummary } from './evaluate.ts'
import { FINE, pack, unpack } from './lines.ts'
import { mean } from './stats.ts'
import type { Stream } from './windows.ts'

export const BIN = 30
export interface PowerRange { low: number; high: number }
export interface StretchReading { start: number; secs: number; watts: number; hr: number }

/** The same lower-inclusive, upper-exclusive limits as Easy on the power zone chart.
 * Expressed here as inclusive whole watts so the range can be edited directly. */
export function enduranceRange(ftp: number): PowerRange | null {
  if (!Number.isFinite(ftp) || ftp <= 0) return null
  const low = Math.ceil(55 * ftp / 100), high = Math.ceil(75 * ftp / 100) - 1
  return high > low ? { low, high } : null
}

export function enduranceRide(r: RideSummary) {
  return !!r.facts && !r.race && !r.commute && !r.intervalTag && !r.facts.workout && r.facts.secs >= 1800
}

// Keep paired readings on the same clock. A gap in either channel invalidates
// just that channel. The regular chart may have been downsampled differently.
export function enduranceTrace(s: Stream) {
  const samples: number[] = []
  for (let a = 0; a + BIN <= s.watts.length; a += BIN) {
    let w = 0, hr = 0
    for (let i = a; i < a + BIN; i++) {
      w += s.watts[i]! >= 0 ? s.watts[i]! : NaN
      hr += s.hr[i]! > 0 ? s.hr[i]! : NaN
    }
    samples.push(w / BIN, hr / BIN)
  }
  return pack(samples)
}

function samples(r: RideSummary) {
  const { trace, secs } = r.facts!, n = Math.floor(secs / BIN)
  if (trace.endurance?.length === n * 4) {
    const pairs = unpack(trace.endurance)
    return Array.from({ length: n }, (_, i) => ({ w: pairs[i * 2]!, hr: pairs[i * 2 + 1]! }))
  }
  // Older local files have five-second power but no paired heart-rate series.
  if (!trace.fine || trace.fine.length < n * 2 * BIN / FINE) return []
  const fine = unpack(trace.fine), step = BIN / FINE
  return Array.from({ length: n }, (_, i) => ({ w: Math.round(mean(fine.slice(i * step, (i + 1) * step))), hr: NaN }))
}

type Sample = { w: number; hr: number }
function reading(bins: Sample[], start: number, count: number): StretchReading {
  const x = bins.slice(start, start + count)
  return { start: start * BIN, secs: count * BIN, watts: mean(x.map(v => v.w)), hr: mean(x.map(v => v.hr)) }
}

function longest(bins: Sample[], kinds: number[], match: number) {
  let best = 0, end = 0, run = 0
  for (let i = 0; i < kinds.length; i++) {
    run = kinds[i] === match ? run + 1 : 0
    if (run > best) { end = i + 1; best = run }
  }
  return best ? reading(bins, end - best, best) : null
}

// Non-overlapping triples of minutes, independent of the existing steady-window
// detector, which screens out rising heart rate. No power or pulse gaps allowed.
function compareHalves(bins: Sample[], kinds: number[]) {
  const early: StretchReading[] = [], late: StretchReading[] = []
  const skip = 600 / BIN, len = 180 / BIN, half = Math.floor((bins.length - skip) / (2 * len)) * len
  if (half < 2 * len) return null
  for (let i = skip; i < skip + 2 * half; i += len) {
    if (!kinds.slice(i, i + len).every(k => k === 1)) continue
    const w = bins.slice(i, i + len).map(x => x.w)
    if (Math.max(...w) - Math.min(...w) > 15) continue
    const v = reading(bins, i, len)
    if (Number.isFinite(v.hr)) (i < skip + half ? early : late).push(v)
  }
  // Sorted matching maximizes the number of pairs within the watt tolerance.
  const order = (a: StretchReading, b: StretchReading) => a.watts - b.watts
  early.sort(order); late.sort(order)
  const pairs: { early: StretchReading; late: StretchReading }[] = []
  let i = 0, j = 0
  while (i < early.length && j < late.length) {
    const a = early[i]!, b = late[j]!
    if (a.watts < b.watts - 5) i++
    else if (b.watts < a.watts - 5) j++
    else { pairs.push({ early: a, late: b }); i++; j++ }
  }
  if (pairs.length < 2) return null
  const summary = (k: 'early' | 'late') => ({ hr: Math.round(mean(pairs.map(p => p[k].hr))), watts: Math.round(mean(pairs.map(p => p[k].watts))) })
  const first = summary('early'), last = summary('late')
  return { first, last, difference: last.hr - first.hr, pairs }
}

export function enduranceReview(r: RideSummary, range = enduranceRange(r.ftp)) {
  if (!enduranceRide(r) || !range || !Number.isFinite(range.low) || !Number.isFinite(range.high) || range.low < 1 || range.high <= range.low) return null
  const bins = samples(r)
  const kinds = bins.map(v => !Number.isFinite(v.w) || v.w < 0 ? -1 : v.w < range.low ? 0 : v.w <= range.high ? 1 : 2)
  const seconds = (k: number) => BIN * kinds.filter(v => v === k).length
  const below = seconds(0), inside = seconds(1), above = seconds(2), total = below + inside + above
  if (!total) return null
  return { range, below, inside, above, total, missing: r.facts!.secs - total,
    longest: longest(bins, kinds, 1), high: longest(bins, kinds, 2),
    pulse: compareHalves(bins, kinds), paired: !!r.facts!.trace.endurance }
}
