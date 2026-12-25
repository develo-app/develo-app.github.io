// Downloading rides from a made-up intervals.icu, with everything that can go wrong on the way.
import 'fake-indexeddb/auto'
import assert from 'node:assert/strict'
import { afterEach, beforeEach, test } from 'node:test'
import { deflateRawSync } from 'node:zlib'
import { streamOf, summaryOf, type SavedStream } from '../src/connect/activity.ts'
import { notesFor, openAccount, originsOf, sentenceFor, type Account, type Status } from '../src/connect/connect.ts'
import type { Kept } from '../src/connect/download.ts'
import { DOWNLOAD, TIMES } from '../src/connect/limits.ts'
import { localDate } from '../src/demo.ts'
import { fitCrc } from '../src/files/fit.ts'
import type { Result } from '../src/store/database.ts'
import { eraseRides, openStore, type Connection, type Store } from '../src/store/rides.ts'

// ---- a made-up intervals.icu ----
interface Made { id: string; start_date_local: string; start_date?: string; source?: string; type?: string; moving_time?: number; elapsed_time?: number; stream_types?: string[]; [k: string]: unknown }
const wave = (n: number, f: (i: number) => number) => Array.from({ length: n }, (_, i) => f(i))
/** The recording follows from the id, so that every ride is different and none has to be kept. */
function recording(a: Made): Record<string, number[]> {
  const n = a.moving_time!, k = Number(a.id.replace(/\D/g, '')) % 40
  return { time: wave(n, i => i), watts: wave(n, i => 150 + k + i % 5), heartrate: wave(n, i => 125 + i % 3), cadence: wave(n, () => 85), distance: wave(n, i => i * 8), altitude: wave(n, i => 100 + i % 50 / 5), velocity_smooth: wave(n, () => 8) }
}
/** Name, field number, size, type, and the value as a FIT file holds it. */
const FIT: [string, number, number, number, (v: number) => number][] = [['time', 253, 4, 0x86, v => v], ['watts', 7, 2, 0x84, v => v], ['heartrate', 3, 1, 2, v => v], ['cadence', 4, 1, 2, v => v], ['distance', 5, 4, 0x86, v => v * 100], ['altitude', 2, 2, 0x84, v => (v + 500) * 5], ['velocity_smooth', 6, 2, 0x84, v => v * 1000]]
function fitOf(a: Made): Uint8Array {
  const r = recording(a), start = Date.parse(a.start_date!) / 1000 - 631065600, body: number[] = []
  const put = (v: number, size: number) => { for (let i = 0; i < size; i++) body.push(Math.floor(v / 2 ** (8 * i)) & 255) }
  body.push(0x40, 0, 0); put(0, 2); body.push(1, 0, 1, 0, 0, 4)
  body.push(0x41, 0, 0); put(20, 2); body.push(FIT.length); for (const [, num, size, base] of FIT) body.push(num, size, base)
  for (let i = 0; i < r.time!.length; i++) { body.push(1); for (const [name, , size, , to] of FIT) put(Math.round(to(r[name]![i]!)) + (name === 'time' ? start : 0), size) }
  const head = [14, 0x20, 0, 0]; for (let i = 0; i < 4; i++) head.push(body.length >>> 8 * i & 255); head.push(0x2e, 0x46, 0x49, 0x54, 0, 0)
  const all = Uint8Array.from([...head, ...body, 0, 0]), crc = fitCrc(all, 0, all.length - 2); all[all.length - 2] = crc & 255; all[all.length - 1] = crc >> 8; return all
}
function zipOf(files: { name: string; bytes: Uint8Array }[]): Uint8Array<ArrayBuffer> {
  const parts: Uint8Array[] = [], list: Uint8Array[] = []; let at = 0
  for (const f of files) {
    const name = new TextEncoder().encode(f.name), data = deflateRawSync(f.bytes), h = new DataView(new ArrayBuffer(46))
    h.setUint32(0, 0x02014b50, true); h.setUint16(4, 20, true); h.setUint16(6, 20, true); h.setUint16(10, 8, true); h.setUint32(20, data.length, true); h.setUint32(24, f.bytes.length, true); h.setUint16(28, name.length, true); h.setUint32(42, at, true)
    const all = new Uint8Array(h.buffer); list.push(all, name)
    for (const p of [Uint8Array.of(0x50, 0x4b, 3, 4), all.slice(6, 32), name, data]) { parts.push(p); at += p.length }
  }
  const e = new DataView(new ArrayBuffer(22)); e.setUint32(0, 0x06054b50, true); e.setUint16(8, files.length, true); e.setUint16(10, files.length, true); e.setUint32(12, list.reduce((n, p) => n + p.length, 0), true); e.setUint32(16, at, true)
  return new Uint8Array(Buffer.concat([...parts, ...list, new Uint8Array(e.buffer)]))
}
interface Asked { what: 'list' | 'zip' | 'streams' | 'disconnect'; q: URLSearchParams; ids: string[]; address: string }
const made = (activities: Made[]) => {
  const s = {
    activities, token: 'secret-token-1', asked: [] as Asked[], named: (a: Made) => `${a.id}_${String(a.name).replaceAll(' ', '_')}.fit`, mostListed: Infinity,
    /** Rides the zip leaves out, and rides whose file is cut off. */
    leftOut: [] as string[], cut: [] as string[],
    /** Answers instead of the usual one when it gives something. */
    instead: (_: Asked): Response | Error | Promise<Response | Error | undefined> | undefined => undefined,
    fetch: async (address: string, how: RequestInit): Promise<Response> => {
      const u = new URL(address), p = u.pathname, a: Asked = { what: p.endsWith('/activities') ? 'list' : p.endsWith('/download-fit-files') ? 'zip' : p.endsWith('/streams.json') ? 'streams' : 'disconnect', q: u.searchParams, ids: p.endsWith('/streams.json') ? [p.split('/').at(-2)!] : (u.searchParams.get('ids') ?? '').split(',').filter(Boolean), address }
      s.asked.push(a); if (how.signal?.aborted) throw new DOMException('stopped', 'AbortError')
      const stopped = new Promise<never>((_, no) => how.signal?.addEventListener('abort', () => no(new DOMException('stopped', 'AbortError')), { once: true })); stopped.catch(() => {})
      const other = await Promise.race([s.instead(a), stopped]); if (other instanceof Error) throw other; if (other) return other
      if (new Headers(how.headers).get('authorization') !== `Bearer ${s.token}`) return new Response('no', { status: 401 })
      if (a.what === 'list') {
        const from = a.q.get('oldest')!, to = a.q.get('newest') ?? '9999', fields = a.q.get('fields')!.split(',')
        const list = s.activities.filter(x => x.start_date_local >= from && x.start_date_local <= to).sort((x, y) => y.start_date_local.localeCompare(x.start_date_local)).slice(0, Math.min(s.mostListed, Number(a.q.get('limit') ?? Infinity)))
        return Response.json(list.map(x => Object.fromEntries(Object.entries(x).filter(([k]) => fields.includes(k)))))
      }
      const known = (id: string) => s.activities.find(x => x.id === id && x.type && x.stream_types?.length)
      if (a.what === 'zip') return new Response(zipOf(a.ids.filter(id => !s.leftOut.includes(id)).map(known).filter(x => !!x).map(x => ({ name: s.named(x), bytes: s.cut.includes(x.id) ? fitOf(x).slice(0, 6000) : fitOf(x) }))))
      if (a.what === 'streams') { const x = known(a.ids[0]!); return x ? Response.json(Object.entries(recording(x)).map(([type, data]) => ({ type, data }))) : new Response('none', { status: 404 }) }
      s.token = ''; return new Response(null)
    },
  }
  return s
}
const DAY = 864e5, iso = (t: number) => new Date(t).toISOString().slice(0, 19)
/** `n` rides, `every` days apart, the last one yesterday. The local time is two hours ahead of UTC. */
const rider = (n: number, every = 1, seconds = 900): Made[] => Array.from({ length: n }, (_, i) => {
  const t = Math.floor(Date.now() / DAY) * DAY - (1 + (n - 1 - i) * every) * DAY + 8 * 36e5
  return { id: `i${70001 + i}`, start_date_local: iso(t + 72e5), start_date: `${iso(t)}Z`, type: 'Ride', name: `Ride ${i + 1}`, moving_time: seconds, elapsed_time: seconds, icu_ftp: 240, icu_rolling_ftp: 200 + i, icu_weight: 70, source: 'GARMIN_CONNECT', device_name: 'Garmin Edge', analyzed: '2024-01-01T00:00:00Z', stream_types: ['time', 'watts', 'heartrate', 'cadence', 'distance', 'altitude', 'velocity_smooth'] }
})
// ---- end of the made-up intervals.icu ----

