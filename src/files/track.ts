// Turns the points of one recording into the seconds the calculations use. Every file format
// ends up here, so stops, repeated times and missing values are handled in one place.
import { everySecond } from '../calc/resample.ts'
import type { Stream } from '../calc/windows.ts'

export interface FileRide {
  /** Local date and time, YYYY-MM-DDTHH:MM:SS. */
  start: string
  startUtc?: string
  /** Moving minutes, rounded. */
  minutes: number
  name?: string
  sport: 'cycling' | 'other'
  /** The file does not name the sport, so it was judged from power and speed. */
  sportGuessed?: true
  /** Undefined when the file does not say. */
  indoor?: boolean
  virtual?: boolean
  device?: string
  /** Null for an activity saved without any points. */
  stream: Stream | null
}

/** A problem with a file, in words a rider can read. */
export class Problem extends Error {}

/** The lowest and highest value that can be right. Anything else counts as missing. A heart rate of 0 means no signal. */
const LIMITS = { watts: [0, 5000], hr: [1, 250], cadence: [0, 250], temp: [-60, 80], meters: [0, 1e7], altitude: [-1000, 10000], speed: [0, 80], breaths: [1, 150], lat: [-90, 90], lng: [-180, 180] } as const
type Column = keyof typeof LIMITS
const COLUMNS = Object.keys(LIMITS) as Column[]
export type Point = Partial<Record<Column, number>>

/** More than eleven days of seconds. No ride is longer, and a damaged file can claim anything. */
export const MOST_SECONDS = 1e6
/** Times before the year 2000 come from a device that had not set its clock. */
const FIRST_TIME = 946684800, LAST_TIME = 4102444800
/** A longer jump than this means the clock was wrong on one side of it. */
const CLOCK_ERROR = 10 * 86400
/** A step back of more than this is a clock that was set back. A smaller one is a late or repeated point. */
const LATE_POINT = 30

/** The points as they were recorded, in the order of the file. `time` is in seconds since 1970, UTC. */
export class Track {
  time: number[] = []
  columns = Object.fromEntries(COLUMNS.map(c => [c, []])) as unknown as Record<Column, number[]>
  add(time: number, p: Point) {
    if (!(time >= FIRST_TIME && time < LAST_TIME)) return
    if (this.time.length >= MOST_SECONDS) throw new Problem('This file holds more points than any ride could have, so it was not read.')
    this.time.push(time)
    for (const c of COLUMNS) { const v = p[c] ?? NaN, [low, high] = LIMITS[c]; this.columns[c].push(v >= low && v <= high ? v : NaN) }
    // Devices write 0, 0 while they look for satellites.
    const i = this.time.length - 1
    if (Number.isNaN(this.columns.lat[i]!) || Number.isNaN(this.columns.lng[i]!) || this.columns.lat[i] === 0 && this.columns.lng[i] === 0) this.columns.lat[i] = this.columns.lng[i] = NaN
  }
}

/** One activity as a file describes it. */
export interface Recorded {
  track: Track
  /** Undefined when the file does not say. */
  sport?: 'cycling' | 'other'
  indoor?: boolean; virtual?: boolean; device?: string; name?: string
  /** Local time minus UTC, in seconds. */
  offset?: number
  /** From the file's own summary, for an activity saved without points. */
  startTime?: number; seconds?: number
}

/** The longest stretch without an impossible jump in time, as first and last position. */
function longestStretch(t: readonly number[]): [number, number] {
  let best: [number, number] = [0, 0], from = 0
  for (let i = 1; i <= t.length; i++) if (i === t.length || Math.abs(t[i]! - t[i - 1]!) > CLOCK_ERROR) { if (i - from > best[1] - best[0]) best = [from, i]; from = i }
  return best
}

