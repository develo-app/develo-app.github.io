// Heart rate at the same easy power over several rides. A single ride says little: heart rate at a fixed power differs by a few beats from day
// to day. Several rides in a row above the rider's own level lead to a question, because sickness, fatigue, heat, altitude, time off, and
// a different power meter all look alike. A lower heart rate can come from better fitness or from fatigue, so it changes nothing.
import { READY } from './adapt.ts'
import type { RideSummary } from './evaluate.ts'
import { HARD_SECS } from './facts.ts'
import { dayOf } from './plan.ts'
import { finite, mean, sd } from './stats.ts'

export const DRIFT = { /** Rides needed, and the days they may be spread over. */ rides: 3, days: 14, /** Earlier rides for comparison, and how far back. */ earlier: 5, back: 42, /** Smallest change in beats per minute. */ bpm: 4,
  /** The rider's usual variation is taken as at least this many beats. */ noise: 2, /** One-sided 95 percent limit. */ z: 1.645, /** Back to normal within this many beats, on at least two rides. */ normal: 2, again: 2 }
export interface Drift { state: 'high' | 'normal' | 'unknown'; change: number; /** Change needed for a rider with this variation. */ needed: number; watts: number; usual: number; rides: { date: string; id: string; change: number }[]; earlier: number; indoor: boolean }

/** `since` compares only rides from that day on, to see whether the rider is back to normal. */
export function drift(rides: readonly RideSummary[], today: string, o: { ftp?: number; wattsPerBeat?: number; since?: number } = {}): Drift | null {
  const t = dayOf(today), from = o.since ?? t - DRIFT.days, least = o.since !== undefined ? DRIFT.again : DRIFT.rides
  const easy = rides.flatMap(r => {
    const d = dayOf(r.date), ftp = r.ftp > 0 ? r.ftp : o.ftp ?? NaN
    if (d > t || d <= from - DRIFT.back || !(ftp > 0) || r.race || r.commute || r.intervalTag || r.facts?.workout || (r.facts?.above ?? 0) >= HARD_SECS) return []
    const v = r.windows.filter(w => w.w <= READY.maxShare * ftp && w.kj <= READY.kjPerWatt * ftp), temps = finite(v.map(w => w.temp))
    return v.length < READY.minWindows ? [] : [{ d, id: r.id, date: r.date, ftp, indoor: r.indoor, w: mean(v.map(x => x.w)), hr: mean(v.map(x => x.hr)), temp: temps.length ? mean(temps) : NaN }]
  }).sort((a, b) => a.d - b.d)
  const read = (indoor: boolean): Drift | null => {
    const before = easy.filter(r => r.indoor === indoor && r.d <= from), late = easy.filter(r => r.indoor === indoor && r.d > from); if (before.length < DRIFT.earlier || late.length < least) return null
    const watts = mean(before.map(r => r.w)), ftp = late.at(-1)!.ftp, slope = o.wattsPerBeat && o.wattsPerBeat > 0 ? o.wattsPerBeat : ftp / READY.beatsPerFtp, warm = mean(finite(before.map(r => r.temp)))
    const at = (r: typeof easy[number]) => r.hr - (r.w - watts) / slope, usual = mean(before.map(at))
    const near = late.filter(r => Math.abs(r.w - watts) <= READY.maxApart * ftp && (indoor || !(r.temp - warm > READY.hotterC))); if (near.length < least) return null
    const last = near.slice(-Math.max(least, 5)), noise = Math.max(DRIFT.noise, sd(before.map(at))), needed = Math.max(DRIFT.bpm, DRIFT.z * noise * Math.sqrt(1 / last.length + 1 / before.length)), each = last.map(r => ({ date: r.date, id: r.id, change: at(r) - usual })), change = mean(each.map(r => r.change))
    // Every one of the last rides has to be above the usual level, so one odd ride can't raise the question.
    const high = change >= needed && each.slice(-least).every(r => r.change > 0)
    return { state: high ? 'high' : change <= DRIFT.normal ? 'normal' : 'unknown', change, needed, watts, usual, rides: each, earlier: before.length, indoor }
  }
  const found = [read(true), read(false)].filter(x => x !== null); return found.find(x => x.state === 'high') ?? found.sort((a, b) => b.rides.at(-1)!.date.localeCompare(a.rides.at(-1)!.date))[0] ?? null
}