const usual = structuredClone({ DOWNLOAD, TIMES }), open: { close(): void }[] = [], logs: string[] = []
const is = <T>(r: Result<T>): T => { assert.ok(r.ok, r.ok ? '' : `${r.why}: ${r.detail}`); return r.value }
const ann: Connection = { token: 'secret-token-1', athleteId: 'i1', athleteName: 'Ann Example', scopes: ['ACTIVITY:READ'], connectedAt: '2026-12-01T10:00:00Z' }
const sleep = (ms: number) => new Promise(done => setTimeout(done, ms))
async function visit(server: Pick<ReturnType<typeof made>, 'fetch'>, connect = false) {
  const store: Store = is(await openStore()); if (connect) is(await store.connect(ann))
  const a: Account = await openAccount(store, { fetch: server.fetch }), seen: Status[] = []; open.push(a, store); a.watch(s => { seen.push(s) })
  const until = async (...at: Status['at'][]) => { for (let i = 0; !at.includes(a.status().at); i++) { assert.ok(i < 2000, `still ${a.status().at}, and not ${at}`); await sleep(5) } return a.status() }
  // The state from the last download stays until the next one says something, so a new one is waited for first.
  let known = 0
  const over = async () => { for (let i = 0; seen.length <= known && i < 200; i++) await sleep(5); await until('done', 'failed', 'stopped', 'off'); await sleep(10); known = seen.length; return a.status() }
  const rides = async () => is(await store.allRides()).map(r => r.ride).sort((x, y) => x.start!.localeCompare(y.start!))
  return { store, a, seen, until, over, rides, kept: async () => is(await store.get('sync')) as Kept, go: async (o?: Parameters<Account['start']>[0]) => { known = seen.length; a.start(o); return over() } }
}
async function tidy() {
  for (const x of open.splice(0)) x.close(); await sleep(20)
  Object.assign(DOWNLOAD, structuredClone(usual.DOWNLOAD), { batch: 50, first: 50 }); Object.assign(TIMES, structuredClone(usual.TIMES), { gap: 0, refused: 2, waits: { busy: [5, 5], server: [2, 2, 2, 2, 2], unreachable: [2, 2, 40] } }); is(await eraseRides())
}
const console_ = { log: console.log, error: console.error, warn: console.warn }
beforeEach(async () => { await tidy(); for (const k of ['log', 'error', 'warn'] as const) console[k] = (...x: unknown[]) => { logs.push(x.join(' ')) } })
afterEach(async () => { Object.assign(console, console_); await tidy() })
const count = (s: ReturnType<typeof made>, what: Asked['what']) => s.asked.filter(a => a.what === what).length
const why = (s: Status) => 'why' in s ? s.why : undefined

