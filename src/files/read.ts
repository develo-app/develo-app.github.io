// Reads the ride files a rider chooses, or a zip of them, one at a time. Works in the page, in
// a worker and in Node, and sends nothing anywhere.
import { isFit, NotARide, readFit } from './fit.ts'
import { Problem, toRide, type FileRide } from './track.ts'
import { budgetFor, entriesOf, inflate, load, MOST_FILE, MOST_INNER_ZIP, sizeOf, type Budget, type Source } from './unpack.ts'
import { readXml } from './xml.ts'

export type { FileRide }
/** `bytes` can be a File from the page. It is then read when its turn comes, and a large zip is never in memory as a whole. */
export interface Given { name: string; bytes: Source }
export type Read =
  /** One file can give several rides, each with the same `file`. `note` says that part of the ride may be missing. */
  | { file: string; ride: FileRide; note?: string }
  /** `notARide` marks files that are fine but hold something else, such as a photo in a chosen folder. */
  | { file: string; problem: string; notARide?: true }

const DAMAGED = 'This file is cut off or damaged, so part of the ride may be missing.'
const EMPTY = 'This file is empty.'
/** Zips inside zips, as in the Garmin export. */
const MOST_DEPTH = 3

const baseName = (name: string) => name.slice(name.lastIndexOf('/') + 1)
/** Files a computer adds by itself. These are left out without a word. */
const hidden = (name: string) => name === '' || name.endsWith('/') || /(^|\/)(\.|__MACOSX\/|Thumbs\.db$|desktop\.ini$)/i.test(name)
const isRideName = (name: string) => /\.(fit|tcx|gpx|gz|zip)$/i.test(baseName(name))
const isGzip = (b: Uint8Array) => b[0] === 0x1f && b[1] === 0x8b
const isZip = (b: Uint8Array) => b[0] === 0x50 && b[1] === 0x4b && (b[2] === 3 && b[3] === 4 || b[2] === 5 && b[3] === 6)

function textOf(b: Uint8Array) {
  const kind = b[0] === 0xff && b[1] === 0xfe ? 'utf-16le' : b[0] === 0xfe && b[1] === 0xff ? 'utf-16be' : 'utf-8'
  return new TextDecoder(kind).decode(b)
}

function* ridesIn(file: string, bytes: Uint8Array): Generator<Read> {
  if (!bytes.length) throw new Problem(EMPTY)
  const { recordings, damaged } = isFit(bytes) ? readFit(bytes) : readXml(textOf(bytes)); let any = false
  for (const r of recordings) { const ride = toRide(r); if (ride) { any = true; yield { file, ride, ...(damaged ? { note: DAMAGED } : {}) } } }
  if (!any) throw new Problem(damaged ? 'This file is cut off or damaged, and no ride could be read from it.' : 'There is no recorded ride in this file.')
}

/** Turns anything that goes wrong into a sentence, so one bad file never stops the others. */
async function* guarded(file: string, run: () => AsyncGenerator<Read>): AsyncGenerator<Read> {
  try { yield* run() } catch (e) {
    yield { file, problem: e instanceof Problem ? e.message : 'This file could not be read.', ...(e instanceof NotARide ? { notARide: true as const } : {}) }
  }
}

async function* open(file: string, source: Source, budget: Budget, depth: number): AsyncGenerator<Read> {
  const head = await load(source instanceof Blob ? source.slice(0, 4) : source.subarray(0, 4))
  if (isZip(head)) {
    if (depth >= MOST_DEPTH) throw new Problem('This zip file is packed inside too many others. Unzip it first, then choose the folder.')
    let any = false
    for await (const e of entriesOf(source, budget)) {
      if (hidden(e.name)) continue
      any = true; yield* one(`${file}/${e.name}`, () => /\.zip$/i.test(e.name) ? e.open(MOST_INNER_ZIP, true) : e.open(MOST_FILE), budget, depth + 1)
    }
    if (!any) throw new Problem('This zip file is empty.')
    return
  }
  if (sizeOf(source) > MOST_FILE) throw new Problem('This file is far larger than any ride, so it was not read.')
  if (!isGzip(head)) return yield* ridesIn(file, await load(source))
  const bytes = await inflate(source, 'gzip', MOST_FILE, budget)
  if (isGzip(bytes) || isZip(bytes)) throw new Problem('This file is packed twice. Unpack it first, then choose the files.')
  yield* ridesIn(file, bytes)
}

async function* one(file: string, get: () => Source | Promise<Source>, budget: Budget, depth: number): AsyncGenerator<Read> {
  yield* guarded(file, async function* () {
    if (!isRideName(file)) throw new NotARide('This is not a ride file. Ride files end in .fit, .tcx or .gpx, and can be inside a .gz or .zip file.')
    yield* open(file, await get(), budget, depth)
  })
}

/** Reads the files in the order given. Ask for the next ride only when the last one has been used, and only one is in memory. */
export async function* readFiles(files: Iterable<Given> | AsyncIterable<Given>): AsyncGenerator<Read> {
  for await (const { name, bytes } of files) if (!hidden(name)) yield* one(name, () => bytes, budgetFor(sizeOf(bytes)), 0)
}
