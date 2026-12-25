import assert from 'node:assert/strict'
import { test } from 'node:test'
import { deflateRawSync, gzipSync } from 'node:zlib'
import { fitCrc } from '../src/files/fit.ts'
import { readFiles, type FileRide, type Given, type Read } from '../src/files/read.ts'
import { guessOffset } from '../src/files/track.ts'
import { scan, timeFrom } from '../src/files/xml.ts'

// ---- A small writer for made-up files ----
const START = Date.UTC(2024, 4, 3, 16, 0, 0) / 1000, EPOCH = 631065600, T = START - EPOCH
const TYPES = { enum: [0x00, 1], s8: [0x01, 1], u8: [0x02, 1], text: [0x07, 12], u16: [0x84, 2], s32: [0x85, 4], u32: [0x86, 4] } as const
type Type = keyof typeof TYPES
/** Field number, type, and a value for each message. Null is written as missing. */
type Row = (number | string | null)[]
interface Block { message: number; fields: [number, Type][]; rows: Row[]; big?: boolean; /** Bytes of made-up fields added to each message. */ extra?: number; /** Leave out the time and put its last bits in the header. */ short?: number[] }

function put(out: number[], type: Type, v: number | string | null, big = false) {
  const [, size] = TYPES[type]; if (type === 'text') { for (let i = 0; i < size; i++) out.push(i < size - 1 ? String(v ?? '').charCodeAt(i) || 0 : 0); return }
  const none = { enum: 0xff, s8: 0x7f, u8: 0xff, u16: 0xffff, s32: 0x7fffffff, u32: 0xffffffff }[type], x = (v === null ? none : Number(v)) >>> 0
  for (let i = 0; i < size; i++) out.push(x >>> 8 * (big ? size - 1 - i : i) & 255)
}
function fit(blocks: Block[], o: { size?: number; crc?: number } = {}): Uint8Array {
  const body: number[] = []
  blocks.forEach((b, k) => {
    const local = k % 4
    body.push(0x40 | local | (b.extra ? 0x20 : 0), 0, b.big ? 1 : 0); put(body, 'u16', b.message, b.big); body.push(b.fields.length)
    for (const [num, type] of b.fields) body.push(num, TYPES[type][1], TYPES[type][0])
    if (b.extra) body.push(1, 0, b.extra, 0)
    b.rows.forEach((row, i) => {
      body.push(b.short ? 0x80 | local << 5 | b.short[i]! & 31 : local)
      row.forEach((v, j) => put(body, b.fields[j]![1], v, b.big)); for (let j = 0; j < (b.extra ?? 0); j++) body.push(0xab)
    })
  })
  const out = [14, 0x20, 0, 0]; put(out, 'u32', o.size ?? body.length); out.push(0x2e, 0x46, 0x49, 0x54, 0, 0, ...body)
  put(out, 'u16', o.crc ?? fitCrc(Uint8Array.from(out))); return Uint8Array.from(out)
}
const file = (type = 4, maker = 1): Block => ({ message: 0, fields: [[0, 'enum'], [1, 'u16']], rows: [[type, maker]] })
const session = (sport: number, sub: number, start = T, seconds = 600): Block => ({ message: 18, fields: [[253, 'u32'], [2, 'u32'], [5, 'enum'], [6, 'enum'], [8, 'u32']], rows: [[start + seconds, start, sport, sub, seconds * 1000]] })
const activity = (offset: number): Block => ({ message: 34, fields: [[253, 'u32'], [5, 'u32']], rows: [[T + 900, T + 900 + offset]] })
/** Time, power and heart rate. */
const simple = (rows: Row[]): Block => ({ message: 20, fields: [[253, 'u32'], [7, 'u16'], [3, 'u8']], rows })
const steady = (n: number, from = T, watts = 200) => simple(Array.from({ length: n }, (_, i) => [from + i, watts + i % 5, 120 + i % 3]))

