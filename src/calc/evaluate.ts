// From rides to one answer, with the reason each ride did or did not count.
import { answerAt, isBase, isRecent, lastLook, RULE, RULE_LONG, scaleFor, weekOf, type Answer, type Rule } from './answer.ts'
import type { Climb } from './climbs.ts'
import { basicsOf, factsOf, type Basics, type Facts } from './facts.ts'
import { mean } from './stats.ts'
import { chooseHrRef, findCorrections, readWeeks, type Corrections, type Week, type WeekStatus } from './weekly.ts'
import { findWindows, type Reason, type RideWindow, type Stream } from './windows.ts'

export interface Ride { id: string; date: string; /** Local date and time, when known. */ start?: string; name: string; indoor: boolean; minutes: number; race?: boolean; commute?: boolean; /** Threshold power before the ride. */ ftp?: number; stream: Stream | null }
export type RideReason = Reason | 'noPower' | 'noHr'
/** What is kept of a ride once its seconds have been read. */
export interface RideSummary { id: string; date: string; start?: string; /** The start in UTC. Rides kept before version 3 of the calculations do not have it. */ startUtc?: string; name: string; indoor: boolean; minutes: number; race: boolean; commute: boolean; ftp: number; /** Rolling estimate available once this recording ended. */ ftpAfter?: number; /** Rider mass recorded with this activity. */ weightKg?: number; /** Rider label, independent of the measured efforts. */ intervalTag?: string; /** Linked on intervals.icu to a planned workout, which gives the ride its name and tags. */ planned?: boolean; /** The planned workout that the recording does not show. Set by asRidden(), never kept. */ notRidden?: string; facts: Facts | null; /** For rides without power only. */ basics: Basics | null; /** Found with or without power. */ climbs: Climb[]; week: number; windows: RideWindow[]; watts: number; hr: number; reason: RideReason | null }
export type Period = 'recent' | 'base' | 'other'
export interface RideRow extends RideSummary { period: Period; counted: boolean; weekStatus: WeekStatus | null }
/** One question: the recent weeks against one earlier period, with every ride sorted by its part in it. */
export interface Comparison { id: 'year' | 'twoYears'; rule: Rule; answer: Answer; rides: RideRow[] }
export interface Result { hrRef: number; corrections: Corrections; weeks: Week[]; nextLook: number; /** The latest week that is over. */ done?: number; comparisons: Comparison[] }

const some = (x: ArrayLike<number>) => { for (let i = 0; i < x.length; i++) if (x[i]! > 0) return true; return false }

export function summarize(r: Ride): RideSummary {
  const base = { id: r.id, date: r.date, start: r.start, name: r.name, indoor: r.indoor, minutes: r.minutes, race: r.race ?? false, commute: r.commute ?? false, ftp: r.ftp ?? NaN, facts: null as Facts | null, basics: null as Basics | null, climbs: [] as Climb[], week: weekOf(r.date), windows: [], watts: NaN, hr: NaN }
  if (!r.stream || !some(r.stream.watts)) {
    if (r.stream && (r.stream.meters?.length || some(r.stream.hr))) { base.basics = basicsOf({ ...r.stream, indoor: r.indoor }); base.climbs = base.basics.climbs }
    return { ...base, reason: 'noPower' }
  }
  base.facts = factsOf({ ...r.stream, indoor: r.indoor }, base.ftp); base.climbs = base.facts.climbs
  if (!some(r.stream.hr)) return { ...base, reason: 'noHr' }
  const { windows, rejected } = findWindows(r.stream)
  if (!windows.length) return { ...base, reason: (Object.entries(rejected) as [Reason, number][]).sort((a, b) => b[1] - a[1])[0]![0] }
  return { ...base, reason: null, watts: mean(windows.map(w => w.w)), hr: mean(windows.map(w => w.hr)),
    windows: windows.map(w => ({ ...w, ride: r.id, week: base.week, indoor: r.indoor })) }
}

export interface Settings { hrRef?: number; /** Date of a new power meter. The indoor correction then comes from earlier weeks only. */ meterChanged?: string }

/** `today` is YYYY-MM-DD. Only finished weeks are read. Null when no ride has steady riding. */
export function evaluate(rides: readonly RideSummary[], today: string, o: Settings = {}): Result | null {
  const done = weekOf(today) - 1, windows = rides.filter(r => r.week <= done).flatMap(r => r.windows)
  if (!windows.length) return null
  const ref = o.hrRef ?? chooseHrRef(windows), cut = o.meterChanged ? weekOf(o.meterChanged) : Infinity
  const corrections = findCorrections(windows, ref, { useForIndoor: w => w.week < cut }), weeks = readWeeks(windows, ref, corrections)
  const now = lastLook(done), readings = weeks.filter(w => w.status === 'ok'), status = new Map(weeks.map(w => [w.week, w.status]))
  const compare = (id: Comparison['id'], rule: Rule): Comparison => ({ id, rule, answer: answerAt(readings, now, scaleFor(corrections.slope), rule), rides: rides.map(r => {
    const period: Period = isRecent(r.week, now, rule) ? 'recent' : isBase(r.week, now, rule) ? 'base' : 'other', weekStatus = status.get(r.week) ?? null
    return { ...r, period, weekStatus, counted: period !== 'other' && !r.reason && weekStatus === 'ok' }
  }) })
  // The longer comparison appears once there is enough riding from two years ago.
  const comparisons = [compare('year', RULE), compare('twoYears', RULE_LONG)].filter(c => c.id === 'year' || c.answer.nBase >= c.rule.minBase)
  return { hrRef: ref, corrections, weeks, nextLook: now + RULE.every, done, comparisons }
}
