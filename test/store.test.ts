// Keeping rides in the browser, on a made-up database in memory. Everything here is made up.
import 'fake-indexeddb/auto'
import assert from 'node:assert/strict'
import { afterEach, beforeEach, test } from 'node:test'
import { forceCloseDatabase } from 'fake-indexeddb'
import { withoutCopies } from '../src/calc/clean.ts'
import { evaluate, summarize, type Ride, type RideSummary } from '../src/calc/evaluate.ts'
import { demoRides, RIDERS, TODAY } from '../src/demo.ts'
import { failed, NAME, SCHEMA, WAIT, WHY, type Result, type Why } from '../src/store/database.ts'
import { askToKeep, CALCULATIONS, eraseRides, fingerprintOf, openStore, type Changed, type Connection, type NewRide, type Store, type StoredRide } from '../src/store/rides.ts'

const recorded = new Map(RIDERS.map(r => [r.id, demoRides(r)])), demo = new Map([...recorded].map(([id, rides]) => [id, rides.map(summarize)])), some = demo.get('new')!
const activity = (ride: RideSummary): NewRide => ({ from: { kind: 'intervals', id: ride.id }, ride }), fromFile = (ride: RideSummary, fingerprint: string): NewRide => ({ from: { kind: 'file', fingerprint }, ride })
const ann: Connection = { token: 'made-up', athleteId: 'i1', athleteName: 'Ann Example', scopes: ['ACTIVITY:READ'], connectedAt: '2026-12-01T10:00:00Z' }, bob: Connection = { ...ann, athleteId: 'i2', athleteName: 'Bob Example' }

const stores: Store[] = [], usual = { ...WAIT }, real = globalThis.indexedDB
const is = <T>(r: Result<T>): T => { assert.ok(r.ok, r.ok ? '' : `${r.why}: ${r.detail}`); return r.value }
const fails = (r: Result<unknown>, why: Why) => { assert.ok(!r.ok, 'this should have failed'); assert.equal(r.why, why, r.detail) }
const opened = async () => { const s = is(await openStore()); stores.push(s); return s }
const pause = (ms = 30) => new Promise(done => setTimeout(done, ms))
/** The database as another program would open it, with no manners about closing. */
const raw = (version?: number, upgrade = (_: IDBDatabase) => {}) => new Promise<IDBDatabase>((done, no) => { const r = real.open(NAME, version); r.onupgradeneeded = () => upgrade(r.result); r.onsuccess = () => done(r.result); r.onerror = () => no(r.error) })
const swap = (name: string, value: PropertyDescriptor) => { const was = Object.getOwnPropertyDescriptor(globalThis, name); Object.defineProperty(globalThis, name, { configurable: true, ...value }); undo.push(() => was ? Object.defineProperty(globalThis, name, was) : Reflect.deleteProperty(globalThis, name)) }
const undo: (() => void)[] = []

const tidy = async () => { undo.splice(0).reverse().forEach(f => f()); Object.assign(WAIT, usual); stores.splice(0).forEach(s => s.close()); is(await eraseRides()) }
beforeEach(tidy); afterEach(tidy)

test('demo riders come back exactly, missing numbers included, and give the same answer', async () => {
  for (const [id, rides] of demo) {
    is(await eraseRides()); const s = await opened()
    assert.deepEqual(is(await s.addRides(rides.map(activity))), { added: rides.length, replaced: 0, unchanged: 0 })
    s.close()
    const got = is(await (await opened()).allRides()), byId = new Map(got.map(r => [r.ride.id, r.ride])), back = rides.map(r => byId.get(r.id)!)
    assert.equal(got.length, rides.length); assert.ok(got.every(r => r.version === CALCULATIONS))
    assert.deepStrictEqual(back, rides, id)
    assert.deepStrictEqual(evaluate(back, TODAY), evaluate(rides, TODAY), id)
    if (id === 'improving') { assert.ok(rides.length > 400); assert.ok(rides.some(r => Number.isNaN(r.watts)), 'a missing number has to be in the test') }
  }
})