test('a new account arrives newest first in few requests, with the right threshold for every ride', async () => {
  const s = made(rider(75, 20)), v = await visit(s, true), end = await v.go()
  assert.equal(end.at, 'done'); assert.equal(end.counts.here, 75); assert.equal(end.counts.toFetch, 0); assert.equal(end.counts.completeAfter, '')
  assert.deepEqual([count(s, 'list'), count(s, 'zip'), count(s, 'streams')], [3, 2, 0]); assert.equal(s.asked.find(a => a.what === 'zip')!.ids[0], 'i70075')
  const rides = await v.rides(); assert.equal(rides.length, 75)
  assert.deepEqual(rides.map(r => r.ftp), [240, ...Array.from({ length: 74 }, (_, i) => 200 + i)]); assert.deepEqual(rides.map(r => r.ftpAfter), Array.from({ length: 75 }, (_, i) => 200 + i))
  // The file holds the same numbers as the streams here, so the ride is the same too.
  const a = s.activities[40]!, exact = summaryOf(a, streamOf(Object.entries(recording(a)).map(([type, data]): SavedStream => ({ type, data }))), { before: 239, after: 240 })
  assert.deepEqual(rides[40], exact)
  const middle = v.seen.filter(x => x.at === 'downloading' && x.counts.here > 10 && x.counts.here < 70); assert.ok(middle.length); for (const x of middle) assert.match(x.counts.completeAfter!, /^\d{4}-/)
  const acc = is(await v.store.get('account'))!; assert.equal(acc.ftp, 240); assert.equal(acc.rollingFtp!.watts, 274); assert.deepEqual(acc.missingDates, []); assert.equal(is(await v.store.get('rollingFtp'))!.length, 75)
  assert.deepEqual([...originsOf(is(await v.store.allRides())).values()][0], { source: 'GARMIN_CONNECT', device: 'Garmin Edge', analyzed: '2024-01-01T00:00:00Z', garmin: true })
})

test('a later visit asks once or twice, and finds new, edited, reanalyzed and deleted rides', async () => {
  const s = made(rider(30, 5)), v = await visit(s, true); await v.go(); s.asked.length = 0
  v.a.resume(); await v.over(); assert.equal(s.asked.length, 0, 'nothing is asked right after a check')
  Object.assign(s.activities[28]!, { name: 'Renamed', race: true, tags: ['intervals'], icu_weight: 69 }); Object.assign(s.activities[2]!, { name: 'Too old to be seen' })
  await v.go(); assert.deepEqual(s.asked.map(a => a.what), ['list']); const r = (await v.rides())[28]!; assert.deepEqual([r.name, r.race, r.intervalTag, r.weightKg, r.ftp], ['Renamed', true, 'Intervals', 69, 227])
  assert.equal((await v.rides())[2]!.name, 'Ride 3')

  s.asked.length = 0; s.activities.push({ ...rider(1)[0]!, id: 'i80000', name: 'New', start_date_local: iso(Date.now() - 36e5), start_date: `${iso(Date.now() - 108e5)}Z` }); s.activities[29]!.analyzed = '2024-02-02T00:00:00Z'; s.activities.splice(27, 1)
  await v.go(); const now = await v.rides(); assert.equal(now.length, 30); assert.equal(now.at(-1)!.name, 'New'); assert.ok(!now.some(r => r.id === 'i70028'))
  // The ride after the deleted one starts from another estimate. One watt less is too little to read it again.
  assert.deepEqual(s.asked.map(a => [a.what, ...a.ids]), [['list'], ['zip', 'i80000', 'i70030']]); assert.equal(now.find(r => r.id === 'i70029')!.ftp, 227)

  s.asked.length = 0; await v.go({ all: true }); assert.equal((await v.rides())[2]!.name, 'Too old to be seen'); assert.equal(count(s, 'zip') + count(s, 'streams'), 0)
})

