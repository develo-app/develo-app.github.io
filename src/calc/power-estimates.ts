import type { RideSummary } from './evaluate.ts'
import { bestEfforts, type Effort } from './facts.ts'
import { profilePool, type Equipment, type Peak } from './fitness-profile.ts'
import { FINE, unpack } from './lines.ts'
import { dayOf, isoOf } from './plan.ts'
import { PROFILE } from './profile.ts'
import { covariance, mean, variance } from './stats.ts'

const durations = [180, 420, 720]
const cache = new WeakMap<RideSummary, Effort[]>()
const positive = (n: number | undefined): n is number => n !== undefined && Number.isFinite(n) && n > 0

// The summaries store continuous five-second averages. Use only complete bins,
// including zeros. A best three minutes can start every five seconds.
export function modelEfforts(ride: RideSummary): readonly Effort[] {
  const saved = cache.get(ride)
  if (saved) return saved
  const f = ride.facts
  if (!f?.trace.fine || !f.efforts.length || f.trace.fine.length !== 2 * Math.ceil(f.secs / FINE)) return []
  const values = unpack(f.trace.fine.slice(0, 2 * Math.floor(f.secs / FINE)))
  if (values.some(v => !Number.isFinite(v) || v < 0)) return []
  const efforts = bestEfforts(values, durations.map(s => s / FINE))
    .map(e => ({ secs: e.secs * FINE, start: e.start * FINE, watts: e.watts }))
  cache.set(ride, efforts)
  return efforts
}

function line(points: Peak[]) {
  // P = CP + W′ / t. With 1000 / seconds as the predictor the slope is in kJ.
  const x = points.map(e => 1000 / e.secs), y = points.map(e => e.watts)
  const reserve = covariance(x, y) / variance(x), cp = mean(y) - reserve * mean(x)
  return { cp, reserve }
}

type Failure = 'missing' | 'below' | 'dates' | 'shape'
export type CriticalPower = { reason: Failure; missing: number[] } |
  { reason: null; cp: number; reserve: number; efforts: Peak[]; pairs: { cp: number; reserve: number }[] }

const highest = (a: Peak, b: Peak) => b.watts - a.watts || b.ride.date.localeCompare(a.ride.date) || a.ride.id.localeCompare(b.ride.id)

// The selected durations can be nested in a single hard effort. First choose
// three independent dates by relative power, without looking at regression fit.
function criticalPower(history: Peak[], from: string): CriticalPower {
  const sets = durations.map(t => {
    const rows = history.filter(v => v.secs === t && positive(v.watts)).sort(highest)
    const best = rows[0]?.watts ?? 0, recent = rows.filter(e => e.ride.date >= from)
    const days = new Set<string>(), candidates: Peak[] = []
    for (const e of recent) {
      if (e.watts < PROFILE.near * best || candidates.length === durations.length) break
      if (!days.has(e.ride.date)) candidates.push(e)
      days.add(e.ride.date)
    }
    return { t, recent, best, candidates }
  })
  const absent = sets.filter(s => !s.recent.length)
  if (absent.length) return { reason: 'missing', missing: absent.map(s => s.t) }
  const below = sets.filter(s => !s.candidates.length)
  if (below.length) return { reason: 'below', missing: below.map(s => s.t) }
  // Only two other dates can be taken, so a fourth candidate can never improve the score.
  let efforts: Peak[] = [], bestScore = -Infinity
  for (const a of sets[0]!.candidates) for (const b of sets[1]!.candidates) for (const c of sets[2]!.candidates) {
    const picks = [a, b, c]
    if (new Set(picks.map(e => e.ride.date)).size < 3) continue
    const score = picks.reduce((v, e, i) => v + e.watts / sets[i]!.best, 0)
    if (score > bestScore) { efforts = picks; bestScore = score }
  }
  if (!efforts.length) return { reason: 'dates', missing: [] }
  const { cp, reserve } = line(efforts)
  // Suppress flat, inverted or visibly inconsistent curves. These are product
  // checks, not evidence that a ride was a maximal test.
  if (!positive(cp) || !positive(reserve) || efforts.some((v, i) =>
    cp >= v.watts || (i > 0 && efforts[i - 1]!.watts <= v.watts) ||
    Math.abs(cp + reserve * 1000 / v.secs - v.watts) > .05 * v.watts)) return { reason: 'shape', missing: [] }
  const pairs = efforts.map((_, i) => line(efforts.filter((_, j) => i !== j)))
  return { reason: null, cp, reserve, efforts, pairs }
}

/** Leaving out one of the three days shows how much an estimate rests on a single ride. Beyond these shares of the value it is not shown. The
    limits are judgments: W′ varies far more than critical power between tests. */
export const AGREE = { cp: 0.1, reserve: 0.5 }
const width = (v: number[]) => Math.max(...v) - Math.min(...v)
export function agreement(c: CriticalPower): { cp: boolean; reserve: boolean } {
  return c.reason !== null ? { cp: false, reserve: false } : { cp: width(c.pairs.map(p => p.cp)) <= AGREE.cp * c.cp, reserve: width(c.pairs.map(p => p.reserve)) <= AGREE.reserve * c.reserve }
}

export function compoundScore(watts: number, kg?: number) {
  if (!positive(kg) || !positive(watts)) return null
  const relative = watts / kg, score = relative * watts
  return Number.isFinite(score) ? { kg, relative, score } : null
}

export function powerEstimates(all: readonly RideSummary[], today: string, indoor: boolean, meter: Equipment,
    reported?: { date: string; watts: number }) {
  const pool = profilePool(all, today, indoor, meter)
  const start = isoOf(dayOf(today) - PROFILE.days + 1)
  const from = pool.from > start ? pool.from : start
  // A rolling eFTP report covers all settings. Keep its own reporting date.
  const rolling = reported && reported.date >= start && reported.date <= today && positive(reported.watts) ? reported : undefined
  const history = pool.rides.flatMap(ride => ride.facts!.efforts
    .filter(e => positive(e.watts) && e.start >= 0 && e.start + e.secs <= ride.facts!.secs)
    .map(e => ({ ...e, ride }))).sort(highest)
  const recent = history.filter(e => e.ride.date >= from)
  const at = (seconds: number) => recent.find(e => e.secs === seconds)
  const twenty = at(1200), five = at(300), record = history.find(e => e.secs === 1200)
  const ftp20 = twenty && record && twenty.watts >= PROFILE.near * record.watts ? twenty.watts * .95 : null
  const longer = recent.find(e => e.secs > 1200 && ftp20 !== null && e.watts > ftp20)
  const model = pool.rides.flatMap(ride => modelEfforts(ride).map(e => ({ ...e, ride })))
  return { from, today, indoor, rolling, ftp: rolling?.watts ?? ftp20, ftp20, twenty, longer, five, critical: criticalPower(model, from) }
}
export type Estimates = ReturnType<typeof powerEstimates>
