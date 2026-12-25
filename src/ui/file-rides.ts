// From a ride file to the ride that is kept, and the threshold power that file rides use. A file has no threshold of its own,
// so the power of every second is kept next to the ride, and the ride can be worked out again when the number changes.
import { withoutCopies, withoutSpikes } from '../calc/clean.ts'
import { summarize, type RideSummary } from '../calc/evaluate.ts'
import { factsOf } from '../calc/facts.ts'
import { FINE, pack, unpack } from '../calc/lines.ts'
import type { FileRide } from '../files/read.ts'
import type { From, NewRide, StoredRide } from '../store/rides.ts'
import { CALCULATIONS } from '../store/version.ts'
import type { Threshold } from './settings.ts'

/** What is kept with a file ride besides the fields named in ../store/rides.ts. `power` has every second and `hr` every five. */
export type FromFile = Extract<From, { kind: 'file' }> & { device?: string; power?: string; hr?: string }
/** Shorter recordings than this are a false start, not a ride. */
export const SHORTEST = 5

// ---- the key ----
// The threshold is part of the key, because the store never replaces a file ride that is already there. A ride worked out again
// is added under its new key first, and the old one is removed after that, so a closed tab can leave two and never none.
export const keyFor = (hash: string, ftp: number) => `${hash}@${ftp > 0 ? Math.round(ftp) : 'none'}`
export const hashIn = (fingerprint: string) => fingerprint.split('@')[0]!
/** The text that stands for one recording. Two files of one recording, such as ride.fit and ride.fit.gz, give the same. */
export const identity = (r: FileRide) => [r.startUtc ?? r.start, r.stream?.hr.length ?? 0, r.minutes, r.device ?? ''].join('|')

// ---- the ride ----
const partOfDay = (start: string) => { const h = Number(start.slice(11, 13)); return h >= 5 && h < 12 ? 'Morning' : h >= 12 && h < 17 ? 'Afternoon' : h >= 17 && h < 22 ? 'Evening' : 'Night' }
const usualName = (r: FileRide, indoor: boolean) => `${partOfDay(r.start)} ${/zwift/i.test(r.device ?? '') ? 'Zwift ride' : indoor ? 'indoor ride' : 'ride'}`
/** A recording without positions was made indoors, unless its height changed the way it does on a road. */
function isIndoor(r: FileRide) {
  if (r.indoor !== undefined) return r.indoor
  let low = Infinity, high = -Infinity; for (const v of Array.from(r.stream?.altitude ?? [])) if (Number.isFinite(v)) { low = Math.min(low, v); high = Math.max(high, v) }
  return !(high - low > 15)
}
/** Five-second averages. A step with a missing second is missing, as it is for the calculations. */
const everyFive = (hr: ArrayLike<number>) => pack(Array.from({ length: Math.ceil(hr.length / FINE) }, (_, i) => { let sum = 0, n = 0; for (let k = i * FINE; k < Math.min(hr.length, (i + 1) * FINE); k++, n++) sum += hr[k]! > 0 ? hr[k]! : NaN; return sum / n }))

export function toKeep(r: FileRide, hash: string, ftp: number): NewRide {
  const indoor = isIndoor(r), ride = summarize({ id: `file-${hash.slice(0, 16)}`, date: r.start.slice(0, 10), start: r.start, name: r.name?.trim() || usualName(r, indoor), indoor, minutes: r.minutes, ftp, stream: r.stream })
  const from: FromFile = { kind: 'file', fingerprint: keyFor(hash, ftp), ...(r.device ? { device: r.device } : {}), ...(ride.facts ? { power: pack(r.stream!.watts), hr: everyFive(r.stream!.hr) } : {}) }
  return { from, ride: r.startUtc ? { ...ride, startUtc: r.startUtc } : ride }
}

/** The same ride with another threshold: its workout, its time above threshold, and its power after much work. */
export function withThreshold({ from, ride }: NewRide, ftp: number): NewRide {
  const f = from as FromFile, facts = ride.facts, next: FromFile = { ...f, fingerprint: keyFor(hashIn(f.fingerprint), ftp) }
  if (!facts || !f.power) return { from: next, ride: { ...ride, ftp } }
  const five = unpack(f.hr ?? ''), watts = unpack(f.power), again = factsOf({ watts, hr: watts.map((_, i) => five[Math.floor(i / FINE)] ?? NaN), indoor: ride.indoor }, ftp)
  const { sharp: _, endurance: __, ...trace } = facts.trace, { sharp, endurance } = again.trace
  return { from: next, ride: { ...ride, ftp, facts: { ...facts, above: again.above, workout: again.workout, late: again.late, trace: { ...trace, ...(sharp ? { sharp } : {}), ...(endurance ? { endurance } : {}) } } } }
}

// ---- threshold power ----
export interface Suggestion { watts: number; best: number; ride: RideSummary }
/** 95% of the highest 20-minute average of the last year of riding. ../calc/power-estimates.ts explains what that can miss. */
export function suggestionFrom(rides: readonly RideSummary[]): Suggestion | null {
  const all = withoutSpikes(withoutCopies(rides)).flatMap(ride => { const best = ride.facts?.efforts.find(e => e.secs === 1200)?.watts; return best && best > 0 ? [{ ride, best }] : [] })
  const last = all.reduce((d, r) => r.ride.date > d ? r.ride.date : d, ''), from = last && new Date(Date.parse(last) - 365 * 864e5).toISOString().slice(0, 10)
  const top = all.filter(r => r.ride.date >= from).sort((a, b) => b.best - a.best)[0]
  return top ? { ...top, watts: Math.round(top.best * 0.95) } : null
}

const isFile = (r: StoredRide) => r.from.kind === 'file'
/**
 * The threshold each file ride should have: the rider's own number from its date on, then the estimate intervals.icu had at the
 * time of the nearest ride before it, and then `estimate`. Gives only the rides that were worked out with another number. Rides
 * from older calculations are left out, because only their file can bring them up to date.
 */
export function toWorkOutAgain(rides: readonly StoredRide[], mine: Threshold | null, estimate: number): Map<string, number> {
  const known = rides.filter(r => !isFile(r)).map(r => ({ date: r.ride.date, ftp: r.ride.ftpAfter || r.ride.ftp })).filter(r => r.ftp > 0).sort((a, b) => a.date.localeCompare(b.date)), out = new Map<string, number>()
  for (const r of rides) if (isFile(r) && r.version >= CALCULATIONS) {
    const { date, ftp } = r.ride, near = known.findLast(k => k.date <= date) ?? known[0]
    const want = Math.round(mine && date >= mine.from ? mine.watts : near?.ftp ?? estimate)
    if (want > 0 && ftp !== want) out.set((r.from as FromFile).fingerprint, want)
  }
  return out
}
