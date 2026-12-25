// How much power a rider still has after a given amount of work in the same ride. "Late" always means after this many kilojoules, and the
// rider chooses the number. Field studies with professionals use steps from 1,000 to 3,000 kJ and efforts such as 1, 5 and 20 minutes.
// The same work costs more when it was ridden hard, so the time above FTP before each effort is kept as well.
import type { RideSummary } from './evaluate.ts'
import type { Effort } from './facts.ts'
import { FINE, unpack } from './lines.ts'

export const WORK_STEP = 250
export const LATE_WORK = { least: 250, most: 6000, /** Kilojoules for each watt of FTP, when the rider has not chosen. */ perWatt: 4, unknown: 1000 }
export const DURABLE = [60, 300, 1200] as const
export type Durable = typeof DURABLE[number]
/** `hard` is the number of seconds above FTP before the effort. */
export interface AfterWork extends Effort { hard: number }
export const isWork = (v: unknown): v is number => typeof v === 'number' && v >= LATE_WORK.least && v <= LATE_WORK.most && v % WORK_STEP === 0
export const suggestedWork = (ftp: number) => ftp > 0 ? Math.max(500, Math.min(3000, WORK_STEP * Math.round(LATE_WORK.perWatt * ftp / WORK_STEP))) : LATE_WORK.unknown

const cache = new WeakMap<RideSummary, Record<Durable, AfterWork[]>>(), NONE: Record<Durable, AfterWork[]> = { 60: [], 300: [], 1200: [] }
/** For each step of work, the strongest effort that starts after it. The first entry is the best of the whole ride. Every length uses the same
    five-second samples, zeros included. A ride with gaps in its power gives nothing. */
export function afterWork(ride: RideSummary, secs: Durable = 300): readonly AfterWork[] {
  const had = cache.get(ride); if (had) return had[secs]
  const f = ride.facts, all = Math.floor((f?.secs ?? 0) / FINE)
  if (!f?.trace.fine || f.trace.fine.length !== 2 * Math.ceil(f.secs / FINE) || !(f.efforts.find(e => e.secs === 60 || e.secs === 300)?.watts ?? 0)) return NONE[secs]
  const x = unpack(f.trace.fine.slice(0, 2 * all)); if (x.some(w => w < 0 || !Number.isFinite(w))) { cache.set(ride, NONE); return NONE[secs] }
  const made = Object.fromEntries(DURABLE.map(s => {
    const n = s / FINE, out: AfterWork[] = []; let prior = 0, running = 0, hard = 0
    for (let i = 0; i < all; i++) {
      running += x[i]!; if (i < n - 1) continue
      const start = i + 1 - n, k = Math.floor(prior / (1000 * WORK_STEP)), watts = running / n
      if (!out[k] || watts > out[k]!.watts) out[k] = { start: start * FINE, watts, secs: s, hard }
      prior += x[start]! * FINE; running -= x[start]!; if (ride.ftp > 0 && x[start]! > ride.ftp) hard += FINE
    }
    // An effort after more work also counts at every smaller amount.
    for (let k = out.length - 2; k >= 0; k--) if (!out[k] || out[k + 1]!.watts > out[k]!.watts) out[k] = out[k + 1]!
    return [s, out]
  })) as Record<Durable, AfterWork[]>
  cache.set(ride, made); return made[secs]
}
/** The best 5 minutes after `kj` of work as a share of the best 5 minutes of the same ride, in percent. */
export function lateShare(ride: RideSummary, kj: number): number { const x = afterWork(ride), late = x[kj / WORK_STEP]; return late && x[0]!.watts > 0 ? 100 * late.watts / x[0]!.watts : NaN }

/** The amount to start with: about 4 kJ per watt of FTP, or less when the rides of the past year rarely reach it. At least three rides have to. */
export function suggestedFor(rides: readonly RideSummary[], from: string, ftp: number): number {
  const most = suggestedWork(ftp), reach = rides.filter(r => !r.commute && r.date >= from).map(r => afterWork(r).length - 1)
  for (let k = most / WORK_STEP; k >= 2; k--) if (reach.filter(v => v >= k).length >= 3) return k * WORK_STEP
  return most
}
export interface DurableBest extends AfterWork { ride: RideSummary; /** Share of the best of all rides, in percent. */ share: number }
export interface DurableLevel { kj: number; /** Rides with a full minute after this much work. */ rides: number; best: Partial<Record<Durable, DurableBest>> }
/** The best efforts after each amount of work, from any of the rides. The first level is 0 kJ, the best at any time. */
export function durabilityLevels(rides: readonly RideSummary[]): DurableLevel[] {
  const rows = rides.map(ride => ({ ride, x: Object.fromEntries(DURABLE.map(s => [s, afterWork(ride, s)])) as Record<Durable, readonly AfterWork[]> })), n = Math.max(0, ...rows.map(r => r.x[60].length)), top: Partial<Record<Durable, number>> = {}
  return Array.from({ length: n }, (_, k): DurableLevel => ({ kj: k * WORK_STEP, rides: rows.filter(r => r.x[60][k]).length, best: Object.fromEntries(DURABLE.flatMap(s => {
    const b = rows.flatMap(r => { const e = r.x[s][k]; return e && e.watts > 0 ? [{ ...e, ride: r.ride }] : [] }).reduce<(AfterWork & { ride: RideSummary }) | null>((a, v) => !a || v.watts > a.watts || v.watts === a.watts && v.ride.date > a.ride.date ? v : a, null)
    if (!b) return []; top[s] ??= b.watts; return [[s, { ...b, share: 100 * b.watts / top[s]! }]]
  })) }))
}