test('typed arrays, missing numbers and negative zero stay what they are', async () => {
  const odd = { ...some[0]!, extra: { a: new Float64Array([1.1, NaN, -0]), b: new Uint8Array([1, 255]), c: [NaN, -0, Infinity], d: undefined } }, s = await opened()
  is(await s.addRides([activity(odd)]))
  assert.deepStrictEqual(is(await s.allRides())[0]!.ride, odd)
})

test('more rides than fit in one part all come back once', async () => {
  const s = await opened(), many = Array.from({ length: 1203 }, (_, i) => ({ ...some[0]!, id: `r${i}` }))
  is(await s.addRides(many.map((r, i) => i % 2 ? activity(r) : fromFile(r, `f${i}`))))
  const got = is(await s.allRides()); assert.equal(got.length, 1203); assert.equal(new Set(got.map(r => r.ride.id)).size, 1203)
  assert.equal(is(await s.savedFrom()).length, 1203); assert.equal(is(await s.usage()).rides, 1203)
})

test('an activity is replaced, and the same file twice changes nothing', async () => {
  const s = await opened(), [a, b] = some as [RideSummary, RideSummary]
  assert.deepEqual(is(await s.addRides([activity(a), fromFile(b, 'x')])), { added: 2, replaced: 0, unchanged: 0 })
  assert.deepEqual(is(await s.addRides([activity({ ...a, name: 'New name' }), fromFile({ ...b, name: 'Other' }, 'x')])), { added: 0, replaced: 1, unchanged: 1 })
  assert.deepEqual(is(await s.allRides()).map(r => r.ride.name).sort(), ['New name', b.name].sort())
  assert.deepEqual(is(await s.addRides([activity(a), activity({ ...a, name: 'Last' })])), { added: 0, replaced: 1, unchanged: 0 }, 'the last one counts')
  assert.equal(is(await s.removeRides([{ kind: 'file', fingerprint: 'x' }, { kind: 'file', fingerprint: 'x' }, { kind: 'intervals', id: 'none' }])), 1)
  assert.deepEqual(is(await s.savedFrom()), [{ kind: 'intervals', id: a.id }])
})

test('a fingerprint depends on the contents only', async () => {
  const bytes = (t: string) => new TextEncoder().encode(t)
  assert.equal(await fingerprintOf(bytes('abc')), 'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad')
  assert.notEqual(await fingerprintOf(bytes('abd')), await fingerprintOf(bytes('abc')))
})

test('rides made with older calculations are named, and can be made again', async () => {
  const s = await opened(), [a, b, c] = some as [RideSummary, RideSummary, RideSummary]
  is(await s.addRides([activity(a), activity(b), fromFile(c, 'x')])); assert.deepEqual(is(await s.outOfDate()), [])
  const db = await raw(), tx = db.transaction('rides', 'readwrite')
  for (const [key, r] of [[`intervals:${a.id}`, activity(a)], ['file:x', fromFile(c, 'x')]] as const) tx.objectStore('rides').put({ ...r, version: CALCULATIONS - 1 } satisfies StoredRide, key)
  await new Promise(done => { tx.oncomplete = done }); db.close()
  assert.deepEqual(is(await s.outOfDate()), [{ kind: 'file', fingerprint: 'x' }, { kind: 'intervals', id: a.id }])
  assert.equal(is(await s.allRides()).length, 3, 'older ones can still be shown')
  assert.deepEqual(is(await s.addRides([activity(a), fromFile(c, 'x')])), { added: 0, replaced: 2, unchanged: 0 }); assert.deepEqual(is(await s.outOfDate()), [])
})