function zip(files: { name: string; bytes: Uint8Array; stored?: boolean; locked?: boolean }[]): Uint8Array {
  const chunks: Uint8Array[] = [], directory: Uint8Array[] = []; let at = 0
  for (const f of files) {
    const name = new TextEncoder().encode(f.name), data = f.stored ? f.bytes : new Uint8Array(deflateRawSync(f.bytes)), common = new DataView(new ArrayBuffer(26))
    common.setUint16(0, 20, true); common.setUint16(2, f.locked ? 1 : 0, true); common.setUint16(4, f.stored ? 0 : 8, true); common.setUint32(14, data.length, true); common.setUint32(18, f.bytes.length, true); common.setUint16(22, name.length, true)
    const fields = new Uint8Array(common.buffer), place = new Uint8Array(14); new DataView(place.buffer).setUint32(10, at, true)
    const local = [Uint8Array.of(0x50, 0x4b, 3, 4), fields, name, data]
    directory.push(Uint8Array.of(0x50, 0x4b, 1, 2, 20, 0), fields, place, name)
    for (const c of local) { chunks.push(c); at += c.length }
  }
  const size = directory.reduce((a, c) => a + c.length, 0), end = new DataView(new ArrayBuffer(18))
  end.setUint16(4, files.length, true); end.setUint16(6, files.length, true); end.setUint32(8, size, true); end.setUint32(12, at, true)
  return new Uint8Array(Buffer.concat([...chunks, ...directory, Uint8Array.of(0x50, 0x4b, 5, 6), new Uint8Array(end.buffer)]))
}

const all = async (...files: Given[]) => { const out: Read[] = []; for await (const r of readFiles(files)) out.push(r); return out }
const bytesOf = (s: string) => new TextEncoder().encode(s)
async function ride(bytes: Uint8Array, name = 'ride.fit'): Promise<FileRide> { const r = await all({ name, bytes }); assert.equal(r.length, 1); assert.ok('ride' in r[0]!, JSON.stringify(r[0])); return r[0].ride }
async function problem(bytes: Uint8Array, name = 'ride.fit') { const r = await all({ name, bytes }); assert.equal(r.length, 1); assert.ok('problem' in r[0]!, 'expected a problem'); return r[0] }
const list = (x: ArrayLike<number> | undefined) => Array.from(x ?? [])

