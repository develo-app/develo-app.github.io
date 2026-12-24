// Reads FIT files, the format of bike computers and Zwift. Written from the public description
// of the format: a header, then messages. A definition message lists the fields of the data
// messages that follow it, so messages that are not needed can be skipped by their size.
import { isVirtualDevice, Problem, Track, type Recorded } from './track.ts'

/** FIT counts seconds from the last day of 1989. */
const EPOCH = 631065600
/** Smaller times count from when the device was switched on. */
const FIRST_DATE = 0x10000000
/** Several recordings can be stored one after another. No real file holds this many. */
const MOST_PARTS = 100
const DEGREES = 180 / 2 ** 31

const MESSAGE = { file: 0, sport: 12, session: 18, record: 20, device: 23, activity: 34 }
const WANTED = new Set(Object.values(MESSAGE))
const MAKERS: Record<number, string> = { 1: 'Garmin', 6: 'SRM', 9: 'Saris', 23: 'Suunto', 32: 'Wahoo', 48: 'Pioneer', 67: 'Bkool', 69: 'Stages', 70: 'Sigma', 73: 'Wattbike', 86: 'Elite', 89: 'Tacx', 107: 'Magene', 115: 'iGPSPORT', 123: 'Polar', 132: 'CYCPLUS', 135: 'COOSPO', 258: 'Lezyne', 260: 'Zwift', 265: 'Strava', 267: 'Bryton', 281: 'TrainerRoad', 284: 'ROUVY', 289: 'Hammerhead', 294: 'COROS', 331: 'MyWhoosh', 339: 'Zepp', 340: 'Peloton' }

interface Field { num: number; at: number; size: number; base: number }
interface Definition { message: number; size: number; little: boolean; fields: Field[] }
interface Message { numbers: Record<number, number>; texts: Record<number, string> }
interface Part { end: number; damaged: boolean; type: number; sessions: Message[]; sport?: Message; activity?: Message; maker: number; product?: string; track: Track }

/** Bytes in one value of each type. The low five bits name the type. */
const SIZES = [1, 1, 1, 2, 2, 4, 4, 1, 4, 8, 1, 2, 4, 1, 8, 8, 8]
/** One value, or NaN when it is marked as missing. Lists give their first value. */
function valueAt(v: DataView, at: number, base: number, little: boolean): number {
  const miss = (x: number, none: number) => x === none ? NaN : x
  switch (base & 0x1f) {
    case 0: case 2: case 13: return miss(v.getUint8(at), 0xff)
    case 1: return miss(v.getInt8(at), 0x7f)
    case 3: return miss(v.getInt16(at, little), 0x7fff)
    case 4: return miss(v.getUint16(at, little), 0xffff)
    case 5: return miss(v.getInt32(at, little), 0x7fffffff)
    case 6: return miss(v.getUint32(at, little), 0xffffffff)
    case 8: return v.getFloat32(at, little)
    case 9: return v.getFloat64(at, little)
    case 10: return miss(v.getUint8(at), 0)
    case 11: return miss(v.getUint16(at, little), 0)
    case 12: return miss(v.getUint32(at, little), 0)
    default: return NaN   // 64-bit whole numbers are not used by any field read here.
  }
}
function textAt(bytes: Uint8Array, at: number, size: number) {
  const all = bytes.subarray(at, at + size), end = all.indexOf(0)
  return new TextDecoder().decode(end < 0 ? all : all.subarray(0, end)).trim()
}

const CRC = [0x0000, 0xcc01, 0xd801, 0x1400, 0xf001, 0x3c00, 0x2800, 0xe401, 0xa001, 0x6c00, 0x7800, 0xb401, 0x5000, 0x9c01, 0x8801, 0x4400]
export function fitCrc(bytes: Uint8Array, from = 0, to = bytes.length) {
  let crc = 0
  for (let i = from; i < to; i++) { const b = bytes[i]!; crc = crc >> 4 ^ CRC[crc & 15]! ^ CRC[b & 15]!; crc = crc >> 4 ^ CRC[crc & 15]! ^ CRC[b >> 4]! }
  return crc
}

