// From ride files to the rides on the pages. Every file is made up by made-files.ts.
import './fixed-date.ts'
import 'fake-indexeddb/auto'
import assert from 'node:assert/strict'
import { beforeEach, test } from 'node:test'
import { summarize, type Ride } from '../src/calc/evaluate.ts'
import { demoRides, RIDERS, TODAY } from '../src/demo.ts'
import { readFiles, type FileRide } from '../src/files/read.ts'
import { CALCULATIONS, eraseRides, openStore, type NewRide, type Result, type StoredRide } from '../src/store/rides.ts'
import { hashIn, identity, suggestionFrom, toKeep, toWorkOutAgain, withThreshold, type FromFile } from '../src/ui/file-rides.ts'
import { garminLine, missing, own, ownSource, sourceLine } from '../src/ui/own.ts'
import { runJob, type Job, type Reading } from '../src/ui/read-rides.ts'
import { choose, loaded, makeSource, setOwn, sources, state } from '../src/ui/state.ts'
import { fitOf, packed, zipOf } from './made-files.ts'

const rides = demoRides(RIDERS.find(r => r.id === 'new')!), is = <T>(r: Result<T>): T => { assert.ok(r.ok, r.ok ? '' : r.detail); return r.value }
const fileOf = (r: Ride, name = `${r.id}.fit`, o = {}) => new File([fitOf(r, o) as Uint8Array<ArrayBuffer>], name)
const run = async (job: Job, control = new AbortController()) => { let last: Reading | null = null; await runJob(job, control.signal, r => { last = r }); return last! as Reading }
const kept = async () => { const s = is(await openStore()), all = is(await s.allRides()); s.close(); return all.sort((a, b) => a.ride.start!.localeCompare(b.ride.start!)) }
const read = async (r: Ride, o = {}) => { for await (const x of readFiles([{ name: 'a.fit', bytes: fitOf(r, o) }])) if ('ride' in x) return x.ride; throw new Error('no ride') }
beforeEach(async () => { is(await eraseRides()) })

test('files are kept once, whatever their name and packing, and everything else is counted', async () => {
  const some = rides.slice(0, 5), first = await run({ files: some.map(r => fileOf(r)), ftp: 200 })
  assert.deepEqual([first.running, first.files, first.of, first.added, first.here], [false, 5, 5, 5, 0])
  assert.deepEqual((await kept()).map(r => r.ride.start), some.map(r => r.start))
  const zip = new File([zipOf([{ name: 'activities/a.fit.gz', bytes: packed(fitOf(some[0]!)) }, { name: 'activities/b.fit', bytes: fitOf(rides[6]!) }, { name: 'activities.csv', bytes: new TextEncoder().encode('id') }]) as Uint8Array<ArrayBuffer>], 'export.zip')
  const short: Ride = { ...rides[7]!, stream: { ...rides[7]!.stream!, watts: Array.from(rides[7]!.stream!.watts).slice(0, 60) } }
  const again = await run({ files: [fileOf(some[1]!, 'other name.fit'), zip, fileOf(rides[8]!, 'run.fit', { sport: 1, sub: 0 }), fileOf(short, 'short.fit'), new File(['x'], 'photo.jpg'), new File([fitOf(rides[9]!).slice(0, 90) as Uint8Array<ArrayBuffer>], 'broken.fit')], ftp: 200 })
  assert.deepEqual([again.of, again.added, again.here, again.other, again.short, again.notRides], [null, 1, 2, 1, 1, 2]); assert.deepEqual(again.problems.map(p => p.file), ['broken.fit'])
  assert.equal((await kept()).length, 6)
})

test('a ride from a file has a name, a setting, its device and no trace of another threshold', async () => {
  const made = async (r: Ride, o = {}) => toKeep(await read(r, o), 'ab'.repeat(32), 200), out = rides.find(r => !r.indoor && r.minutes > 60)!, inside = rides.find(r => r.indoor)!
  const road = await made(out, { product: 'Edge 840' }); assert.equal(road.ride.name, 'Evening ride'); assert.equal(road.ride.indoor, false); assert.equal((road.from as FromFile).device, 'Garmin Edge 840'); assert.equal(road.ride.id, 'file-abababababababab')
  assert.equal((await made(inside)).ride.name, 'Evening indoor ride'); assert.equal((await made(inside, { maker: 260 })).ride.name, 'Evening Zwift ride')
  // Without a word about the setting, a road that goes up and down is outdoors.
  assert.equal((await made(out, { without: ['gps'], sub: 0 })).ride.indoor, false); assert.equal((await made(inside, { sub: 0 })).ride.indoor, true)
  const none = await made(out, { without: ['power'] }); assert.equal(none.ride.reason, 'noPower'); assert.equal((none.from as FromFile).power, undefined); assert.equal((await made(out, { without: ['hr'] })).ride.reason, 'noHr')
})