test('progress is saved together with the rides, or not at all', async () => {
  const s = await opened(), [a, b] = some as [RideSummary, RideSummary]
  is(await s.set('sync', { toFetch: [a.id, b.id, 'bad'], newest: '2026-12-01', unreadable: [] }))
  is(await s.addRides([activity(a)], old => ({ ...old!, toFetch: old!.toFetch.filter(id => id !== a.id) })))
  assert.deepEqual(is(await s.get('sync'))!.toFetch, [b.id, 'bad'])
  // Part of the second batch can't be kept, so none of it is, and the list still has both.
  fails(await s.addRides([activity(b), activity({ ...a, name: (() => '') as unknown as string })], () => ({ toFetch: [], newest: null, unreadable: [] })), 'notKept')
  assert.deepEqual(is(await s.get('sync'))!.toFetch, [b.id, 'bad']); assert.equal(is(await s.allRides()).length, 1); assert.equal(is(await s.allRides())[0]!.ride.name, a.name)
})

test('two tabs can change the same record without losing either change', async () => {
  const one = await opened(), two = await opened(), add = (s: Store, date: string) => s.change('rollingFtp', old => [...old ?? [], { date, watts: 250 }])
  await Promise.all(Array.from({ length: 10 }, (_, i) => add(i % 2 ? one : two, `2026-01-${10 + i}`)))
  assert.equal(is(await one.get('rollingFtp'))!.length, 10)
  is(await one.set('account', { ftp: 250, missingDates: ['2026-01-02'] })); assert.deepEqual(is(await two.get('account')), { ftp: 250, missingDates: ['2026-01-02'] })
})

test('disconnecting forgets the token and keeps the rides, and accounts are not mixed', async () => {
  const s = await opened(); assert.equal(is(await s.connection()), null)
  is(await s.connect(ann)); assert.deepEqual(is(await s.connection()), ann)
  is(await s.addRides([activity(some[0]!)], () => ({ toFetch: ['z'], newest: null, unreadable: [] })))
  is(await s.disconnect()); assert.equal(is(await s.connection()), null); assert.equal(is(await s.allRides()).length, 1)
  fails(await s.connect(bob), 'otherAthlete'); assert.equal(is(await s.connection()), null)
  is(await s.connect(ann)); assert.deepEqual(is(await s.get('sync'))!.toFetch, ['z'])
  is(await s.removeRides(is(await s.savedFrom()))); is(await s.addRides([fromFile(some[1]!, 'x')]))
  is(await s.connect(bob)); assert.equal(is(await s.get('sync')), null, 'progress for another account means nothing'); assert.equal(is(await s.allRides()).length, 1)
})

test('other tabs hear about changes', async () => {
  const one = await opened(), two = await opened(), heard: Changed[] = [], own: Changed[] = [], stop = two.onChange(w => heard.push(w)); one.onChange(w => own.push(w))
  is(await one.addRides([activity(some[0]!)], () => ({ toFetch: [], newest: null, unreadable: [] }))); is(await one.connect(ann)); is(await one.addRides([])); await pause()
  assert.deepEqual(heard, ['rides', 'sync', 'connection']); assert.deepEqual(own, [])
  is(await eraseRides()); await pause(); assert.deepEqual(own, ['erased'])
  stop(); is(await (await opened()).connect(ann)); await pause(); assert.equal(heard.length, 4)
})

test('without BroadcastChannel everything else works', async () => {
  swap('BroadcastChannel', { value: undefined }); const s = await opened(); s.onChange(() => {})
  is(await s.addRides([activity(some[0]!)])); is(await eraseRides()); fails(await s.allRides(), 'erased')
})

test('erasing takes everything, and a download still running can not bring rides back', async () => {
  const one = await opened(), two = await opened(); is(await one.connect(ann)); is(await one.addRides(some.map(activity)))
  is(await eraseRides())
  for (const s of [one, two]) { fails(await s.addRides([activity(some[0]!)]), 'erased'); fails(await s.connection(), 'erased'); fails(await s.set('sync', { toFetch: [], newest: null, unreadable: [] }), 'erased') }
  const s = await opened(); assert.equal(is(await s.allRides()).length, 0); assert.equal(is(await s.connection()), null); assert.equal(is(await s.get('account')), null)
  is(await s.connect(bob))
})