/** Puts the points in order with one point per second. A later value for the same second replaces an earlier one. */
function inOrder(track: Track): { start: number; time: number[]; columns: Record<Column, number[]> } {
  const t = track.time, [from, to] = longestStretch(t), start = Math.floor(t[from] ?? NaN), time: number[] = []
  const columns = Object.fromEntries(COLUMNS.map(c => [c, []])) as unknown as Record<Column, number[]>
  let shift = 0, last = -1
  for (let i = from; i < to; i++) {
    // A single point with a wrong time, between two points that fit together.
    if (i > from && i + 1 < to) {
      const around = t[i + 1]! - t[i - 1]!, before = t[i]! - t[i - 1]!
      if (around >= 0 && around <= LATE_POINT && (before < -LATE_POINT || before > LATE_POINT + around)) continue
    }
    let at = Math.round(t[i]! - start) + shift
    if (at < last - LATE_POINT) { shift += last + 1 - at; at = last + 1 }
    if (at < last) continue
    if (at > last) { time.push(at); last = at; for (const c of COLUMNS) columns[c].push(track.columns[c][i]!) }
    else for (const c of COLUMNS) { const v = track.columns[c][i]!; if (Number.isFinite(v)) columns[c][columns[c].length - 1] = v }
  }
  return { start, time, columns }
}

const some = (x: ArrayLike<number>, holds: (v: number) => boolean) => { for (let i = 0; i < x.length; i++) if (holds(x[i]!)) return true; return false }
const known = (x: ArrayLike<number>) => some(x, Number.isFinite)

/** Faster than this, in meters per second, is a jump: a lost signal, or Zwift moving the rider to the start of an event. */
const JUMP = 40
/** Meters ridden so far, from positions. Used only when the file has no distance. */
function metersFrom(time: readonly number[], lat: readonly number[], lng: readonly number[]) {
  const rad = Math.PI / 180; let total = 0, a = NaN, b = NaN, at = 0
  return lat.map((y, i) => {
    const x = lng[i]!; if (!Number.isFinite(y)) return NaN
    if (Number.isFinite(a)) { const h = Math.sin((y - a) * rad / 2) ** 2 + Math.cos(a * rad) * Math.cos(y * rad) * Math.sin((x - b) * rad / 2) ** 2; const d = 2 * 6371008.8 * Math.asin(Math.min(1, Math.sqrt(h))); if (d <= JUMP * (time[i]! - at)) total += d }
    a = y; b = x; at = time[i]!; return total
  })
}

/** Speed from distance, over two points on each side, because positions jump about. Stops are not crossed. */
function speedFrom(time: readonly number[], meters: readonly number[]) {
  return meters.map((_, i) => {
    let a = i, b = i
    while (a > 0 && a > i - 2 && time[a]! - time[a - 1]! <= LATE_POINT) a--
    while (b < meters.length - 1 && b < i + 2 && time[b + 1]! - time[b]! <= LATE_POINT) b++
    return b > a ? Math.max(0, (meters[b]! - meters[a]!) / (time[b]! - time[a]!)) : NaN
  })
}

/** Seconds of riding. Speeds of 0.3 m/s and less are standing still, which comes closest to the moving time of intervals.icu. */
function movingSeconds(s: Stream) {
  const n = s.hr.length, speed = s.speed
  if (!speed || !some(speed, v => v > 0.3)) return n
  let moving = 0
  for (let i = 0; i < n; i++) if (speed[i]! > 0.3 || Number.isNaN(speed[i]!) && (s.watts[i]! > 0 || (s.cadence?.[i] ?? 0) > 0)) moving++
  return moving
}

/** Cycling when there is power, or when half of the riding is faster than 4 m/s, which few runners hold. */
function looksLikeCycling(s: Stream) {
  if (some(s.watts, v => v > 0)) return true
  const v = Array.from(s.speed ?? []).filter(v => v > 0.3).sort((a, b) => a - b)
  return v.length > 0 && v[v.length >> 1]! > 4
}