test('names without an id are matched by time and length, and two rides that both fit are asked for by themselves', async () => {
  const all = rider(14); all[13] = { ...all[12]!, id: 'i70014', name: 'Second computer' }
  const s = made(all); s.named = a => `Morning ${a.start_date_local.slice(0, 10)}${a.id === 'i70014' ? ' (1)' : ''}.fit`
  const v = await visit(s, true), end = await v.go(); assert.equal(end.at, 'done'); assert.equal((await v.rides()).length, 14)
  assert.deepEqual(new Set(s.asked.filter(a => a.what === 'streams').flatMap(a => a.ids)), new Set(['i70013', 'i70014'])); assert.equal((await v.rides()).find(r => r.id === 'i70005')!.name, 'Ride 5')
})

test('a ride the zip leaves out or cuts off is asked for by itself, up to a number a day', async () => {
  const s = made(rider(20)); s.leftOut = ['i70015']; s.cut = ['i70010']; DOWNLOAD.singlesADay = 1
  const v = await visit(s, true), end = await v.go(); assert.deepEqual([end.at, why(end)], ['failed', 'tomorrow']); assert.deepEqual(s.asked.filter(a => a.what === 'streams').flatMap(a => a.ids), ['i70015'])
  // The part of the ride that could be read is shown until then.
  const before = (await v.rides()).find(r => r.id === 'i70010')!; assert.equal((await v.rides()).length, 20); assert.ok(before.facts!.secs < 900)
  await v.store.set('sync', { ...await v.kept(), singles: { day: '2000-01-01', used: 1 } } as Kept); assert.equal((await v.go()).at, 'done')
  assert.equal(count(s, 'streams'), 2); assert.equal(count(s, 'zip'), 1); assert.equal((await v.rides()).find(r => r.id === 'i70010')!.facts!.secs, 900)
})

test('broken zips and failing zips end in single requests, and never in a loop', async () => {
  for (const answer of [() => new Response('not a zip'), () => new Response(''), () => new Response('x', { status: 413 }), () => new Response('x', { status: 500 }), () => new Response(zipOf(rider(12).map(a => ({ name: `${a.id}_x.fit`, bytes: new Uint8Array(9) }))))]) {
    await tidy(); const s = made(rider(12)); s.instead = a => a.what === 'zip' ? answer() : undefined
    const v = await visit(s, true); assert.equal((await v.go()).at, 'done'); assert.equal((await v.rides()).length, 12); assert.equal(count(s, 'streams'), 12); assert.ok(count(s, 'zip') <= DOWNLOAD.zipFailures)
  }
})

test('one ride that always fails does not hold up the others', async () => {
  for (const wrong of [() => new Response('x', { status: 500 }), () => new TypeError('Failed to fetch'), () => new Response('[{')]) {
    await tidy(); const s = made(rider(60)); for (const a of s.activities) a.icu_rolling_ftp = 200 + 3 * (Number(a.id.slice(1)) - 70001); s.instead = a => a.ids.includes('i70055') ? wrong() : undefined
    const v = await visit(s, true), end = await v.go(); assert.equal(end.at, 'done'); assert.equal(end.counts.here, 59); assert.deepEqual((await v.kept()).unreadable.map(u => [u.id, u.why]), [['i70055', 'server']])
    // Its estimate no longer counts, so the next ride is worked out again.
    assert.equal((await v.rides()).find(r => r.id === 'i70056')!.ftp, 359); assert.equal(is(await v.store.get('account'))!.missingDates!.length, 1); assert.ok(s.asked.length < 40, `${s.asked.length} requests`)
    s.asked.length = 0; await v.go(); assert.ok(!s.asked.some(a => a.ids.includes('i70055')))
    s.instead = () => undefined; assert.equal((await v.go({ again: true })).counts.here, 60); assert.equal((await v.rides()).find(r => r.id === 'i70056')!.ftp, 362)
  }
})

test('Strava stubs, held back activities, other sports and rides without a recording are told apart', async () => {
  const all = rider(8); all[0] = { id: '1', start_date_local: all[0]!.start_date_local, source: 'STRAVA' }; all[1] = { id: 'i2', start_date_local: all[1]!.start_date_local, source: 'GARMIN_CONNECT' }
  all[2]!.type = 'Run'; delete all[3]!.stream_types
  const s = made(all), v = await visit(s, true), end = await v.go(); assert.deepEqual([end.at, end.counts.here, end.counts.strava, end.counts.heldBack, end.counts.unreadable], ['done', 4, 1, 1, 0])
  assert.equal(notesFor(end).length, 2); assert.deepEqual(is(await v.store.get('account'))!.missingDates, [all[3]!.start_date_local.slice(0, 10)])
  // A ride that is held back later stays here.
  all[7] = { id: all[7]!.id, start_date_local: all[7]!.start_date_local, source: 'GARMIN_CONNECT' }; assert.equal((await v.go()).counts.here, 4); await v.go(); assert.equal(v.a.status().counts.heldBack, 2)
})

