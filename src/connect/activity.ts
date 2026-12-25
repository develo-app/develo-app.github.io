// From an activity in the intervals.icu list, and its recording, to the summary that is kept. check/import_local.ts does the
// same for files saved on a computer, and test/connect-activity.test.ts holds the two together.
import { summarize, type RideSummary } from '../calc/evaluate.ts'
import { intervalLabel } from '../calc/interval-tags.ts'
import { everySecond } from '../calc/resample.ts'
import type { Stream } from '../calc/windows.ts'
import type { Account, RollingFtp } from '../store/rides.ts'

/** The part of an activity that is read. An activity from Strava has only the first three. */
export interface Activity {
  id: string; start_date_local: string; source?: string
  type?: string; start_date?: string; name?: string; trainer?: boolean; race?: boolean; commute?: boolean; sub_type?: string
  moving_time?: number; elapsed_time?: number; icu_ftp?: number; icu_rolling_ftp?: number; icu_weight?: number; tags?: unknown; paired_event_id?: number
  device_name?: string; stream_types?: string[]; analyzed?: string
}
export const FIELDS = ['id', 'start_date_local', 'source', 'type', 'start_date', 'name', 'trainer', 'race', 'commute', 'sub_type', 'moving_time', 'elapsed_time', 'icu_ftp', 'icu_rolling_ftp', 'icu_weight', 'tags', 'paired_event_id', 'device_name', 'stream_types', 'analyzed']
export const STREAMS = ['time', 'watts', 'heartrate', 'cadence', 'temp', 'distance', 'altitude', 'velocity_smooth', 'respiration', 'latlng']

const CYCLING = new Set(['Ride', 'VirtualRide', 'GravelRide', 'MountainBikeRide'])
export const isCycling = (a: Activity) => CYCLING.has(a.type ?? '')
export const inOrder = <A extends Activity>(list: readonly A[]): A[] => [...list].sort((a, b) => a.start_date_local.localeCompare(b.start_date_local))

/** Leaves out what cannot be an activity, and any field of the wrong kind. Null when the answer is no list at all. */
export function readList(answer: unknown): Activity[] | null {
  if (!Array.isArray(answer)) return null
  const kinds: Record<string, string> = { type: 'string', start_date: 'string', name: 'string', trainer: 'boolean', race: 'boolean', commute: 'boolean', sub_type: 'string', moving_time: 'number', elapsed_time: 'number', icu_ftp: 'number', icu_rolling_ftp: 'number', icu_weight: 'number', paired_event_id: 'number', device_name: 'string', analyzed: 'string', source: 'string' }
  return answer.flatMap((a: Record<string, unknown> | null) => {
    if (!a || typeof a !== 'object' || typeof a.id !== 'string' && typeof a.id !== 'number' || typeof a.start_date_local !== 'string' || !/^\d{4}-\d\d-\d\dT/.test(a.start_date_local)) return []
    const known = Object.fromEntries(Object.entries(kinds).filter(([k, kind]) => typeof a[k] === kind).map(([k]) => [k, a[k]]))
    return [{ ...known, id: String(a.id), start_date_local: a.start_date_local, ...(Array.isArray(a.tags) ? { tags: a.tags } : {}), ...(Array.isArray(a.stream_types) ? { stream_types: a.stream_types.map(String) } : {}) }]
  })
}

/** Threshold power before and after a ride. 0 when no estimate had been reported yet. */
export interface Threshold { before: number; after: number }
/**
 * The rolling estimate reported by a ride is used from the next ride on. All of it comes from the list, so rides can be
 * downloaded in any order. `has` says which rides have a recording, because the others are passed over. `list` is oldest first,
 * and `start` is the estimate before the first of them.
 */
export function thresholds(list: readonly Activity[], has: (a: Activity) => boolean, start = 0): Map<string, Threshold> {
  const out = new Map<string, Threshold>(); let ftp = start
  for (const a of list) if (has(a)) { const before = ftp; if (a.icu_rolling_ftp! > 0) ftp = a.icu_rolling_ftp!; out.set(a.id, { before, after: ftp }) }
  return out
}
export const ftpOf = (a: Activity, t: Threshold) => t.before || (a.icu_ftp ?? NaN)