/**
 * Local time minus UTC, in seconds, for a file that gives only UTC. This is the time zone of the
 * device reading the file, at the date of the ride. When the ride has real positions more than
 * three hours from that zone, the rider was traveling, and the hour comes from the longitude. Up to
 * three hours says nothing, because in parts of Spain and China the clock is that far from the sun.
 * On the islands next to the date line it can be a whole day off, which is why days are left out.
 */
export function guessOffset(utc: number, lng = NaN) {
  const here = -new Date(utc * 1000).getTimezoneOffset() * 60, there = Math.round(lng / 15) * 3600, apart = Math.abs(there - here) % 86400
  return Math.min(apart, 86400 - apart) > 3 * 3600 ? there : here
}
const iso = (seconds: number) => new Date(seconds * 1000).toISOString().slice(0, 19)

/** Null when there is nothing in it, not even a summary of a minute or more. */
export function toRide(r: Recorded): FileRide | null {
  const { start, time, columns: c } = inOrder(r.track), points = time.length >= 2
  let seconds = 0; for (let i = 1; i < time.length; i++) seconds += Math.min(time[i]! - time[i - 1]!, LATE_POINT)
  if (seconds > MOST_SECONDS) throw new Problem('This file claims to be longer than any ride, so it was not read.')
  const utc = points ? start : r.startTime ?? NaN
  // Starting and stopping a recording at once leaves a summary of a few seconds and no points.
  if (!Number.isFinite(utc) || !points && !((r.seconds ?? 0) >= 60)) return null

  let stream: Stream | null = null
  if (points) {
    const has = (x: number[]) => known(x) ? x : undefined, lat = has(c.lat), lng = has(c.lng)
    const recorded = has(c.meters), stuck = recorded && !some(recorded, v => v > 0)
    const meters = lat && lng && (!recorded || stuck) ? metersFrom(time, lat, lng) : recorded
    stream = everySecond({ watts: has(c.watts) ?? [], hr: c.hr, cadence: has(c.cadence), temp: has(c.temp), meters, altitude: has(c.altitude), speed: has(c.speed) ?? (meters && speedFrom(time, meters)), breaths: has(c.breaths), lat, lng }, time)
  }
  const offset = r.offset ?? guessOffset(utc, r.virtual ? NaN : c.lng.find(Number.isFinite))
  const indoor = r.virtual ? true : r.indoor ?? (stream?.lat ? false : undefined)
  const sport = r.sport ?? (stream && looksLikeCycling(stream) ? 'cycling' : 'other')
  return {
    start: iso(utc + offset), startUtc: `${iso(utc)}Z`, minutes: Math.round((stream ? movingSeconds(stream) : r.seconds!) / 60), sport, stream,
    ...(r.sport ? {} : { sportGuessed: true as const }), ...(r.name ? { name: r.name } : {}), ...(r.device ? { device: r.device } : {}),
    ...(indoor === undefined ? {} : { indoor }), ...(r.virtual === undefined ? {} : { virtual: r.virtual }),
  }
}

/** Programs that ride virtual roads. Their positions are not where the rider was. */
export const isVirtualDevice = (name: string) => /zwift|rouvy|virtualtraining|mywhoosh|bkool|fulgaz|indievelo|trainingpeaks virtual/i.test(name)

/** The sport from the name a file gives it. E-bikes and hand cycles are kept apart, as intervals.icu does. Strava once wrote 1 for a ride. */
export function sportNamed(text: string): Pick<Recorded, 'sport' | 'indoor' | 'virtual'> {
  const s = text.trim().toLowerCase(); if (!s) return {}
  const cycling = s === '1' || /cycl|bik|ride/.test(s) && !/e[ _-]?bik|motor|hand/.test(s)
  return { sport: cycling ? 'cycling' : 'other', ...(/virtual/.test(s) ? { virtual: true } : /indoor|spin/.test(s) ? { indoor: true } : {}) }
}