test('access that is withdrawn ends the download, forgets the token and keeps the rides', async () => {
  for (const status of [401, 403]) {
    await tidy(); DOWNLOAD.batch = 10; const s = made(rider(40)); let n = 0; s.instead = a => { if (a.what === 'zip') n++; return n > 1 ? new Response('no', { status }) : undefined }
    const v = await visit(s, true), end = await v.go(); assert.deepEqual([end.at, why(end)], ['failed', 'withdrawn']); assert.match(sentenceFor(end), /no longer accepts/)
    assert.equal(is(await v.store.connection()), null); assert.equal((await v.rides()).length, 10); assert.equal(why(await v.go()), 'withdrawn')
    s.instead = () => undefined; is(await v.store.connect(ann)); assert.equal((await v.go()).counts.here, 40)
  }
  // A refusal of one ride leaves the connection alone.
  await tidy(); const s = made(rider(3)); s.leftOut = ['i70002']; s.instead = a => a.what === 'streams' ? new Response('no', { status: 403 }) : undefined
  const v = await visit(s, true), end = await v.go(); assert.equal(end.at, 'done'); assert.deepEqual((await v.kept()).unreadable.map(u => u.why), ['refused']); assert.ok(is(await v.store.connection()))
})

test('a connection that ended is remembered until the rider connects or disconnects, and one refusal does not end it', async () => {
  const s = made(rider(5, 5)), v = await visit(s, true); await v.go(); s.token = 'another'; await v.go()
  // The next visit, and another tab that was open all along.
  const w = await visit(s); assert.deepEqual([w.a.status().at, why(w.a.status()), w.a.status().counts.here], ['failed', 'withdrawn', 5]); assert.match(sentenceFor(w.a.status()), /no longer accepts/)
  s.asked.length = 0; w.a.resume(); await sleep(30); assert.equal(why(w.a.status()), 'withdrawn'); assert.equal(s.asked.length, 0)
  assert.deepEqual(await w.a.disconnect(), { ended: true }); assert.equal(w.a.status().at, 'off'); assert.equal((await visit(s)).a.status().at, 'off'); await sleep(30); assert.equal(v.a.status().at, 'off')
  s.token = ann.token; is(await v.store.connect(ann)); s.token = 'another'; assert.equal(why(await v.go()), 'withdrawn')
  s.token = ann.token; is(await v.store.connect(ann)); assert.equal(is(await v.store.ended()), null); assert.equal((await v.go()).at, 'done')

  let left = 1; s.instead = a => a.what === 'list' && left-- > 0 ? new Response('no', { status: 403 }) : undefined
  assert.equal((await v.go()).at, 'done'); assert.ok(is(await v.store.connection()))
  left = 2; assert.equal(why(await v.go()), 'withdrawn'); assert.equal(is(await v.store.connection()), null)
})

test('failures are counted from the first day until something works again', async () => {
  const s = made(rider(5, 5)), v = await visit(s, true), today = (await v.go(), localDate()); assert.equal(v.a.status().failing, null)
  s.instead = () => new Response('x', { status: 500 }); assert.deepEqual((await v.go()).failing, { since: today, last: today })
  is(await v.store.set('sync', { ...await v.kept(), failing: { since: '2026-01-02', last: '2026-01-03' } } as Kept)); assert.deepEqual((await v.go()).failing, { since: '2026-01-02', last: today })
  assert.deepEqual((await visit(s)).a.status().failing, { since: '2026-01-02', last: today })
  s.instead = () => undefined; assert.equal((await v.go()).failing, null); assert.equal((await v.kept()).failing, null)
})

test('the first zip is small, and later ones are not', async () => {
  Object.assign(DOWNLOAD, { batch: 200, first: 20 }); const s = made(rider(75)), v = await visit(s, true), zips = () => s.asked.filter(a => a.what === 'zip').map(a => a.ids.length); await v.go(); assert.deepEqual(zips(), [20, 55])
  s.asked.length = 0; for (const a of s.activities) a.icu_rolling_ftp = (a.icu_rolling_ftp as number) + 5; await v.go({ all: true }); assert.deepEqual(zips(), [74])
})

test('small changes of the estimate are ignored until they add up', async () => {
  const s = made(rider(12)), v = await visit(s, true), move = async () => { s.asked.length = 0; for (const a of s.activities) a.icu_rolling_ftp = (a.icu_rolling_ftp as number) + 1; await v.go(); return s.asked.map(a => [a.what, a.ids.length]) }
  await v.go(); const before = (await v.rides()).map(r => r.ftp); assert.deepEqual(await move(), [['list', 0]]); assert.deepEqual((await v.rides()).map(r => r.ftp), before); assert.equal((await v.rides())[3]!.ftpAfter, 204)
  assert.deepEqual(await move(), [['list', 0], ['zip', 11]]); assert.equal((await v.rides())[3]!.ftp, before[3]! + 2)
})

