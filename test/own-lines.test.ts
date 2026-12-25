// What the pages say about the connection, the files and the made-up rider. Everything here is made up.
import './fixed-date.ts'
import assert from 'node:assert/strict'
import { afterEach, test } from 'node:test'
import type { Status } from '../src/connect/connect.ts'
import { summarize } from '../src/calc/evaluate.ts'
import { demoRides, RIDERS } from '../src/demo.ts'
import { CALCULATIONS, type StoredRide } from '../src/store/rides.ts'
import { arriving, connectionLine, demoLine, filesLine, outdatedFiles, own } from '../src/ui/own.ts'
import { START } from '../src/ui/read-rides.ts'

const none = { here: 0, toFetch: 0, again: 0, old: 0, older: false, strava: 0, heldBack: 0, unreadable: 0, completeAfter: null as string | null }
const status = (at: string, o: { why?: string; checked?: string | null; failing?: Status['failing'] } = {}, counts = {}) => ({ at, checked: null, until: '', ...o, counts: { ...none, ...counts } }) as unknown as Status
afterEach(() => { Object.assign(own, { status: null, reading: null, signingIn: false, kept: [], shown: [] }) })

test('an ended connection is named until it is made again, and other failures after three days', () => {
  assert.equal(connectionLine(null), null); assert.equal(connectionLine(status('done')), null); assert.equal(connectionLine(status('off')), null)
  assert.deepEqual(connectionLine(status('failed', { why: 'withdrawn' })), { text: 'Intervals.icu no longer accepts the connection, so new rides are not coming in.', link: 'Connect again', to: 'your-rides' })
  const since = (last: string, at = 'failed') => connectionLine(status(at, { why: 'server', failing: { since: '2026-12-01', last } }))
  assert.equal(since('2026-12-01'), null); assert.equal(since('2026-12-02'), null); assert.match(since('2026-12-03')!.text, /failed since Dec 1, so your newest rides may be missing/); assert.ok(since('2026-12-09', 'listing')); assert.equal(since('2026-12-09', 'stopped'), null)
})

test('older rides are only said to be on their way when they are', () => {
  own.status = status('downloading', {}, { here: 40, toFetch: 2, completeAfter: '2026-12-14' }); assert.equal(arriving(), '')
  own.status = status('downloading', {}, { here: 40, toFetch: 60, older: true, completeAfter: '2026-05-01' }); assert.match(arriving(), /^Older rides are still arriving.*All rides after May 1, 2026 are here\.$/)
  own.status = status('stopped', {}, { here: 40, toFetch: 60, older: true }); assert.match(arriving(), /^Some older rides are not here yet/)
  own.status = status('downloading', {}, { toFetch: 60, again: 60, old: 60 }); assert.equal(arriving(), 'Your rides are being updated for a new version of Develo. They stay usable in the meantime.')
  own.status = status('downloading', {}, { here: 40, toFetch: 9, again: 9 }); assert.equal(arriving(), '')
})

test('riders with files are asked to open them again after a new version, for the rides on the pages only', () => {
  const [a, b, c] = demoRides(RIDERS.find(r => r.id === 'new')!).slice(0, 3).map(summarize), file = (ride: typeof a, version: number): StoredRide => ({ from: { kind: 'file', fingerprint: ride!.id }, version, ride: ride! })
  own.kept = [file(a, CALCULATIONS - 1), file(b, CALCULATIONS), file(c, CALCULATIONS - 1)]; own.shown = [a!, b!]; assert.equal(outdatedFiles(), 1); assert.match(filesLine()!.text, /^1 ride from files was worked out by an older version of Develo\. The files are not kept here, so open them again to bring this ride up to date\.$/)
  own.shown = [a!, b!, c!]; assert.match(filesLine()!.text, /^2 rides from files were/); own.reading = START; assert.equal(filesLine(), null)
  own.reading = null; own.kept = [file(b, CALCULATIONS)]; assert.equal(filesLine(), null)
})

test('a made-up rider is called that, with the way to the own rides and how far they are', () => {
  const say = (s: Status | null, has = false, first = false) => { const l = demoLine(first, has, s); return `${l.text} [${l.link}]` }, MADE_UP = 'This is a made-up rider. [Use your own rides]'
  assert.equal(say(null), MADE_UP); assert.equal(say(status('off')), MADE_UP); assert.equal(say(status('done')), MADE_UP, 'an account without a usable ride'); assert.equal(say(status('listing', { checked: '2026-12-01T00:00:00Z' })), MADE_UP)
  for (const at of ['ready', 'starting', 'listing', 'downloading', 'elsewhere']) assert.equal(say(status(at)), 'Your rides are on their way. Until they are here, you see a made-up rider. [See the progress]')
  assert.equal(say(status('failed', { why: 'server' })), 'Your rides could not be downloaded yet. This is a made-up rider. [See why]'); assert.match(say(status('failed', { why: 'withdrawn' })), /\[Connect again\]$/)
  assert.equal(say(status('done'), true), 'This is a made-up rider. [Show your rides]'); assert.equal(say(status('downloading'), true, true), 'Your first rides are here. [Show your rides]')
  own.reading = START; assert.match(say(null), /^Your rides are being read\./)
})

test('the lines are plain sentences', () => {
  for (const l of [connectionLine(status('failed', { why: 'withdrawn' })), connectionLine(status('failed', { why: 'busy', failing: { since: '2026-12-01', last: '2026-12-08' } })), filesLine(3), demoLine(false, false, null), demoLine(true, true, null)]) { assert.match(l!.text, /^[A-Z0-9].*\.$/); assert.doesNotMatch(l!.text, /[–—]|undefined|\b(we|our|I)\b/) }
})
