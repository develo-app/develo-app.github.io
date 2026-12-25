// Reads map tiles: elevations from PNG files and shapes from vector tiles (Mapbox Vector Tile 2.1). The PNG is decoded here and not through a canvas,
// because some browsers change the pixels a page reads back, and one step in the red channel is 256 meters.
export const EXTENT = 4096
export const tileX = (lng: number, z: number) => (lng + 180) / 360 * 2 ** z
export const tileY = (lat: number, z: number) => (1 - Math.asinh(Math.tan(lat * Math.PI / 180)) / Math.PI) / 2 * 2 ** z
export const lngAt = (x: number, z: number) => x / 2 ** z * 360 - 180
export const latAt = (y: number, z: number) => Math.atan(Math.sinh(Math.PI * (1 - 2 * y / 2 ** z))) * 180 / Math.PI
export interface Area { south: number; west: number; north: number; east: number }
/** The closest zoom at which the area is at most `most` tiles long. */
export function zoomFor(a: Area, most: number, top: number): number {
  for (let z = top; z > 0; z--) if (Math.max(tileX(a.east, z) - tileX(a.west, z), tileY(a.south, z) - tileY(a.north, z)) <= most) return z
  return 0
}
export function tilesIn(a: Area, z: number): { z: number; x: number; y: number }[] {
  const out = [], n = 2 ** z
  for (let y = Math.max(0, Math.floor(tileY(a.north, z))); y <= Math.min(n - 1, Math.floor(tileY(a.south, z))); y++) for (let x = Math.floor(tileX(a.west, z)); x <= Math.floor(tileX(a.east, z)); x++) out.push({ z, x: (x % n + n) % n, y })
  return out
}

// ---- elevations ----
/** The pixels of a PNG with 8 bits a channel, without interlacing. */
export async function readPng(file: Uint8Array): Promise<{ width: number; height: number; channels: number; pixels: Uint8Array }> {
  const v = new DataView(file.buffer, file.byteOffset, file.byteLength); if (v.byteLength < 33 || v.getUint32(0) !== 0x89504e47) throw new Error('not a PNG')
  const width = v.getUint32(16), height = v.getUint32(20), type = v.getUint8(25), channels = type === 2 ? 3 : type === 6 ? 4 : 0
  if (v.getUint8(24) !== 8 || !channels || v.getUint8(28) || width > 1024 || height > 1024) throw new Error('unknown PNG')
  const parts: Uint8Array<ArrayBuffer>[] = []; for (let at = 8; at + 12 <= v.byteLength;) { const n = v.getUint32(at); if (v.getUint32(at + 4) === 0x49444154) parts.push(new Uint8Array(file.subarray(at + 8, at + 8 + n))); at += 12 + n }
  const raw = new Uint8Array(await new Response(new Blob(parts).stream().pipeThrough(new DecompressionStream('deflate'))).arrayBuffer()), row = width * channels, out = new Uint8Array(row * height)
  if (raw.length < (row + 1) * height) throw new Error('short PNG')
  for (let y = 0; y < height; y++) {
    const kind = raw[y * (row + 1)]!, from = y * (row + 1) + 1, to = y * row
    for (let i = 0; i < row; i++) {
      const a = i >= channels ? out[to + i - channels]! : 0, b = y ? out[to + i - row]! : 0, c = y && i >= channels ? out[to + i - row - channels]! : 0, p = a + b - c, pa = Math.abs(p - a), pb = Math.abs(p - b), pc = Math.abs(p - c)
      out[to + i] = raw[from + i]! + (kind === 1 ? a : kind === 2 ? b : kind === 3 ? a + b >> 1 : kind === 4 ? pa <= pb && pa <= pc ? a : pb <= pc ? b : c : 0)
    }
  }
  return { width, height, channels, pixels: out }
}
/** Meters above the sea in the "terrarium" encoding. */
export const metersOf = (p: Uint8Array, i: number) => p[i]! * 256 + p[i + 1]! + p[i + 2]! / 256 - 32768