export const isFit = (b: Uint8Array, at = 0) => b.length >= at + 12 && b[at]! >= 12 && b[at + 8] === 0x2e && b[at + 9] === 0x46 && b[at + 10] === 0x49 && b[at + 11] === 0x54

/** Adds one point. Both forms of altitude and speed may be present, and the finer one is used. */
function addPoint(track: Track, time: number, n: Record<number, number>) {
  const first = (a: number | undefined, b: number | undefined) => a !== undefined && Number.isFinite(a) ? a : b ?? NaN
  track.add(time + EPOCH, {
    lat: n[0]! * DEGREES, lng: n[1]! * DEGREES, altitude: first(n[78], n[2]) / 5 - 500, hr: n[3], cadence: first(n[4]! + first(n[53], 0) / 128, first(n[4], n[52]! / 256)),
    meters: n[5]! / 100, speed: first(n[73], n[6]) / 1000, watts: n[7], temp: n[13], breaths: first(n[108]! / 100, n[99]),
  })
}

/** Reads one recording that starts at `from`. Stops at the first thing that cannot be right and keeps what came before it. */
function readPart(bytes: Uint8Array, from: number): Part {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength), claimed = view.getUint32(from + 4, true)
  let at = from + bytes[from]!
  // A device that lost power leaves the size at 0. A file that was cut off is shorter than its size.
  const full = claimed > 0 && at + claimed <= bytes.length, stop = full ? at + claimed : bytes.length, end = full ? stop + 2 : bytes.length
  const part: Part = { end, damaged: !full, type: NaN, sessions: [], maker: NaN, track: new Track() }
  const written = full && stop + 2 <= bytes.length ? view.getUint16(stop, true) : 0
  if (written && written !== fitCrc(bytes, from, stop)) part.damaged = true
  const definitions: (Definition | undefined)[] = []; let last = 0

  while (at < stop) {
    const head = bytes[at++]!, short = head >= 0x80, local = short ? head >> 5 & 3 : head & 15
    if (!short && head & 0x40) {
      if (at + 5 > stop) { part.damaged = true; break }
      const little = bytes[at + 1] === 0, message = view.getUint16(at + 2, little), count = bytes[at + 4]!; at += 5
      if (at + count * 3 > stop) { part.damaged = true; break }
      const fields: Field[] = [], keep = WANTED.has(message); let size = 0
      for (let i = 0; i < count; i++, at += 3) {
        const f = { num: bytes[at]!, at: size, size: bytes[at + 1]!, base: bytes[at + 2]! }; size += f.size
        // A field whose size does not fit its type is skipped.
        if ((keep || f.num === 253) && f.size >= (SIZES[f.base & 0x1f] ?? 256)) fields.push(f)
      }
      if (head & 0x20) {   // Fields made up by an app on the device. Only their sizes matter here.
        const extra = at < stop ? bytes[at++]! : 256
        if (at + extra * 3 > stop) { part.damaged = true; break }
        for (let i = 0; i < extra; i++, at += 3) size += bytes[at + 1]!
      }
      definitions[local] = { message, size, little, fields }
      continue
    }
    const d = definitions[local]
    if (!d || at + d.size > stop) { part.damaged = true; break }
    const m: Message = { numbers: {}, texts: {} }
    for (const f of d.fields) if ((f.base & 0x1f) === 7) m.texts[f.num] = textAt(bytes, at + f.at, f.size); else m.numbers[f.num] = valueAt(view, at + f.at, f.base, d.little)
    at += d.size
    // A short header holds only the last five bits of the time.
    if (short) last += (head & 31) - (last & 31) + ((head & 31) < (last & 31) ? 32 : 0)
    else if (m.numbers[253]! >= 0) last = m.numbers[253]!
    const n = m.numbers
    if (d.message === MESSAGE.record) { if (last >= FIRST_DATE && (short || n[253]! >= 0)) addPoint(part.track, last, n) }
    else if (d.message === MESSAGE.session) { if (part.sessions.length < MOST_PARTS) part.sessions.push(m) }
    else if (d.message === MESSAGE.activity) part.activity = m
    else if (d.message === MESSAGE.sport) part.sport ??= m
    else if (d.message === MESSAGE.file) { part.type = n[0] ?? NaN; part.maker = n[1] ?? NaN; part.product = m.texts[8] }
    else if (d.message === MESSAGE.device && n[0] === 0) part.product ||= m.texts[27]
  }
  return part
}