test('a ride worked out again is the same as one read with that threshold', async () => {
  let workouts = 0
  for (const r of rides) {
    const file = await read(r), a = toKeep(file, 'h', NaN), b = toKeep(file, 'h', 192), again = withThreshold(a, 192); assert.equal((again.from as FromFile).fingerprint, (b.from as FromFile).fingerprint)
    const hr = (x: NewRide) => x.ride.facts?.workout?.blocks.map(v => v.hr) ?? [], bare = (x: NewRide) => { const c = structuredClone(x); c.ride.facts?.workout?.blocks.forEach(v => { v.hr = 0 }); if (c.ride.facts) delete c.ride.facts.trace.endurance; return c }
    assert.deepStrictEqual(bare(again), bare(b), r.id)
    // Heart rate is kept every five seconds, so a peak can be a beat or two lower, and an average may round the other way.
    hr(again).forEach((v, i) => assert.ok(Math.abs(v - hr(b)[i]!) <= 3)); assert.equal(again.ride.facts?.trace.endurance?.length, b.ride.facts?.trace.endurance?.length)
    // Back to the first number, and there and back once more, changes nothing.
    assert.deepStrictEqual(withThreshold(withThreshold(again, 300), 192), again); if (b.ride.facts?.workout) workouts++
  }
  assert.ok(workouts >= 5)
})

const stored = (r: NewRide): StoredRide => ({ ...r, version: CALCULATIONS }), online = (date: string, ftp: number, ftpAfter?: number): StoredRide => stored({ from: { kind: 'intervals', id: date }, ride: { ...summarize({ ...rides[0]!, id: date, date, ftp }), ftpAfter } })
test('every file ride gets the threshold of its time', async () => {
  const [a, b, c] = await Promise.all([rides[0]!, rides[9]!, rides[15]!].map(async (r, i) => stored(toKeep(await read(r), String(i), 200)))) as [StoredRide, StoredRide, StoredRide], all = [a, b, c], want = (m: Map<string, number>) => all.map(r => m.get((r.from as FromFile).fingerprint))
  assert.deepEqual(want(toWorkOutAgain(all, null, 200)), [undefined, undefined, undefined]); assert.deepEqual(want(toWorkOutAgain(all, null, 210)), [210, 210, 210]); assert.equal(toWorkOutAgain(all, null, NaN).size, 0)
  assert.deepEqual(want(toWorkOutAgain(all, { watts: 230, from: b.ride.date }, 200)), [undefined, 230, 230])
  const with_ = [...all, online('2026-01-05', 180, 185), online(b.ride.date, 190), online('2026-12-10', 199)]
  assert.deepEqual(want(toWorkOutAgain(with_, null, 250)), [185, 190, 190], 'the estimate of the ride before it'); assert.deepEqual(want(toWorkOutAgain(with_.slice(0, 3).concat(with_.slice(5)), null, 250)), [199, 199, 199], 'or of the first one after it')
  assert.equal(toWorkOutAgain([{ ...a, version: 0 }], null, 210).size, 0, 'old calculations need the file')
})

test('changed thresholds are saved in place of the old ones, and the same files are still known', async () => {
  const files = rides.slice(0, 6).map(r => fileOf(r)); await run({ files, ftp: NaN }); const before = await kept(); assert.ok(before.every(r => Number.isNaN(r.ride.ftp)))
  await runJob({ again: [...toWorkOutAgain(before, null, 201)] }, new AbortController().signal, () => {})
  const after = await kept(); assert.deepEqual(after.map(r => r.ride.id), before.map(r => r.ride.id)); assert.ok(after.every(r => r.ride.ftp === 201 && /@201$/.test((r.from as FromFile).fingerprint)))
  const again = await run({ files, ftp: 260 }); assert.deepEqual([again.added, again.here], [0, 6]); assert.equal((await kept()).length, 6)
})

test('reading can be stopped, and goes on with the same files', async () => {
  const files = rides.slice(0, 12).map(r => fileOf(r)), control = new AbortController(); let looks = 0
  Object.defineProperty(control, 'signal', { value: { get aborted() { return ++looks > 5 } } }); const first = await run({ files, ftp: 200 }, control)
  assert.equal(first.stopped, true); assert.equal(first.added, 5); assert.equal((await kept()).length, first.added)
  const next = await run({ files, ftp: 200 }); assert.equal(next.added + next.here, 12); assert.equal(next.here, first.added)
})