test('erasing works while a tab that never lets go is open, and on a newer or damaged database', async () => {
  const s = await opened(); is(await s.connect(ann)); is(await s.addRides(some.map(activity))); s.close(); WAIT.blocked = 50
  const stuck = await raw(); is(await eraseRides())
  const left = await new Promise<number>(done => { const r = stuck.transaction('rides').objectStore('rides').count(); r.onsuccess = () => done(r.result) }); assert.equal(left, 0)
  stuck.close(); await pause()
  ;(await raw(SCHEMA + 5, db => { for (const n of ['rides', 'small', 'later']) if (!db.objectStoreNames.contains(n)) db.createObjectStore(n) })).close()
  fails(await openStore(), 'newer'); is(await eraseRides()); assert.equal(is(await (await opened()).allRides()).length, 0)
  stores.splice(0).forEach(s => s.close()); is(await eraseRides())
  ;(await raw(SCHEMA, () => {})).close()   // no stores in it at all
  fails(await openStore(), 'damaged'); is(await eraseRides()); is(await openStore()).close()
})

test('a newer version of the app can take over, and the older tab says so', async () => {
  const old = await opened(); is(await old.addRides([activity(some[0]!)]))
  const db = await raw(SCHEMA + 1); fails(await old.addRides([activity(some[1]!)]), 'newer')
  assert.equal(await new Promise(done => { const r = db.transaction('rides').objectStore('rides').count(); r.onsuccess = () => done(r.result) }), 1); db.close()
})

test('a newer version waits only so long for an older tab', async () => {
  WAIT.blocked = 40
  const stuck = await raw(SCHEMA, db => db.createObjectStore('rides')), { openDatabase } = await import('../src/store/database.ts')
  await assert.rejects(openDatabase(SCHEMA + 1, () => {}), (e: any) => e.why === 'blocked')
  stuck.close(); await pause(); const db = await raw(); assert.equal(db.version, SCHEMA, 'the late upgrade was undone'); db.close()
})

test('a connection that the browser drops is opened again', async () => {
  let last!: IDBDatabase; const s = await opened(), was = real.open.bind(real)
  swap('indexedDB', { value: { open: (n: string, v?: number) => { const r = was(n, v); r.addEventListener('success', () => { last = r.result }); return r }, deleteDatabase: real.deleteDatabase.bind(real) } })
  s.close(); const t = await opened(); forceCloseDatabase(last as any); is(await t.addRides([activity(some[0]!)]))
  last.close(); is(await t.addRides([activity(some[1]!)])); assert.equal(is(await t.allRides()).length, 2)
})

test('a full disk loses nothing that was saved', async () => {
  const s = await opened(); is(await s.addRides([activity(some[0]!)], () => ({ toFetch: ['b'], newest: null, unreadable: [] })))
  const put = IDBObjectStore.prototype.put; undo.push(() => { IDBObjectStore.prototype.put = put })
  IDBObjectStore.prototype.put = () => { throw new DOMException('no room', 'QuotaExceededError') }
  fails(await s.addRides([activity(some[1]!)], () => ({ toFetch: [], newest: null, unreadable: [] })), 'full'); fails(await s.connect(ann), 'full')
  undo.pop()!(); assert.deepEqual(is(await s.allRides()).map(r => r.ride), [some[0]]); assert.deepEqual(is(await s.get('sync'))!.toFetch, ['b'])
})

test('a full disk is recognized when the browser hardly says so', async () => {
  const s = await opened(); is(await s.addRides([activity(some[0]!)]))
  // Safari stops the transaction with no error, after every request in it has been accepted.
  const put = IDBObjectStore.prototype.put; undo.push(() => { IDBObjectStore.prototype.put = put })
  IDBObjectStore.prototype.put = function (...a) { const r = put.apply(this, a); r.addEventListener('success', () => this.transaction.abort()); return r }
  fails(await s.addRides([activity(some[1]!)]), 'full'); undo.pop()!(); assert.equal(is(await s.allRides()).length, 1)
  assert.equal(failed(new DOMException('Connection is closing because of: IO error: FILE_ERROR_NO_SPACE', 'UnknownError')).why, 'full')
})