/** The kind of riding, from the numbers for sport and sub-sport. E-bikes and hand cycles are kept apart, as intervals.icu does. */
function kindOf(sport = NaN, sub = NaN): Pick<Recorded, 'sport' | 'indoor' | 'virtual'> {
  const cycling = sport === 2 && ![12, 28, 47, 88, 127].includes(sub) || sport === 4 && (sub === 5 || sub === 6)
  return { sport: cycling ? 'cycling' : sport > 0 ? 'other' : undefined, ...(sub === 58 ? { virtual: true } : sub === 5 || sub === 6 ? { indoor: true } : {}) }
}

/** Local time minus UTC. Some programs write UTC in both places, so no difference counts as not known. */
function offsetOf(activity: Message | undefined) {
  const off = Math.round((activity?.numbers[5]! - activity?.numbers[253]!) / 900) * 900
  return off && Math.abs(off) <= 14 * 3600 ? off : undefined
}

function recordingsIn(p: Part): Recorded[] {
  const maker = MAKERS[p.maker], device = p.product && maker && !p.product.toLowerCase().includes(maker.toLowerCase()) ? `${maker} ${p.product}` : p.product || maker
  const base = { device, offset: offsetOf(p.activity), ...(device && isVirtualDevice(device) ? { virtual: true } : {}) }
  const date = (v = NaN) => v >= FIRST_DATE ? v + EPOCH : undefined
  if (!p.sessions.length) return p.track.time.length ? [{ ...base, ...kindOf(p.sport?.numbers[0], p.sport?.numbers[1]), track: p.track }] : []
  const sessions = p.sessions.map(({ numbers: n }): Recorded & { from: number } => ({ ...base, ...kindOf(n[5], n[6]), track: p.track, from: date(n[2]) ?? 0, startTime: date(n[2]), seconds: (n[59]! > 0 ? n[59]! : n[8] ?? NaN) / 1000 })).sort((a, b) => a.from - b.from)
  if (sessions.length === 1) return sessions
  // Several sports in one file, such as a triathlon. Each point belongs to the last sport that had started.
  sessions.forEach(s => { s.track = new Track() })
  p.track.time.forEach((t, i) => {
    const s = sessions.findLast(s => s.from <= t) ?? sessions[0]!
    s.track.add(t, Object.fromEntries(Object.entries(p.track.columns).map(([k, v]) => [k, v[i]!])))
  })
  return sessions
}

export function readFit(bytes: Uint8Array): { recordings: Recorded[]; damaged: boolean } {
  const recordings: Recorded[] = []; let at = 0, damaged = false, other = false
  for (let k = 0; k < MOST_PARTS && isFit(bytes, at); k++) {
    const p = readPart(bytes, at); at = p.end; damaged ||= p.damaged
    // Courses hold points as well, but nobody rode them. Type 4 is a recorded activity.
    if (Number.isFinite(p.type) && p.type !== 4 && !p.sessions.length) other = true
    else recordings.push(...recordingsIn(p))
  }
  if (!recordings.length && other && !damaged) throw new NotARide('This file came from a bike computer or watch, but it is not a recorded ride.')
  return { recordings, damaged }
}
/** A sound file that holds something else, such as a course or a workout. */
export class NotARide extends Problem {}
