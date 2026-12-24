// Made-up ride files for tests, written the way a bike computer writes them. Nothing here comes from a real ride.
import { gzipSync } from 'node:zlib'
import type { Ride } from '../src/calc/evaluate.ts'
import { fitCrc } from '../src/files/fit.ts'

const EPOCH = 631065600
/** Seconds between UTC and the local time in the file. */
export const ZONE = -6 * 3600
interface Kind { sport?: number; sub?: number; maker?: number; product?: string; /** Leave these out. */ without?: ('power' | 'hr' | 'gps' | 'altitude')[] }
const TYPES = { enum: [0x00, 1], sint8: [0x01, 1], uint8: [0x02, 1], text: [0x07, 16], uint16: [0x84, 2], sint32: [0x85, 4], uint32: [0x86, 4] } as const
type Type = keyof typeof TYPES
const NONE: Record<Type, number> = { enum: 0xff, sint8: 0x7f, uint8: 0xff, text: 0, uint16: 0xffff, sint32: 0x7fffffff, uint32: 0xffffffff }

/** One FIT file with a point for every second of a made-up ride. */
export function fitOf(r: Ride, o: Kind = {}): Uint8Array {
  const s = r.stream!, n = s.watts.length, no = new Set(o.without), local = Date.parse(`${r.start ?? `${r.date}T09:00:00`}Z`) / 1000, at = local - ZONE - EPOCH
  const out: number[] = [], put = (type: Type, v: number | string) => {
    const size = TYPES[type][1]; if (type === 'text') { for (let i = 0; i < size; i++) out.push(i < size - 1 ? String(v).charCodeAt(i) || 0 : 0); return }
    const x = (Number.isFinite(v) ? Math.round(v as number) : NONE[type]) >>> 0; for (let i = 0; i < size; i++) out.push(x >>> 8 * i & 255)
  }
  const define = (slot: number, message: number, fields: [number, Type][]) => { out.push(0x40 | slot, 0, 0); put('uint16', message); out.push(fields.length); for (const [num, type] of fields) out.push(num, TYPES[type][1], TYPES[type][0]); return (...values: (number | string)[]) => { out.push(slot); values.forEach((v, i) => put(fields[i]![1], v)) } }
  define(0, 0, [[0, 'enum'], [1, 'uint16'], [8, 'text']])(4, o.maker ?? 1, o.product ?? '')
  const point = define(1, 20, [[253, 'uint32'], [7, 'uint16'], [3, 'uint8'], [5, 'uint32'], [2, 'uint16'], [6, 'uint16'], [0, 'sint32'], [1, 'sint32']]), half = 2 ** 31 / 180, pick = (x: ArrayLike<number> | undefined, i: number) => x?.[i] ?? NaN
  for (let i = 0; i < n; i++) {
    const m = pick(s.meters, i), before = pick(s.meters, i - 1)
    point(at + i, no.has('power') ? NaN : pick(s.watts, i), no.has('hr') ? NaN : pick(s.hr, i), m * 100, no.has('altitude') ? NaN : (pick(s.altitude, i) + 500) * 5, i ? (m - before) * 1000 : NaN, no.has('gps') ? NaN : pick(s.lat, i) * half, no.has('gps') ? NaN : pick(s.lng, i) * half)
  }
  define(2, 18, [[253, 'uint32'], [2, 'uint32'], [5, 'enum'], [6, 'enum'], [8, 'uint32']])(at + n, at, o.sport ?? 2, o.sub ?? (r.indoor ? 6 : 7), n * 1000)
  define(3, 34, [[253, 'uint32'], [5, 'uint32']])(at + n, at + n + ZONE)
  const head = [14, 0x20, 0, 0]; for (let i = 0; i < 4; i++) head.push(out.length >>> 8 * i & 255); head.push(0x2e, 0x46, 0x49, 0x54, 0, 0)
  const all = new Uint8Array(head.length + out.length + 2); all.set(head); all.set(out, head.length); const crc = fitCrc(all, 0, all.length - 2); all[all.length - 2] = crc & 255; all[all.length - 1] = crc >> 8
  return all
}
export const packed = (b: Uint8Array) => new Uint8Array(gzipSync(b))

/** A zip file with these files in it, stored as they are. */
export function zipOf(files: { name: string; bytes: Uint8Array }[]): Uint8Array {
  const parts: Uint8Array[] = [], directory: Uint8Array[] = []; let at = 0
  const block = (values: [number, number][]) => { const b = new Uint8Array(values.reduce((a, [size]) => a + size, 0)), v = new DataView(b.buffer); let i = 0; for (const [size, x] of values) { if (size === 2) v.setUint16(i, x, true); else v.setUint32(i, x, true); i += size } return b }
  for (const f of files) {
    const name = new TextEncoder().encode(f.name), size = f.bytes.length, same: [number, number][] = [[2, 20], [2, 0], [2, 0], [4, 0], [4, 0], [4, size], [4, size], [2, name.length], [2, 0]]
    directory.push(block([[4, 0x02014b50], [2, 20], ...same, [2, 0], [2, 0], [2, 0], [4, 0], [4, at]]), name)
    for (const p of [block([[4, 0x04034b50], ...same]), name, f.bytes]) { parts.push(p); at += p.length }
  }
  const length = directory.reduce((a, p) => a + p.length, 0)
  return new Uint8Array(Buffer.concat([...parts, ...directory, block([[4, 0x06054b50], [2, 0], [2, 0], [2, files.length], [2, files.length], [4, length], [4, at], [2, 0]])]))
}
