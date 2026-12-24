// "Fitness progress": a recent stretch of weekly readings against an earlier one. The R
// version is lib_progress.R, where the margins were set by simulating riders whose fitness
// never changed. Do not change RULE without running those simulations again.
import { mean, sum } from './stats.ts'

export const RULE = { recent: 8, gap: 8, base: 39, every: 4, z: 3.5, minRecent: 3, minBase: 5 }
export type Rule = typeof RULE
/** The same against two years earlier: 26 weeks centered 104 weeks before the recent 8. */
export const RULE_LONG: Rule = { ...RULE, gap: 87, base: 26, z: 4 }
/** Share of the week-to-week variance assumed to last for weeks (heat, tiredness), and for how long. */
export const SLOW = { share: 0.3, weeks: 4.5 }
/** Both in watts. `sd` is the starting value for week-to-week noise, worth `weight` weeks of data. */
export interface Scale { sd: number; same: number; weight: number }

// Kept in beats per minute, and turned into each rider's watts by their own watts per beat.
const SD_BPM = 2.0609, SAME_BPM = 2.9925
export const scaleFor = (slope: number): Scale => ({ sd: SD_BPM * slope, same: SAME_BPM * slope, weight: 4 })

export type Verdict = 'better' | 'same' | 'slipping' | 'unknown'
export interface Reading { week: number; power: number }
export interface Answer { now: number; nRecent: number; nBase: number; change: number; half: number; likely: number; verdict: Verdict }

/** Week-to-week noise from neighboring weeks, which a slow change in fitness hardly touches. */
export function weeklyNoise(r: readonly Reading[], scale: Scale) {
  const s = [...r].sort((a, b) => a.week - b.week), d: number[] = []
  for (let i = 1; i < s.length; i++) if (s[i]!.week - s[i - 1]!.week <= 2) d.push(s[i]!.power - s[i - 1]!.power)
  return Math.sqrt((scale.weight * scale.sd ** 2 + sum(d.map(v => v * v)) / 2) / (scale.weight + d.length))
}

/** Standard error of the difference between two sets of weeks, allowing for variation that lasts. */
export function standardError(recent: readonly number[], base: readonly number[], sd: number) {
  const w = [...recent, ...base], a = w.map((_, i) => i < recent.length ? 1 / recent.length : -1 / base.length)
  let v = 0
  for (let i = 0; i < w.length; i++) for (let j = 0; j < w.length; j++)
    v += a[i]! * a[j]! * (i === j ? 1 : SLOW.share * Math.exp(-Math.abs(w[i]! - w[j]!) / SLOW.weeks))
  return sd * Math.sqrt(v)
}

export const isRecent = (week: number, now: number, r: Rule = RULE) => week <= now && week > now - r.recent
export const isBase = (week: number, now: number, r: Rule = RULE) => week <= now - r.recent - r.gap && week > now - r.recent - r.gap - r.base

export function answerAt(readings: readonly Reading[], now: number, scale: Scale, rule: Rule = RULE): Answer {
  const known = readings.filter(r => Number.isFinite(r.power) && r.week <= now)
  const a = known.filter(r => isRecent(r.week, now, rule)), b = known.filter(r => isBase(r.week, now, rule))
  const out: Answer = { now, nRecent: a.length, nBase: b.length, change: NaN, half: NaN, likely: NaN, verdict: 'unknown' }
  if (a.length < rule.minRecent || b.length < rule.minBase) return out
  const se = standardError(a.map(r => r.week), b.map(r => r.week), weeklyNoise(known, scale))
  out.change = mean(a.map(r => r.power)) - mean(b.map(r => r.power)); out.half = rule.z * se; out.likely = 1.96 * se
  out.verdict = out.change > out.half ? 'better' : out.change < -out.half ? 'slipping' : Math.abs(out.change) + out.likely <= scale.same ? 'same' : 'unknown'
  return out
}

/** Weeks are counted from Monday, January 5, 1970, so every device looks in the same weeks. */
export const lastLook = (week: number, every = RULE.every) => week - ((week % every) + every) % every
export const weekOf = (date: string) => Math.floor((Date.parse(date.slice(0, 10) + 'T00:00:00Z') / 864e5 - 4) / 7)
export const mondayOf = (week: number) => new Date((week * 7 + 4) * 864e5).toISOString().slice(0, 10)