// ---- shapes ----
export type Ring = [x: number, y: number][]
export interface Feature { type: 1 | 2 | 3; tags: Record<string, string | number | boolean>; rings: Ring[] }
export type Layers = Record<string, { extent: number; features: Feature[] }>
class Reader {
  at = 0; b: Uint8Array; end: number
  constructor(b: Uint8Array) { this.b = b; this.end = b.length }
  int(): number { let v = 0, k = 1; for (;;) { const c = this.b[this.at++]; if (c === undefined) throw new Error('short tile'); v += (c & 127) * k; if (c < 128) return v; k *= 128 } }
  bytes(): Uint8Array { const n = this.int(), from = this.at; this.at += n; if (this.at > this.end) throw new Error('short tile'); return this.b.subarray(from, this.at) }
  skip(kind: number) { if (kind === 0) this.int(); else if (kind === 1) this.at += 8; else if (kind === 2) this.bytes(); else if (kind === 5) this.at += 4; else throw new Error('unknown field') }
  /** Calls back with the number and kind of every field. */
  each(f: (field: number, kind: number) => boolean | void) { while (this.at < this.end) { const k = this.int(); if (f(k >> 3, k & 7) !== true) this.skip(k & 7) } }
}
const text = new TextDecoder(), signed = (v: number) => v % 2 ? -(v + 1) / 2 : v / 2
function valueOf(b: Uint8Array): string | number | boolean {
  const r = new Reader(b), v = new DataView(b.buffer, b.byteOffset, b.byteLength); let out: string | number | boolean = ''
  r.each((f, kind) => {
    if (f === 1) out = text.decode(r.bytes()); else if (f === 2) { out = v.getFloat32(r.at, true); r.at += 4 } else if (f === 3) { out = v.getFloat64(r.at, true); r.at += 8 }
    else if (f === 4 || f === 5) out = r.int(); else if (f === 6) out = signed(r.int()); else if (f === 7) out = r.int() > 0; else { r.skip(kind) }
    return true
  })
  return out
}
function ringsOf(b: Uint8Array, type: number): Ring[] {
  const r = new Reader(b), out: Ring[] = []; let x = 0, y = 0, now: Ring = []
  while (r.at < r.end) {
    const c = r.int(), what = c & 7, n = c >> 3
    if (what === 7) { if (now[0]) now.push([...now[0]]); continue }
    for (let i = 0; i < n; i++) { x += signed(r.int()); y += signed(r.int()); if (what === 1 && (type !== 1 || !out.length)) out.push(now = []); now.push([x, y]) }
  }
  return out
}
/** The layers with these names. */
export function readTile(file: Uint8Array, wanted: ReadonlySet<string>): Layers {
  const out: Layers = {}, all = new Reader(file)
  all.each(f => {
    if (f !== 3) return
    const r = new Reader(all.bytes()), keys: string[] = [], values: (string | number | boolean)[] = [], rows: Uint8Array[] = []; let name = '', extent = EXTENT
    r.each(g => { if (g === 1) name = text.decode(r.bytes()); else if (g === 2) rows.push(r.bytes()); else if (g === 3) keys.push(text.decode(r.bytes())); else if (g === 4) values.push(valueOf(r.bytes())); else if (g === 5) extent = r.int(); else return; return true })
    if (wanted.has(name)) out[name] = { extent, features: rows.flatMap((b): Feature[] => {
      const q = new Reader(b), tags: Feature['tags'] = {}; let type = 0, shape: Uint8Array | null = null
      q.each(g => { if (g === 2) { const t = new Reader(q.bytes()); while (t.at < t.end) { const k = keys[t.int()], v = values[t.int()]; if (k !== undefined && v !== undefined) tags[k] = v } } else if (g === 3) type = q.int(); else if (g === 4) shape = q.bytes(); else return; return true })
      return shape && (type === 1 || type === 2 || type === 3) ? [{ type, tags, rings: ringsOf(shape, type) }] : []
    }) }
    return true
  })
  return out
}
