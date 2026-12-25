// Rides that would spoil a list: the same ride recorded twice, and power that can't be right.
import type { RideSummary } from './evaluate.ts'
import { wrongPower } from './profile.ts'

const secondsOf = (time: string | undefined) => time ? Date.parse(`${time.slice(0, 19)}Z`) / 1000 : NaN, startOf = (r: RideSummary) => secondsOf(r.start), utcOf = (r: RideSummary) => secondsOf(r.startUtc)
const lengthOf = (r: RideSummary) => r.facts?.secs ?? r.basics?.secs ?? r.minutes * 60
/** More is known about a ride with power, then one with heart rate, then one from intervals.icu, whose id, race mark, and tags a file lacks, then a longer one. */
const worth = (r: RideSummary) => [r.facts ? 1 : 0, Number.isFinite(r.facts?.hr ?? r.basics?.hr) ? 1 : 0, r.id.startsWith('file-') ? 0 : 1, lengthOf(r)] as const
const fuller = (a: RideSummary, b: RideSummary) => { const x = worth(a), y = worth(b), i = [0, 1, 2, 3].find(k => x[k] !== y[k]); return i === undefined || x[i]! >= y[i]! ? a : b }

/**
 * Of two recordings that share at least half of the shorter one's time, keeps the one that says more. The starts are compared in
 * UTC when both rides have it, because the local time of a file from a trip can be a guess, and in local time otherwise.
 * `same` has the copies of each ride that is there more than once, with the one that was kept first.
 */
export function sortCopies(rides: readonly RideSummary[]): { kept: RideSummary[]; same: RideSummary[][] } {
  const inUtc = (r: RideSummary) => Number.isFinite(utcOf(r)), into = new Map<RideSummary, RideSummary>()
  for (const [at, skip] of [[utcOf, () => false], [startOf, (a, b) => inUtc(a) && inUtc(b)]] as [typeof utcOf, (a: RideSummary, b: RideSummary) => boolean][]) {
    const sorted = rides.filter(r => Number.isFinite(at(r))).sort((a, b) => at(a) - at(b))
    sorted.forEach((a, i) => {
      for (let j = i + 1; j < sorted.length && !into.has(a); j++) {
        const b = sorted[j]!, shared = Math.min(at(a) + lengthOf(a), at(b) + lengthOf(b)) - at(b); if (shared <= 0) break
        if (!into.has(b) && !skip(a, b) && shared >= 0.5 * Math.min(lengthOf(a), lengthOf(b))) { const best = fuller(a, b); into.set(best === a ? b : a, best) }
      }
    })
  }
  const same = new Map<RideSummary, RideSummary[]>()
  for (const r of into.keys()) { let best = r; while (into.has(best)) best = into.get(best)!; same.set(best, [...same.get(best) ?? [best], r]) }
  return { kept: rides.filter(r => !into.has(r)), same: [...same.values()] }
}
export const withoutCopies = (rides: readonly RideSummary[]): RideSummary[] => sortCopies(rides).kept

/** Takes best efforts that can't be right out of every list and chart at once. */
export function withoutSpikes(rides: RideSummary[]): RideSummary[] {
  const { impossible, spiked } = wrongPower(rides)
  return rides.map(r => !r.facts || !impossible.has(r.id) && !spiked.has(r.id) ? r : { ...r, facts: { ...r.facts, efforts: impossible.has(r.id) ? [] : r.facts.efforts.filter(e => e.secs > 60) } })
}