test('only rides from before the newest one count as older rides on their way', async () => {
  DOWNLOAD.batch = 10; DOWNLOAD.first = 10; const s = made(rider(40)), v = await visit(s, true); await v.go(); assert.ok(v.seen.some(x => x.counts.here > 5 && x.counts.toFetch > 5 && x.counts.older))
  v.seen.length = 0; const [a, b] = rider(2), [c, d] = [{ ...a!, id: 'i80001', start_date_local: iso(Date.now() - 2 * 36e5) }, { ...b!, id: 'i80002', start_date_local: iso(Date.now() - 36e5) }]; s.activities.push(c, d); await v.go()
  assert.ok(v.seen.some(x => x.counts.toFetch === 2)); assert.ok(v.seen.every(x => !x.counts.older))
  // Rides that are read again are here, and are said to be.
  v.seen.length = 0; for (const x of s.activities) x.icu_rolling_ftp = (x.icu_rolling_ftp as number) + 9; await v.go(); const mid = v.seen.find(x => x.at === 'downloading')!; assert.ok(mid.counts.again > 30); assert.ok(!mid.counts.older); assert.equal(mid.counts.old, 0); assert.match(sentenceFor(mid), /^\d+ rides are being updated\. They stay usable in the meantime\.$/)
})

test('a deleted ride goes when there are few, and a list without most of many rides needs a second one a day later', async () => {
  const s = made(rider(5, 70)), v = await visit(s, true); await v.go(); const gone = s.activities.pop()!; await v.go(); assert.ok(!(await v.rides()).some(r => r.id === gone.id))
  await tidy(); const m = made(rider(20)), w = await visit(m, true); await w.go(); const all = m.activities; m.activities = all.slice(0, 3)
  assert.equal((await w.go()).counts.here, 20); assert.equal((await w.go()).counts.here, 20); const k = await w.kept(); assert.equal(k.doubt!.ids.length, 17)
  // A good list in between clears the doubt.
  m.activities = all; await w.go(); assert.equal((await w.kept()).doubt, null); m.activities = all.slice(0, 3); await w.go()
  is(await w.store.set('sync', { ...await w.kept(), doubt: { ids: all.slice(4).map(a => a.id), at: iso(Date.now() - 25 * 36e5) + 'Z' } } as Kept)); assert.equal((await w.go()).counts.here, 4, 'only what the first list was missing too'); assert.deepEqual((await w.rides()).map(r => r.id), all.slice(0, 4).map(a => a.id))
})

test('too many requests and a website in trouble are waited out, and given up in the end', async () => {
  DOWNLOAD.batch = 10; const s = made(rider(40)); let n = 0; s.instead = () => [2, 5, 6].includes(++n) ? new Response('x', { status: 429 }) : n === 8 ? new Response('x', { status: 503 }) : undefined
  const v = await visit(s, true); assert.equal((await v.go()).at, 'done'); assert.equal((await v.rides()).length, 40); assert.ok(v.seen.some(x => x.at === 'waiting' && x.why === 'busy' && x.until > '2020'))
  await tidy(); const b = made(rider(40)); b.instead = () => new Response('x', { status: 429 }); const w = await visit(b, true), end = await w.go(); assert.deepEqual([end.at, why(end), b.asked.length], ['failed', 'busy', 3]); assert.ok(Date.parse((await w.kept()).rest!) > Date.now() + 1e6)
  // The next visit waits as well.
  w.a.resume(); assert.equal(why(await w.until('waiting')), 'busy'); assert.equal(b.asked.length, 3); await w.a.stop()
  await tidy(); const d = made(rider(40)); d.instead = () => new Response('x', { status: 500 }); const x = await visit(d, true); assert.equal(why(await x.go()), 'server'); assert.equal(d.asked.length, 6)
  // A wait that intervals.icu asks for is kept, however long it is.
  await tidy(); const r = made(rider(40)); r.instead = () => new Response('x', { status: 429, headers: { 'Retry-After': '7200' } }); const y = await visit(r, true); await y.go(); assert.equal(r.asked.length, 1); assert.ok(Date.parse((await y.kept()).rest!) > Date.now() + 7e6)
})

test('a download that is stopped goes on where it was, and only when the rider wants it', async () => {
  DOWNLOAD.batch = 10; const s = made(rider(60)); let slow = 0; s.instead = async a => { if (a.what === 'zip' && ++slow === 2) await sleep(3000); return undefined }
  const v = await visit(s, true); v.a.start(); while (slow < 2) await sleep(5)
  const t = Date.now(); await v.a.stop(); assert.ok(Date.now() - t < 1000, 'a slow answer does not hold up the stop'); assert.equal(v.a.status().at, 'stopped'); assert.match(sentenceFor(v.a.status()), /^The download is stopped\. 10 rides of 60/)
  const w = await visit(s); assert.equal(w.a.status().at, 'stopped'); w.a.resume(); await sleep(30); assert.equal(w.a.status().at, 'stopped')
  s.asked.length = 0; assert.equal((await w.go()).at, 'done'); assert.equal((await w.rides()).length, 60); assert.equal(count(s, 'list'), 1); assert.ok(s.asked.filter(a => a.what === 'zip').every(a => !a.ids.includes('i70060')))
})