test('without a store, the reason is given', async () => {
  const real = globalThis.indexedDB; Object.defineProperty(globalThis, 'indexedDB', { configurable: true, value: undefined })
  try { assert.equal((await run({ files: [fileOf(rides[0]!)], ftp: 200 })).failed, 'unavailable') } finally { Object.defineProperty(globalThis, 'indexedDB', { configurable: true, value: real }) }
})

test('the suggestion is 95% of the best 20 minutes of the last year, or nothing', async () => {
  const all = rides.map(r => summarize(r)), top = Math.max(...all.map(r => r.facts?.efforts.find(e => e.secs === 1200)?.watts ?? 0)), s = suggestionFrom(all)!
  assert.equal(s.best, top); assert.equal(s.watts, Math.round(top * 0.95)); assert.equal(suggestionFrom([]), null); assert.equal(suggestionFrom(all.map(r => ({ ...r, facts: null }))), null)
})

test('the same recording is known by its contents', async () => {
  const same = async (r: Ride): Promise<FileRide> => read(r); assert.equal(identity(await same(rides[0]!)), identity(await same(rides[0]!))); assert.notEqual(identity(await same(rides[0]!)), identity(await same(rides[1]!))); assert.equal(hashIn('abc@250'), 'abc')
})

test('own rides come first, new ones keep the choices, and taking them out goes back to a made-up rider', () => {
  const all = rides.map(r => summarize(r)), make = (n: number) => makeSource({ id: 'own', label: 'Your rides', about: '', estimate: 200 + n, today: TODAY, own: true }, () => all.slice(0, n)), before = sources.length
  choose(sources[0]!); setOwn(make(3)); assert.equal(state.source.own, false); assert.equal(sources.length, before + 1); setOwn(make(3), true); const mine = state.source; assert.ok(mine.own); assert.equal(loaded().rides.length, 3)
  state.limit = 50; setOwn(make(5)); assert.equal(state.source, mine); assert.equal(state.limit, 50); assert.equal(loaded().rides.length, 5); assert.equal(state.source.ftp, 205)
  setOwn(null); assert.equal(state.source.own, false); assert.equal(sources.length, before)
})

test('one sentence says what the rides lack and what helps', () => {
  const all = rides.map(r => summarize(r)), today = '2026-12-16', of = (r: Partial<Ride>, x: { ftp: number } = { ftp: NaN }) => summarize({ ...rides[0]!, ...x, ...r })
  assert.equal(missing([], today, false), ''); assert.equal(missing(all, today, false), '')
  const bare = rides.map(r => summarize({ ...r, stream: { ...r.stream!, watts: new Float64Array(0) } })), noHr = rides.map(r => summarize({ ...r, stream: { ...r.stream!, hr: new Float64Array(r.stream!.watts.length).fill(NaN) } }))
  assert.match(missing(bare, today, false), /has power.*is based on effort/); assert.doesNotMatch(missing(bare, today, true), /200 W/); assert.match(missing(noHr, today, false), /heart rate strap/); assert.match(missing(all, '2027-03-01', false), /newest ride here is from Dec/)
  const s = rides[0]!.stream!, short = of({ stream: { ...s, watts: Array.from(s.watts).slice(0, 900), hr: Array.from(s.hr).slice(0, 900), meters: undefined, altitude: undefined, lat: undefined, lng: undefined } as Ride['stream'] })
  assert.match(missing([short], short.date, false), /20 minutes of power.*200 W/)
})

test('a ride names its device and where it came from, and Garmin is credited on the other pages', async () => {
  const garmin = stored(toKeep(await read(rides[0]!, { product: 'Edge 840' }), 'aa'.repeat(32), 200)), zwift = stored(toKeep(await read(rides[1]!, { maker: 260 }), 'bb'.repeat(32), 200))
  own.kept = [garmin, zwift]; own.shown = own.kept.map(r => r.ride)
  try {
    assert.equal(sourceLine(garmin.ride.id), 'Recorded with Garmin Edge 840, from a file'); assert.equal(sourceLine(zwift.ride.id), 'Recorded with Zwift, from a file'); assert.equal(sourceLine('no such ride'), '')
    assert.equal(garminLine(), 'Includes data from Garmin Edge 840'); own.kept = [zwift]; own.shown = [zwift.ride]; assert.equal(garminLine(), ''); assert.match(ownSource()!.about, /^There is 1 ride, on /)
  } finally { own.kept = []; own.shown = [] }
  assert.equal(ownSource(), null)
})