test('a browser that keeps nothing is told apart, and nothing hangs', async () => {
  const kinds: PropertyDescriptor[] = [{ value: undefined }, { value: null }, { get() { throw new DOMException('no', 'SecurityError') } }, { value: { open() { throw new DOMException('no', 'SecurityError') }, deleteDatabase() { throw new DOMException('no', 'SecurityError') } } }]
  for (const k of kinds) { swap('indexedDB', k); fails(await openStore(), 'unavailable'); fails(await eraseRides(), 'unavailable'); undo.pop()!() }
  // Firefox gives an event with InvalidStateError in a private window.
  const later = (error: DOMException) => ({ open() { const r: any = { error }; setTimeout(() => r.onerror({ preventDefault() {} })); return r }, deleteDatabase() { return this.open() } })
  swap('indexedDB', { value: later(new DOMException('no', 'InvalidStateError')) }); fails(await openStore(), 'unavailable'); undo.pop()!()
  swap('indexedDB', { value: later(new DOMException('Internal error', 'UnknownError')) }); fails(await openStore(), 'damaged'); fails(await eraseRides(), 'damaged'); undo.pop()!()
  WAIT.open = 40; swap('indexedDB', { value: { open: () => ({}), deleteDatabase: () => ({}) } }); fails(await openStore(), 'slow'); fails(await eraseRides(), 'slow'); undo.pop()!()
})

test('a database that stops answering gives up without saving', async () => {
  const s = await opened(); is(await s.addRides([activity(some[0]!)])); WAIT.quiet = 60
  const db = await raw(), tx = db.transaction('rides', 'readwrite'), store = tx.objectStore('rides'); let on = true
  const spin = () => { if (on) store.count().onsuccess = spin }; spin()   // holds every other change back
  fails(await s.addRides([activity(some[1]!)]), 'slow'); on = false; await pause(); db.close(); WAIT.quiet = usual.quiet
  assert.equal(is(await s.allRides()).length, 1)
})

test('the answer about keeping rides is what the browser said', async () => {
  const say = (storage: unknown) => { undo.splice(0).forEach(f => f()); swap('navigator', { value: { storage } }) }
  say(undefined); assert.equal(await askToKeep(), 'unknown'); say({ persisted: async () => false, persist: async () => false }); assert.equal(await askToKeep(), 'no')
  say({ persisted: async () => false, persist: async () => true }); assert.equal(await askToKeep(), 'yes'); say({ persisted: async () => { throw new Error('x') }, persist: async () => true }); assert.equal(await askToKeep(), 'unknown')
  const s = await opened(); assert.deepEqual(is(await s.usage()), { rides: 0, bytes: null, quota: null })
  say({ estimate: async () => ({ usage: 5, quota: 9 }) }); assert.deepEqual(is(await s.usage()), { rides: 0, bytes: 5, quota: 9 })
})

test('every reason has a sentence', () => { for (const text of Object.values(WHY)) assert.match(text, /^[A-Z].*\.$/) })

test('a ride from intervals.icu and the same ride from a file count once when both starts are local time', () => {
  const r = recorded.get('new')!.find(r => summarize(r).facts)!, cut = (r: Ride, from: number): Ride => ({ ...r, stream: { ...r.stream!, watts: Array.from(r.stream!.watts).slice(from), hr: Array.from(r.stream!.hr).slice(from) } })
  const web = { ...summarize({ ...r, start: `${r.date}T18:00:00` }), intervalTag: 'made-up' }, file = (start: string, from = 0) => summarize({ ...cut(r, from), id: 'file-x', start })
  assert.equal(withoutCopies([web, file(`${r.date}T18:00:02`)]).length, 1)
  assert.equal(withoutCopies([web, file(`${r.date}T18:05:00`, 300)]).length, 1)
})
