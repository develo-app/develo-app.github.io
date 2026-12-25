// Opens gzip and zip files with the reader built into browsers and Node. Sizes written in a
// file are never trusted: unpacking stops as soon as more comes out than is allowed.
import { Problem } from './track.ts'

/** The bytes of a file, or the file itself, which is then read only where it is needed. */
export type Source = Uint8Array | Blob
export const sizeOf = (s: Source) => s instanceof Blob ? s.size : s.length
export const part = (s: Source, from: number, to: number): Source => s instanceof Blob ? s.slice(from, to) : s.subarray(from, to)
export const load = async (s: Source) => s instanceof Blob ? new Uint8Array(await s.arrayBuffer()) : s

const MB = 1024 * 1024
/** Large enough for a ride of a full day in the wordiest format. */
export const MOST_FILE = 60 * MB
/** A zip inside a zip has to be unpacked as a whole. */
export const MOST_INNER_ZIP = 500 * MB
const MOST_ENTRIES = 65535, MOST_DIRECTORY = 32 * MB
const TOO_BIG = 'This file is far larger than any ride, so it was not read.'

/** What may still be unpacked from one file the rider chose. Ride files shrink to a tenth at most, so a hundred times the size is plenty, and a zip made to fill the memory runs out quickly. */
export interface Budget { left: number }
export const budgetFor = (size: number): Budget => ({ left: 100 * MB + 100 * size })

/** Gives every piece to `take` as it is unpacked. */
async function unpack(s: Source, how: 'gzip' | 'deflate-raw', most: number, budget: Budget, take: (piece: Uint8Array<ArrayBuffer>) => void): Promise<number> {
  const packed = s instanceof Blob ? s : new Blob([s as Uint8Array<ArrayBuffer>]), reader = packed.stream().pipeThrough(new DecompressionStream(how)).getReader()
  let size = 0
  for (;;) {
    let next: ReadableStreamReadResult<Uint8Array<ArrayBuffer>>
    // Cut off, or followed by something else. What came out so far may still hold most of a ride.
    try { next = await reader.read() } catch { if (!size) throw new Problem('This file is damaged and could not be unpacked.'); break }
    if (next.done) break
    size += next.value.length; budget.left -= next.value.length
    if (size > most || budget.left < 0) { reader.cancel().catch(() => {}); throw new Problem(TOO_BIG) }
    take(next.value)
  }
  return size
}
export async function inflate(s: Source, how: 'gzip' | 'deflate-raw', most: number, budget: Budget): Promise<Uint8Array> {
  const chunks: Uint8Array[] = [], out = new Uint8Array(await unpack(s, how, most, budget, c => { chunks.push(c) })); let at = 0
  for (const c of chunks) { out.set(c, at); at += c.length }
  return out
}
/** For a large zip inside a zip. The browser can keep a Blob outside the memory of the page, so only a few megabytes are held here at a time. */
async function inflateToBlob(s: Source, most: number, budget: Budget): Promise<Blob> {
  const parts: Blob[] = []; let some: Uint8Array<ArrayBuffer>[] = [], held = 0
  const pass = () => { parts.push(new Blob(some)); some = []; held = 0 }
  await unpack(s, 'deflate-raw', most, budget, c => { some.push(c); held += c.length; if (held > 8 * MB) pass() }); pass()
  return new Blob(parts)
}

export interface Entry { name: string; /** Unpacks the entry. `large` gives a Blob where that saves memory. */ open(most: number, large?: boolean): Promise<Source> }

/** The files in a zip, from the directory at its end. Each is unpacked only when it is opened. */
export async function* entriesOf(zip: Source, budget: Budget): AsyncGenerator<Entry> {
  const size = sizeOf(zip), tailFrom = Math.max(0, size - 65557), tail = await load(part(zip, tailFrom, size)), v = new DataView(tail.buffer, tail.byteOffset, tail.byteLength)
  let e = tail.length - 22; while (e >= 0 && v.getUint32(e, true) !== 0x06054b50) e--
  if (e < 0) throw new Problem('This zip file is cut off or damaged. Try to download it again.')
  const count = v.getUint16(e + 10, true), length = v.getUint32(e + 12, true), from = v.getUint32(e + 16, true)
  if (count === MOST_ENTRIES || from === 0xffffffff || length > MOST_DIRECTORY) throw new Problem('This zip file is too large to open here. Unzip it first, then choose the folder.')
  const directory = await load(part(zip, from, from + length)), d = new DataView(directory.buffer, directory.byteOffset, directory.byteLength)
  for (let i = 0, at = 0; i < count; i++) {
    if (at + 46 > directory.length || d.getUint32(at, true) !== 0x02014b50) throw new Problem('The list of files in this zip file is damaged, so some files could not be read.')
    const flags = d.getUint16(at + 8, true), method = d.getUint16(at + 10, true), packed = d.getUint32(at + 20, true), nameLength = d.getUint16(at + 28, true), start = d.getUint32(at + 42, true)
    const name = new TextDecoder().decode(directory.subarray(at + 46, at + 46 + nameLength)); at += 46 + nameLength + d.getUint16(at + 30, true) + d.getUint16(at + 32, true)
    yield { name, async open(most, large = false) {
      if (flags & 1) throw new Problem('This file is locked with a password. Unzip it first, then choose the files.')
      const head = await load(part(zip, start, start + 30)), h = new DataView(head.buffer, head.byteOffset, head.byteLength)
      if (head.length < 30 || h.getUint32(0, true) !== 0x04034b50) throw new Problem('This file is damaged inside its zip file.')
      const data = start + 30 + h.getUint16(26, true) + h.getUint16(28, true), body = part(zip, data, data + packed)
      if (method === 8) return large ? inflateToBlob(body, most, budget) : inflate(body, 'deflate-raw', most, budget)
      if (method !== 0) throw new Problem('This zip file was packed in a way that cannot be opened here. Unzip it first, then choose the files.')
      budget.left -= sizeOf(body); if (sizeOf(body) > most || budget.left < 0) throw new Problem(TOO_BIG)
      return large ? body : load(body)
    } }
  }
}