/** One stream as intervals.icu sends it. Positions have the latitude in `data` and the longitude in `data2`. */
export interface SavedStream { type: string; data: (number | null)[]; data2?: (number | null)[] | null }
type Positions = Pick<Stream, 'lat' | 'lng'>
const numbers = (x: unknown) => Array.isArray(x) ? x.map(v => typeof v === 'number' ? v : NaN) : undefined
function positionsIn(all: readonly SavedStream[]): Positions {
  const s = all.find(s => s.type === 'latlng'), lat = numbers(s?.data), lng = numbers(s?.data2)
  return lat && lng ? { lat, lng } : {}
}
export function streamOf(all: readonly SavedStream[], positions: Positions = positionsIn(all)): Stream {
  const get = (type: string) => numbers(all.find(s => s.type === type)?.data)
  const watts = get('watts') ?? [], hr = get('heartrate') ?? (get('distance') ?? watts).map(() => NaN)
  return everySecond({ watts, hr, cadence: get('cadence'), temp: get('temp'), meters: get('distance'), altitude: get('altitude'), speed: get('velocity_smooth'), breaths: get('respiration'), ...positions }, get('time'))
}

/** What can change on intervals.icu without the recording being read again. */
function said(a: Activity) {
  return {
    name: a.name ?? 'Ride', race: a.race === true, commute: a.commute === true || a.sub_type === 'COMMUTE', minutes: Math.round((a.moving_time ?? 0) / 60),
    weightKg: Number.isFinite(a.icu_weight) && a.icu_weight! > 0 ? a.icu_weight : undefined, intervalTag: intervalLabel(a.tags), planned: a.paired_event_id ? true : undefined, startUtc: a.start_date,
  }
}
const isIndoor = (a: Activity) => a.type === 'VirtualRide' || a.trainer === true

export function summaryOf(a: Activity, stream: Stream | null, t: Threshold): RideSummary {
  const { weightKg, intervalTag, planned, startUtc, ...rest } = said(a)
  return { ...summarize({ id: a.id, date: a.start_date_local.slice(0, 10), start: a.start_date_local, indoor: isIndoor(a), ftp: ftpOf(a, t), ...rest, stream }), weightKg, intervalTag, planned, startUtc, ftpAfter: t.after || undefined }
}
/** The part of a kept ride that is compared with the list. */
export type Compared = Pick<RideSummary, 'start' | 'indoor' | 'ftp' | 'ftpAfter' | keyof ReturnType<typeof said>>
/** A threshold that differs by less than this many watts changes a ride too little to download it again. */
export const FTP_STEP = 2
const sameFtp = (a: number, b: number) => Object.is(a, b) || Math.abs(a - b) < FTP_STEP
/** Whether a kept ride has to be worked out again from its recording. `r.ftp` stays the number the ride was worked out with, so a
 *  slow change adds up until it counts. */
export const outdated = (r: Compared, a: Activity, t: Threshold) => r.start !== a.start_date_local || r.indoor !== isIndoor(a) || !sameFtp(r.ftp, ftpOf(a, t))
/** The ride with a new name, race mark, tag or weight. Null when nothing has changed. */
export function edited(r: RideSummary, a: Activity, t: Threshold): RideSummary | null {
  const now = { ...said(a), ftpAfter: t.after || undefined }
  return (Object.keys(now) as (keyof typeof now)[]).some(k => r[k] !== now[k]) ? { ...r, ...now } : null
}

/** What the pages need besides rides. `list` is oldest first and holds cycling only. `old` is used where the list says nothing. */
export function accountOf(list: readonly Activity[], has: (a: Activity) => boolean, today: string, old?: Pick<Account, 'ftp' | 'rollingFtp'> | null): Pick<Account, 'ftp' | 'rollingFtp' | 'missingDates'> {
  const reported = list.findLast(a => a.start_date_local.slice(0, 10) <= today && Number.isFinite(a.icu_rolling_ftp) && a.icu_rolling_ftp! > 0)
  return {
    rollingFtp: reported ? { date: reported.start_date_local.slice(0, 10), watts: reported.icu_rolling_ftp! } : old?.rollingFtp,
    ftp: list.findLast(a => a.icu_ftp! > 0)?.icu_ftp ?? old?.ftp ?? 200,
    missingDates: list.filter(a => !has(a)).map(a => a.start_date_local.slice(0, 10)),
  }
}
/** The last estimate of each day. */
export function estimatesOf(list: readonly Activity[]): RollingFtp[] {
  return [...new Map(list.filter(a => a.icu_rolling_ftp! > 0).map(a => [a.start_date_local.slice(0, 10), a.icu_rolling_ftp!]))].map(([date, watts]) => ({ date, watts }))
}

/** Where a ride came from before intervals.icu, for the credit that Garmin asks for. `analyzed` changes when intervals.icu works a ride out again. */
export interface Origin { source?: string; device?: string; analyzed?: string }
export const originOf = (a: Activity): Origin => ({ ...(a.source ? { source: a.source } : {}), ...(a.device_name ? { device: a.device_name } : {}), ...(a.analyzed ? { analyzed: a.analyzed } : {}) })
export const fromGarmin = (o: Origin | undefined) => o?.source === 'GARMIN_CONNECT' || /^garmin\b/i.test(o?.device ?? '')