// ---- FIT ----
test('a FIT ride gives its seconds, local time and setting', async () => {
  const degrees = (v: number) => Math.round(v * 2 ** 31 / 180)
  const r = await ride(fit([file(), { message: 20, fields: [[253, 'u32'], [0, 's32'], [1, 's32'], [2, 'u16'], [3, 'u8'], [4, 'u8'], [5, 'u32'], [6, 'u16'], [7, 'u16'], [13, 's8']],
    rows: Array.from({ length: 120 }, (_, i) => [T + i, degrees(10 + i / 1e4), degrees(-20), (100 + 500) * 5, 130, 90, i * 800, 8000, 210, -3]) }, session(2, 7), activity(-5 * 3600)]))
  assert.equal(r.start, '2024-05-03T11:00:00'); assert.equal(r.startUtc, '2024-05-03T16:00:00Z'); assert.equal(r.minutes, 2); assert.equal(r.sport, 'cycling'); assert.equal(r.indoor, false); assert.equal(r.device, 'Garmin'); assert.equal(r.sportGuessed, undefined)
  const s = r.stream!; assert.equal(s.watts.length, 120); assert.deepEqual([s.watts[5], s.hr[5], s.cadence![5], s.meters![5], s.altitude![5], s.speed![5], s.temp![5], s.clock![5]], [210, 130, 90, 40, 100, 8, -3, 5])
  assert.ok(Math.abs(s.lat![100]! - 10.01) < 1e-6 && Math.abs(s.lng![0]! + 20) < 1e-6)
})
test('the finer altitude and speed are used, in either byte order, and fields of apps are skipped', async () => {
  const b: Block = { message: 20, big: true, extra: 7, fields: [[253, 'u32'], [2, 'u16'], [78, 'u32'], [6, 'u16'], [73, 'u32'], [7, 'u16'], [108, 'u16'], [200, 'u32']], rows: [[T, 3000, 3001, 5000, 5005, 100, 2550, 9], [T + 1, 3000, null, 5000, null, 101, null, 9], [T + 2, 3000, 3002, 5000, 5006, 102, 2600, 9]] }
  const s = (await ride(fit([file(), b, session(2, 0)]))).stream!
  assert.deepEqual(list(s.altitude), [3001 / 5 - 500, 100, 3002 / 5 - 500]); assert.deepEqual(list(s.speed), [5.005, 5, 5.006]); assert.deepEqual(list(s.watts), [100, 101, 102]); assert.deepEqual(list(s.breaths), [25.5, NaN, 26])
})
test('short time headers count on past 32 seconds', async () => {
  const times = Array.from({ length: 70 }, (_, i) => T + 1 + i)
  const s = (await ride(fit([file(), simple([[T, 100, 100]]), { message: 20, fields: [[7, 'u16']], rows: times.map((_, i) => [101 + i]), short: times }]))).stream!
  assert.equal(s.watts.length, 71); assert.deepEqual(list(s.clock), Array.from({ length: 71 }, (_, i) => i)); assert.equal(s.watts[70], 170)
})
test('a missing value is not a zero, and a ride without power has none', async () => {
  const s = (await ride(fit([file(), simple([[T, 0, 100], [T + 1, null, 101], [T + 2, 150, 0], [T + 3, 151, null]]), session(2, 0)]))).stream!
  assert.deepEqual(list(s.watts), [0, NaN, 150, 151]); assert.deepEqual(list(s.hr), [100, 101, NaN, NaN]); assert.equal(s.cadence, undefined)
  const none = (await ride(fit([file(), simple([[T, null, 100], [T + 1, null, 101], [T + 2, null, 102]]), session(2, 0)]))).stream!
  assert.deepEqual(list(none.watts), []); assert.deepEqual(list(none.hr), [100, 101, 102])
})
test('stops are left out, and points every few seconds are filled in', async () => {
  const paused = await ride(fit([file(), steady(60), steady(60, T + 600), session(2, 0)])); assert.equal(paused.stream!.watts.length, 120); assert.equal(paused.stream!.clock![60], 600); assert.equal(paused.minutes, 2)
  const sparse = await ride(fit([file(), simple(Array.from({ length: 31 }, (_, i) => [T + 4 * i, 100 + 4 * i, 120])), session(2, 0)])); assert.equal(sparse.stream!.watts.length, 121); assert.equal(sparse.stream!.watts[6], 106); assert.equal(sparse.minutes, 2)
})
test('repeated, late and wrong times do not spoil a ride', async () => {
  const at = async (...times: number[]) => (await ride(fit([file(), simple(times.map((t, i) => [T + t, 100 + i, 120])), session(2, 0)]))).stream!
  // The later value for the same second counts.
  assert.deepEqual(list((await at(0, 1, 1, 2, 3)).watts), [100, 102, 103, 104])
  assert.deepEqual(list((await at(0, 1, 2, 1, 3, 4)).watts), [100, 101, 102, 104, 105])
  // One point with a time that fits nowhere.
  assert.deepEqual(list((await at(0, 1, 5000, 2, 3)).clock), [0, 1, 2, 3]); assert.deepEqual(list((await at(5000, 5001, 0, 5002, 5003)).clock), [0, 1, 2, 3])
  // A clock set back by an hour keeps every point.
  const back = await at(3600, 3601, 3602, 3603, 3, 4, 5, 6); assert.equal(back.watts.length, 8); assert.deepEqual(list(back.clock), [0, 1, 2, 3, 4, 5, 6, 7])
  // A clock that was years off for the first points.
  const late = await ride(fit([file(), simple([[T - 9e7, 90, 120], [T - 9e7 + 1, 90, 120], [T, 100, 120], [T + 1, 101, 120], [T + 2, 102, 120]]), session(2, 0)])); assert.equal(late.startUtc, '2024-05-03T16:00:00Z'); assert.equal(late.stream!.watts.length, 3)
})
test('files stored one after another and several sports in one file come apart', async () => {
  const chained = await all({ name: 'two.fit', bytes: new Uint8Array(Buffer.concat([fit([file(), steady(100), session(2, 0)]), fit([file(), steady(50, T + 9000), session(1, 0, T + 9000)])])) })
  assert.deepEqual(chained.map(r => 'ride' in r && [r.ride.sport, r.ride.stream!.hr.length]), [['cycling', 100], ['other', 50]])
  const tri = await all({ name: 'race.fit', bytes: fit([file(), steady(300), session(5, 0, T, 100), session(2, 7, T + 100, 150), session(1, 0, T + 250, 50)]) })
  assert.deepEqual(tri.map(r => 'ride' in r && [r.ride.sport, r.ride.startUtc!.slice(14, 19), r.ride.stream!.hr.length]), [['other', '00:00', 100], ['cycling', '01:40', 150], ['other', '04:10', 50]])
})
test('kinds of riding', async () => {
  const kind = async (sport: number, sub: number, maker = 1) => { const r = await ride(fit([file(4, maker), steady(60), session(sport, sub)])); return [r.sport, r.indoor, r.virtual] }
  assert.deepEqual(await kind(2, 6), ['cycling', true, undefined]); assert.deepEqual(await kind(2, 58), ['cycling', true, true]); assert.deepEqual(await kind(2, 0, 260), ['cycling', true, true])
  assert.deepEqual(await kind(2, 7), ['cycling', undefined, undefined]); assert.deepEqual(await kind(21, 28), ['other', undefined, undefined]); assert.deepEqual(await kind(1, 0), ['other', undefined, undefined])
  assert.equal((await ride(fit([file(), steady(60), session(0, 0)]))).sportGuessed, true)
})
test('a file that was cut off or changed gives what is left of it', async () => {
  const whole = fit([file(), steady(200), session(2, 0)]), cut = await all({ name: 'a.fit', bytes: whole.subarray(0, 1000) })
  assert.ok('ride' in cut[0]! && cut[0].note && cut[0].ride.sport === 'cycling' && cut[0].ride.stream!.watts.length > 100)
  const crashed = await all({ name: 'a.fit', bytes: fit([file(), steady(200)], { size: 0 }) }); assert.ok('ride' in crashed[0]! && crashed[0].note && crashed[0].ride.stream!.watts.length === 200)
  const wrong = await all({ name: 'a.fit', bytes: fit([file(), steady(200), session(2, 0)], { crc: 1 }) }); assert.ok('ride' in wrong[0]! && wrong[0].note)
  // Some programs never write the check number.
  const unset = await all({ name: 'a.fit', bytes: fit([file(), steady(200), session(2, 0)], { crc: 0 }) }); assert.ok('ride' in unset[0]! && !unset[0].note)
})
test('other FIT files, empty files and activities without points', async () => {
  assert.equal((await problem(fit([file(5)]))).notARide, true); assert.equal((await problem(fit([file(6), steady(60)]))).notARide, true)
  assert.match((await problem(new Uint8Array(0))).problem, /empty/); assert.equal((await problem(fit([file()]))).notARide, undefined)
  const typed = await ride(fit([file(), session(2, 6, T, 3600), activity(3600)])); assert.equal(typed.stream, null); assert.equal(typed.minutes, 60); assert.equal(typed.start, '2024-05-03T17:00:00')
})
test('damaged bytes never cause an error or a long wait', async () => {
  let seed = 90210; const next = () => (seed = seed * 48271 % 2147483647) / 2147483647
  const whole = fit([file(), { ...steady(80), extra: 3 }, simple([[T + 80, 1, 1]]), session(2, 0), activity(0)])
  for (let k = 0; k < 400; k++) {
    const b = Uint8Array.from(whole); for (let i = 0; i < 1 + k % 6; i++) b[Math.floor(next() * b.length)] = Math.floor(next() * 256)
    for (const r of await all({ name: 'x.fit', bytes: b })) if ('ride' in r) { assert.ok((r.ride.stream?.hr.length ?? 0) < 2500); assert.match(r.ride.start, /^\d{4}-\d\d-\d\dT/) } else assert.notEqual(r.problem, 'This file could not be read.')
  }
})