test('an answer that never comes ends in a smaller zip', async () => {
  TIMES.longest.zip = 80; const s = made(rider(30)); let n = 0; s.instead = async a => { if (a.what === 'zip' && ++n === 1) await sleep(5000); return undefined }
  const v = await visit(s, true); assert.equal((await v.go()).counts.here, 30); assert.deepEqual(s.asked.filter(a => a.what === 'zip').map(a => a.ids.length), [30, 10, 20])
})

test('only one of two tabs downloads, and the other one shows it and takes over', async () => {
  DOWNLOAD.batch = 10; const s = made(rider(60)); s.instead = async a => { if (a.what === 'zip') await sleep(60); return undefined }
  const v = await visit(s, true), w = await visit(s); v.a.start(); await v.until('listing', 'downloading'); w.a.start()
  await w.until('elsewhere'); for (let i = 0; !w.seen.some(x => x.at === 'elsewhere' && x.counts.here >= 10); i++) { assert.ok(i < 1000); await sleep(5) }
  v.a.close(); assert.equal((await w.until('done')).at, 'done'); assert.equal((await w.rides()).length, 60)
  assert.ok(s.asked.filter(a => a.what === 'zip').flatMap(a => a.ids).length <= 70, 'only the batch that was under way is asked for twice')
  // Stopping in one tab stops the other.
  await tidy(); DOWNLOAD.batch = 10; const a = made(rider(60)); a.instead = async q => { if (q.what === 'zip') await sleep(80); return undefined }
  const x = await visit(a, true), y = await visit(a); x.a.start(); await x.until('downloading'); y.a.start(); await y.until('elsewhere'); await y.a.stop(); assert.equal((await x.over()).at, 'stopped'); assert.equal(y.a.status().at, 'stopped'); const n = a.asked.length; await sleep(150); assert.equal(a.asked.length, n)
})

test('closing a tab is not taken for a stop by the rider, and a real stop is', async () => {
  DOWNLOAD.batch = 10; const s = made(rider(60)); s.instead = async a => { if (a.what === 'zip') await sleep(60); return undefined }
  const v = await visit(s, true), waits = await visit(s), idle = await visit(s); v.a.start(); await v.until('downloading'); waits.a.start(); await waits.until('elsewhere'); await idle.until('elsewhere')
  v.a.close(); await waits.until('done'); await sleep(30); assert.ok(![...waits.seen, ...idle.seen].some(x => x.at === 'stopped')); assert.equal(idle.a.status().at, 'done')
  await tidy(); DOWNLOAD.batch = 10; const b = made(rider(60)); b.instead = async a => { if (a.what === 'zip') await sleep(60); return undefined }
  const x = await visit(b, true), y = await visit(b); x.a.start(); await y.until('elsewhere'); await x.until('downloading'); await x.a.stop(); await sleep(60); assert.equal(y.a.status().at, 'stopped')
})

test('a tab that says nothing for a long time loses its turn', async () => {
  Object.assign(TIMES, { silence: 60, beat: 1e6 }); const s = made(rider(8)); let first = true; s.instead = async a => { if (a.what === 'list' && first) { first = false; await sleep(5000) } return undefined }
  const v = await visit(s, true), w = await visit(s); v.a.start(); await v.until('listing'); w.a.start(); await w.until('elsewhere'); assert.equal((await w.until('done')).at, 'done'); assert.equal((await w.rides()).length, 8)
})

test('disconnecting ends the access, keeps the rides, and says when intervals.icu was not told', async () => {
  const s = made(rider(7)), v = await visit(s, true); await v.go(); assert.deepEqual(await v.a.disconnect(), { ended: true }); assert.equal(count(s, 'disconnect'), 1); assert.equal(v.a.status().at, 'off'); assert.equal((await v.rides()).length, 7)
  is(await v.store.connect(ann)); s.instead = () => new TypeError('Failed to fetch'); assert.deepEqual(await v.a.disconnect(), { ended: false }); assert.equal(is(await v.store.connection()), null)
})

test('a wish to read everything again waits for the check that is under way', async () => {
  const s = made(rider(5)), v = await visit(s, true); v.a.start(); v.a.start(); v.a.start({ all: true }); for (let i = 0; count(s, 'list') < 4; i++) { assert.ok(i < 500, `${count(s, 'list')} lists`); await sleep(5) }
  await v.over(); await sleep(30); assert.equal(count(s, 'list'), 4); assert.equal(count(s, 'zip'), 1)
})

