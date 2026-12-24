// The mapping from an intervals.icu activity to a kept ride, against the import script for files saved on a computer. All made up.
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { test } from 'node:test'
import { accountOf, edited, fromGarmin, inOrder, isCycling, outdated, readList, streamOf, summaryOf, thresholds, type SavedStream } from '../src/connect/activity.ts'

const wave = (n: number, f: (i: number) => number | null) => Array.from({ length: n }, (_, i) => f(i))
const ride = (n: number, watts = 180): SavedStream[] => [
  { type: 'time', data: wave(n, i => i) }, { type: 'watts', data: wave(n, i => i % 97 === 5 ? null : watts + i % 7) }, { type: 'heartrate', data: wave(n, i => 128 + i % 4) },
  { type: 'cadence', data: wave(n, () => 88) }, { type: 'distance', data: wave(n, i => i * 8.3) }, { type: 'altitude', data: wave(n, i => 200 + Math.max(0, i - 900) * 0.4) }, { type: 'velocity_smooth', data: wave(n, () => 8.3) }, { type: 'temp', data: wave(n, () => 18) },
]
const activities: Record<string, unknown>[] = [
  { id: 'i9009', start_date_local: '2024-03-12T07:00:00', type: 'VirtualRide', name: 'Repeats', moving_time: 1500, icu_ftp: 240, icu_rolling_ftp: 262, icu_weight: 71.5, tags: ['intervals', '30-15s', 'private note'], source: 'UPLOAD' },
  { id: 'i9008', start_date_local: '2024-03-11T07:00:00', type: 'Ride', name: 'No file', moving_time: 1500, icu_ftp: 240, icu_rolling_ftp: 300 },
  { id: 'i9007', start_date_local: '2024-03-10T07:00:00', type: 'GravelRide', name: 'Race day', moving_time: 1790, race: true, icu_ftp: 240, icu_rolling_ftp: 255, icu_weight: 72 },
  { id: 'i9006', start_date_local: '2024-03-09T07:00:00', type: 'Ride', moving_time: 1500, sub_type: 'COMMUTE', icu_ftp: 240, icu_weight: 0 },
  { id: 'i9005', start_date_local: '2024-03-08T17:00:00', type: 'Run', name: 'Not a ride', moving_time: 1500, icu_ftp: 240, icu_rolling_ftp: 111 },
  { id: 'i9004', start_date_local: '2024-03-08T07:00:00', type: 'Ride', name: 'No heart rate', trainer: true, moving_time: 1500, icu_ftp: 240, icu_rolling_ftp: 251 },
  { id: '77001', start_date_local: '2024-03-07T07:00:00', source: 'STRAVA' },
  { id: 'i9003', start_date_local: '2024-03-06T07:00:00', type: 'Ride', name: 'No power', commute: true, moving_time: 1500, icu_ftp: 238 },
]
const streams: Record<string, SavedStream[]> = { i9009: ride(1500, 230), i9007: ride(1800), i9006: ride(1500, 90), i9004: ride(1500).filter(s => s.type !== 'heartrate'), i9003: ride(1500).filter(s => s.type !== 'watts') }

test('the same activities give the same rides, thresholds and account as the import script', () => {
  const folder = mkdtempSync(join(tmpdir(), 'develo-connect-'))
  try {
    mkdirSync(join(folder, 'streams')); writeFileSync(join(folder, 'activities.json'), JSON.stringify(activities))
    for (const [id, s] of Object.entries(streams)) writeFileSync(join(folder, 'streams', `${id}.json`), JSON.stringify(s))
    execFileSync(process.execPath, [resolve('check/import_local.ts'), 'activities.json', 'streams'], { cwd: folder, stdio: 'pipe' })
    const file = JSON.parse(readFileSync(join(folder, 'local', 'rides.json'), 'utf8'))

    const list = inOrder(readList(activities)!.filter(isCycling)), has = (a: { id: string }) => a.id in streams, limits = thresholds(list, has)
    const rides = list.filter(has).map(a => summaryOf(a, streamOf(streams[a.id]!), limits.get(a.id)!))
    assert.equal(rides.length, 5); assert.deepEqual(JSON.parse(JSON.stringify(rides)), file.rides)
    assert.deepEqual(rides.map(r => r.ftp), [238, 240, 251, 251, 255], 'each ride starts from the estimate of the ride before it')
    const { rollingFtp, ftp, missingDates } = accountOf(list, has, file.today)
    assert.deepEqual({ rollingFtp, ftp, missingDates }, { rollingFtp: file.rollingFtp, ftp: file.ftp, missingDates: file.missingDates })
    // Only the workout label is kept from the tags.
    assert.equal(rides.at(-1)!.intervalTag, '30/15'); assert.ok(!JSON.stringify(rides).includes('private note'))
  } finally { rmSync(folder, { recursive: true }) }
})

test('an edit changes the summary, and only a change to the calculations asks for the recording again', () => {
  const [a] = readList([activities[2]])!, t = { before: 251, after: 255 }, r = summaryOf(a!, streamOf(streams.i9007!), t)
  assert.equal(edited(r, a!, t), null); assert.equal(outdated(r, a!, t), false)
  const now = { ...a!, name: 'Renamed', race: false, tags: ['intervals'] }, e = edited(r, now, t)!
  assert.equal(outdated(r, now, t), false); assert.deepEqual([e.name, e.race, e.intervalTag, e.facts], ['Renamed', false, 'Intervals', r.facts])
  assert.ok(outdated(r, { ...a!, type: 'VirtualRide' }, t)); assert.ok(outdated(r, a!, { ...t, before: 260 })); assert.ok(outdated(r, { ...a!, start_date_local: '2024-03-10T08:00:00' }, t))
})

test('positions come from the stream with two columns, and gaps in time are kept', () => {
  const s = streamOf([...ride(4), { type: 'latlng', data: [1, 2, null, 4], data2: [5, 6, null, 8] }])
  assert.deepEqual(s.lat, [1, 2, NaN, 4]); assert.deepEqual(s.lng, [5, 6, NaN, 8]); assert.deepEqual(s.clock, [0, 1, 2, 3])
  assert.equal(streamOf([{ type: 'latlng', data: [1, 2] }]).lat, undefined)
})

test('a list with things of the wrong kind in it is read as far as it goes', () => {
  assert.equal(readList({ error: 'x' }), null)
  assert.deepEqual(readList([null, 5, {}, { id: 'i1' }, { id: 'i2', start_date_local: 'yesterday' }, { id: 3, start_date_local: '2024-01-01T00:00:00', name: 7, race: 'yes', icu_ftp: '250', tags: 'x' }]), [{ id: '3', start_date_local: '2024-01-01T00:00:00' }])
  assert.ok(fromGarmin({ source: 'GARMIN_CONNECT' })); assert.ok(fromGarmin({ source: 'UPLOAD', device: 'GARMIN Edge' })); assert.ok(!fromGarmin({ device: 'ZWIFT' })); assert.ok(!fromGarmin(undefined))
})