// ---- TCX and GPX ----
const stamp = (i: number, zone = 'Z') => new Date((START + i) * 1000).toISOString().slice(0, 19) + zone
const tcx = (points: string, sport = 'Biking', end = '</Track></Lap><Creator xsi:type="Device_t"><Name>Test Computer</Name></Creator></Activity></Activities></TrainingCenterDatabase>') =>
  `  <?xml version="1.0"?>\n<TrainingCenterDatabase xmlns:ns3="x"><Activities><Activity Sport="${sport}"><Id>${stamp(0)}</Id><Notes>Hills &amp; coffee</Notes><Lap StartTime="${stamp(0)}"><AverageHeartRateBpm><Value>99</Value></AverageHeartRateBpm><Track>${points}${end}`
test('a TCX ride, with prefixes and power', async () => {
  const point = (i: number) => `<Trackpoint><Time>${stamp(i)}</Time><AltitudeMeters>${50 + i}</AltitudeMeters><DistanceMeters>${i * 9}</DistanceMeters><HeartRateBpm><Value>${120 + i}</Value></HeartRateBpm><Cadence>85</Cadence><Extensions><ns3:TPX><ns3:Speed>9</ns3:Speed>${i === 2 ? '' : `<ns3:Watts>${200 + i}</ns3:Watts>`}</ns3:TPX></Extensions></Trackpoint>`
  const r = await ride(bytesOf(tcx([0, 1, 2, 3].map(point).join('\n'))), 'a.TCX'), s = r.stream!
  assert.deepEqual([r.sport, r.name, r.device, r.startUtc, r.indoor], ['cycling', 'Hills & coffee', 'Test Computer', '2024-05-03T16:00:00Z', undefined])
  assert.deepEqual(list(s.watts), [200, 201, NaN, 203]); assert.deepEqual(list(s.hr), [120, 121, 122, 123]); assert.deepEqual(list(s.meters), [0, 9, 18, 27]); assert.deepEqual(list(s.altitude), [50, 51, 52, 53]); assert.deepEqual(list(s.speed), [9, 9, 9, 9]); assert.equal(s.lat, undefined)
  const cut = await all({ name: 'a.tcx', bytes: bytesOf(tcx([0, 1, 2, 3].map(point).join(''), 'Biking', '<Trackpoint><Time>2024')) }); assert.ok('ride' in cut[0]! && cut[0].note && cut[0].ride.stream!.watts.length === 4)
  assert.equal((await ride(bytesOf(tcx([0, 1].map(point).join(''), 'Running')), 'a.tcx')).sport, 'other')
})
const gpx = (points: string, type = '<type>cycling</type>') => `\uFEFF<gpx creator="Test Watch" xmlns:gpxtpx="x"><metadata><time>2001-01-01T00:00:00Z</time></metadata><trk><name><![CDATA[Up <there>]]></name>${type}<trkseg>${points}</trkseg></trk></gpx>`
test('a GPX ride, with distance and speed worked out from positions', async () => {
  const point = (i: number) => `<trkpt lon='-30.5' lat="${(10 + i / 11119.5).toFixed(7)}"><ele>12.5</ele><time>${stamp(i)}</time><extensions><power>${150 + i}</power><gpxtpx:TrackPointExtension><gpxtpx:atemp>21</gpxtpx:atemp><gpxtpx:hr>140</gpxtpx:hr><gpxtpx:cad>88</gpxtpx:cad></gpxtpx:TrackPointExtension></extensions></trkpt>`
  const r = await ride(bytesOf(gpx(Array.from({ length: 121 }, (_, i) => point(i)).join(''))), 'a.gpx'), s = r.stream!
  assert.deepEqual([r.sport, r.name, r.device, r.indoor, r.minutes], ['cycling', 'Up <there>', 'Test Watch', false, 2]); assert.deepEqual([s.watts[7], s.hr[7], s.cadence![7], s.temp![7], s.altitude![7]], [157, 140, 88, 21, 12.5])
  assert.ok(Math.abs(s.meters![120]! - 1200) < 1, String(s.meters![120])); assert.ok(Math.abs(s.speed![60]! - 10) < 0.05)
  const moved = (await ride(bytesOf(gpx(Array.from({ length: 121 }, (_, i) => point(i < 60 ? i : i + 5000)).join('').replace(/<time>.*?<\/time>/g, (i => () => `<time>${stamp(i++)}</time>`)(0)))), 'a.gpx')).stream!; assert.ok(Math.abs(moved.meters![120]! - 1190) < 1, String(moved.meters![120]))   // One jump in the middle.
  const slow = Array.from({ length: 100 }, (_, i) => `<trkpt lat="${10 + i / 40000}" lon="5"><time>${stamp(i)}</time></trkpt>`).join('')
  const walk = await ride(bytesOf(gpx(slow, '')), 'a.gpx'); assert.deepEqual([walk.sport, walk.sportGuessed], ['other', true])
  assert.equal((await problem(bytesOf(gpx('<trkpt lat="1" lon="2"/><trkpt lat="1" lon="2"></trkpt>')), 'a.gpx')).notARide, true); assert.equal((await problem(bytesOf('<html></html>'), 'a.gpx')).notARide, true)
})
test('times in XML files', () => {
  assert.deepEqual(timeFrom('2024-05-03T16:00:00.5000000Z'), { time: START + 0.5 }); assert.deepEqual(timeFrom('2024-05-03T18:00:00+02:00'), { time: START, offset: 7200 }); assert.deepEqual(timeFrom('2024-05-03T16:00:00'), { time: START }); assert.ok(Number.isNaN(timeFrom('yesterday').time))
})
test('a file with only UTC gets the zone of this device, or of the place when that is far away', () => {
  const here = -new Date(START * 1000).getTimezoneOffset() * 60; assert.equal(guessOffset(START), here); assert.equal(guessOffset(START, here / 240), here)
  // Eight hours away, on the side where that is a longitude.
  const far = here > 0 ? here / 240 - 120 : here / 240 + 120; assert.equal(guessOffset(START, far), Math.round(far / 15) * 3600)
})
test('long and broken XML takes little time', async () => {
  const point = (i: number) => `<trkpt lat="${10 + i / 1e5}" lon="5"><time>${stamp(i)}</time><extensions><gpxtpx:hr>140</gpxtpx:hr></extensions></trkpt>`, from = performance.now()
  assert.equal((await ride(bytesOf(gpx(Array.from({ length: 40000 }, (_, i) => point(i)).join(''))), 'long.gpx')).stream!.hr.length, 40000)
  for (const bad of ['<'.repeat(2e6), '<!--'.repeat(5e5), '<a '.repeat(5e5), `<trkpt ${'lat '.repeat(5e5)}>`, '&'.repeat(2e6)]) scan(bad, { open() {}, close() {} })
  assert.ok(performance.now() - from < 5000)
})