test('a list that is cut off is read to its end, and an empty answer removes nothing', async () => {
  const s = made(rider(50, 30)); s.mostListed = 12; const v = await visit(s, true); assert.equal((await v.go()).counts.here, 50)
  s.activities = []; assert.equal((await v.go({ all: true })).counts.here, 50)
})

test('rides made with older calculations are read again, unless their recording is held back by now', async () => {
  const s = made(rider(8)), v = await visit(s, true); await v.go(); const all = is(await v.store.allRides())
  const age = () => new Promise<void>((done, no) => { const r = indexedDB.open('develo'); r.onerror = no; r.onsuccess = () => { const t = r.result.transaction('rides', 'readwrite'); for (const x of all) t.objectStore('rides').put({ ...x, version: 0 }, `intervals:${x.ride.id}`); t.oncomplete = () => { r.result.close(); done() } } })
  await age(); s.asked.length = 0; await v.go(); assert.equal(count(s, 'zip'), 1); assert.deepEqual(is(await v.store.outOfDate()), [])

  s.activities[1] = { id: 'i70002', start_date_local: s.activities[1]!.start_date_local, source: 'GARMIN_CONNECT' }; delete s.activities[4]!.stream_types; s.activities[4]!.name = 'Renamed'
  s.asked.length = 0; await v.go(); assert.deepEqual(s.asked.map(a => a.what), ['list']); assert.equal((await v.rides())[4]!.name, 'Renamed'); assert.equal((await v.rides()).length, 8)
  await age(); await v.go(); assert.equal((await v.rides()).length, 8); assert.deepEqual((await v.kept()).unreadable.map(u => u.id).sort(), ['i70002', 'i70005'])
  s.asked.length = 0; await v.go(); assert.deepEqual(s.asked.map(a => a.what), ['list']); assert.notEqual(s.asked[0]!.q.get('oldest'), '1970-01-01')
})

test('erasing in the middle of a download ends it, and the token shows up nowhere', async () => {
  const s = made(rider(60)); s.instead = async a => { if (a.what === 'zip') await sleep(30); return undefined }
  const v = await visit(s, true); v.a.start(); await v.until('downloading'); is(await eraseRides()); const end = await v.over(); assert.deepEqual([end.at, 'store' in end && end.store], ['failed', 'erased'])
  for (const text of [JSON.stringify(v.seen), JSON.stringify(s.asked.map(a => a.address)), logs.join('\n')]) assert.ok(!text.includes('secret-token'))
  assert.deepEqual(logs, [])
})

test('an account without a usable ride says so, why, and what to do', async () => {
  const strava = made(rider(6).map(a => ({ id: a.id, start_date_local: a.start_date_local, source: 'STRAVA' }))), v = await visit(strava, true), s = await v.go(), text = sentenceFor(s)
  assert.match(text, /^No rides could be downloaded\. 6 activities in this account came from Strava, and intervals\.icu does not pass those on\. Open your ride files/); assert.deepEqual(notesFor(s), [])
  await tidy(); const none = await visit(made([]), true); assert.match(sentenceFor(await none.go()), /^No rides could be downloaded\. This account has no bike rides/)
})

test('rides made by an older version are said to stay usable, and are never counted as missing', () => {
  const counts = { here: 0, toFetch: 400, again: 400, old: 400, older: false, strava: 0, heldBack: 0, unreadable: 0, completeAfter: '' }, say = (at: string, more = {}) => sentenceFor({ at, checked: null, counts: { ...counts, ...more } } as Status)
  assert.equal(say('downloading'), '400 rides are being updated for a new version of Develo. They stay usable in the meantime.')
  assert.equal(say('stopped'), 'The download is stopped. 400 rides still have to be updated for a new version of Develo. They stay usable in the meantime.')
  assert.equal(say('downloading', { toFetch: 402 }), 'Downloading rides, newest first. 400 rides of 402 are here. 400 rides are being updated for a new version of Develo. They stay usable in the meantime.')
  assert.equal(say('downloading', { here: 30, toFetch: 10, again: 0, old: 0 }), 'Downloading rides, newest first. 30 rides of 40 are here.')
})

test('every state has a plain sentence', () => {
  const counts = { here: 1, toFetch: 0, again: 0, old: 0, older: false, strava: 0, heldBack: 0, unreadable: 0, completeAfter: null }
  for (const s of [{ at: 'off' }, { at: 'ready' }, { at: 'stopped' }, { at: 'starting' }, { at: 'listing' }, { at: 'downloading' }, { at: 'elsewhere' }, { at: 'done' }, ...['offline', 'unreachable', 'busy', 'server'].map(why => ({ at: 'waiting', why, until: '' })), ...['offline', 'unreachable', 'busy', 'server', 'withdrawn', 'tomorrow', 'broken', 'store'].map(why => ({ at: 'failed', why }))]) {
    const text = sentenceFor({ ...s, counts, checked: null } as Status); assert.match(text, /^[A-Z1-9].*\.$/); assert.doesNotMatch(text, /[–—]|undefined|\bwe\b/i)
  }
})
