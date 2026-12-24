// Rides that would spoil a list: the same ride recorded twice, and power that can't be right.
import type { RideSummary } from './evaluate.ts'
import { wrongPower } from './profile.ts'

const startOf = (r: RideSummary) => r.start ? Date.parse(`${r.start.slice(0, 19)}Z`) / 1000 : NaN, lengthOf = (r: RideSummary) => r.facts?.secs ?? r.basics?.secs ?? r.minutes * 60
/** More is known about a ride with power, then one with heart rate, then one from intervals.icu, whose id, race mark, and tags a file lacks, then a longer one. */
const worth = (r: RideSummary) => [r.facts ? 1 : 0, Number.isFinite(r.facts?.hr ?? r.basics?.hr) ? 1 : 0, r.id.startsWith('file-') ? 0 : 1, lengthOf(r)] as const
const fuller = (a: RideSummary, b: RideSummary) => { const x = worth(a), y = worth(b), i = [0, 1, 2, 3].find(k => x[k] !== y[k]); return i === undefined || x[i]! >= y[i]! ? a : b }

/** Of two recordings that share at least half of the shorter one's time, keeps the one that says more. */
export function withoutCopies(rides: readonly RideSummary[]): RideSummary[] {
  const sorted = rides.filter(r => Number.isFinite(startOf(r))).sort((a, b) => startOf(a) - startOf(b)), drop = new Set<RideSummary>()
  sorted.forEach((a, i) => {
    for (let j = i + 1; j < sorted.length && !drop.has(a); j++) {
      const b = sorted[j]!, shared = Math.min(startOf(a) + lengthOf(a), startOf(b) + lengthOf(b)) - startOf(b); if (shared <= 0) break
      if (!drop.has(b) && shared >= 0.5 * Math.min(lengthOf(a), lengthOf(b))) drop.add(fuller(a, b) === a ? b : a)
    }
  })
  return rides.filter(r => !drop.has(r))
}

/** Takes best efforts that can't be right out of every list and chart at once. */
export function withoutSpikes(rides: RideSummary[]): RideSummary[] {
  const { impossible, spiked } = wrongPower(rides)
  return rides.map(r => !r.facts || !impossible.has(r.id) && !spiked.has(r.id) ? r : { ...r, facts: { ...r.facts, efforts: impossible.has(r.id) ? [] : r.facts.efforts.filter(e => e.secs > 60) } })
}