// ---- Gzip and zip ----
const small = fit([file(), steady(60), session(2, 0)])
test('gzip, zip, folders and zips inside zips', async () => {
  const packed = new Uint8Array(gzipSync(small)), inner = zip([{ name: 'c.fit', bytes: small }])
  const outer = zip([{ name: 'rides/', bytes: new Uint8Array(0), stored: true }, { name: 'rides/a.fit', bytes: small }, { name: 'rides/b.fit.gz', bytes: packed, stored: true }, { name: 'more/inner.zip', bytes: inner }, { name: '__MACOSX/rides/._a.fit', bytes: small }, { name: 'photo.jpg', bytes: small }])
  const read = await all({ name: 'x/one.fit.gz', bytes: packed }, { name: '.DS_Store', bytes: small }, { name: 'export.zip', bytes: outer }, { name: 'again.zip', bytes: new Blob([outer as Uint8Array<ArrayBuffer>]) })
  const from = (z: string) => [[`${z}/rides/a.fit`, 60], [`${z}/rides/b.fit.gz`, 60], [`${z}/more/inner.zip/c.fit`, 60], [`${z}/photo.jpg`, 'not a ride']]
  assert.deepEqual(read.map(r => [r.file, 'ride' in r ? r.ride.stream!.hr.length : r.notARide ? 'not a ride' : r.problem]), [['x/one.fit.gz', 60], ...from('export.zip'), ...from('again.zip')])
})
test('one bad file in a zip does not stop the others', async () => {
  const read = await all({ name: 'z.zip', bytes: zip([{ name: 'bad.fit', bytes: bytesOf('nothing') }, { name: 'locked.fit', bytes: small, locked: true }, { name: 'good.fit', bytes: small }]) })
  assert.deepEqual(read.map(r => 'ride' in r), [false, false, true]); assert.match((read[1] as { problem: string }).problem, /password/)
})
test('damaged archives and archives made to fill the memory are refused', async () => {
  const whole = zip([{ name: 'a.fit', bytes: small }]); assert.match((await problem(whole.subarray(0, whole.length - 30), 'a.zip')).problem, /cut off/); assert.match((await problem(zip([]), 'a.zip')).problem, /empty/)
  const zeros = new Uint8Array(70 * 1024 * 1024); assert.match((await problem(new Uint8Array(gzipSync(zeros)), 'a.fit.gz')).problem, /larger/)
  // Each file is allowed, but together they hold far more than their packed size could.
  const forty = zeros.subarray(0, 40 * 1024 * 1024), many = await all({ name: 'a.zip', bytes: zip(Array.from({ length: 8 }, (_, i) => ({ name: `${i}.fit`, bytes: forty }))) })
  assert.ok(many.filter(r => 'problem' in r && /larger/.test(r.problem)).length >= 5)
  assert.match((await problem(Uint8Array.of(0x1f, 0x8b, 8, 0, 9, 9, 9, 9, 9, 9, 9, 9), 'a.fit.gz')).problem, /damaged/)
  // Every packed size, count and position in the directory changed at random.
  let seed = 7331; const next = () => (seed = seed * 48271 % 2147483647) / 2147483647
  for (let k = 0; k < 200; k++) { const b = Uint8Array.from(whole); for (let i = 0; i < 3; i++) b[b.length - 1 - Math.floor(next() * 80)] = Math.floor(next() * 256); for (const r of await all({ name: 'a.zip', bytes: b })) if ('problem' in r) assert.notEqual(r.problem, 'This file could not be read.') }
  const cut = new Uint8Array(gzipSync(fit([file(), steady(5000), session(2, 0)]))), part = await all({ name: 'a.fit.gz', bytes: cut.subarray(0, cut.length / 2 | 0) }); assert.ok('ride' in part[0]! && part[0].note)
})
test('a file is opened only when its turn comes', async () => {
  let opened = 0; const files = function* () { for (let i = 0; i < 5; i++) { opened++; yield { name: `${i}.fit`, bytes: small } } }
  const read = readFiles(files()); await read.next(); assert.equal(opened, 1); await read.next(); assert.equal(opened, 2); await read.return(undefined)
})
