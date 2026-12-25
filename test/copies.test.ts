// The same ride from a file and from intervals.icu: it counts once in every time zone, and what the rider said about it stays.
import './fixed-date.ts'
import assert from 'node:assert/strict'
import { beforeEach, test } from 'node:test'
import { sortCopies, withoutCopies } from '../src/calc/clean.ts'
import { summarize, type RideSummary } from '../src/calc/evaluate.ts'
import { summaryOf } from '../src/connect/activity.ts'
import { demoRides, RIDERS } from '../src/demo.ts'
import { readFiles } from '../src/files/read.ts'
import { guessOffset } from '../src/files/track.ts'
import { toKeep } from '../src/ui/file-rides.ts'
import { cleanReplays, REPLAYS } from '../src/ui/replay-settings.ts'
import { forCopies, idsOf, setCopies } from '../src/ui/same-ride.ts'
import { contents, raceMarks, saveRace, shareWithCopies, snapshot } from '../src/ui/settings.ts'
import { choose, loaded, makeSource, markRace, presentTime, setOwn, sources } from '../src/ui/state.ts'

const box = new Map<string, string>()
Object.defineProperty(globalThis, 'localStorage', { configurable: true, value: { getItem: (k: string) => box.get(k) ?? null, setItem: (k: string, v: string) => box.set(k, v), removeItem: (k: string) => box.delete(k), key: (i: number) => [...box.keys()][i], get length() { return box.size } } })
beforeEach(() => { box.clear(); setCopies([]) })

const made = demoRides(RIDERS.find(r => r.id === 'new')!), ride = made.find(r => !r.indoor && r.minutes > 60)!, s = ride.stream!
/** Only UTC is in a GPX file. */
const gpx = (utc: number, lat: number, lng: number) => `<?xml version="1.0"?><gpx creator="Phone" version="1.1"><trk><type>cycling</type><trkseg>${Array.from(s.watts, (w, i) => `<trkpt lat="${lat + i * 7e-5}" lon="${lng}"><time>${new Date((utc + i) * 1000).toISOString()}</time><extensions><power>${w}</power><hr>${s.hr[i]}</hr></extensions></trkpt>`).join('')}</trkseg></trk></gpx>`
async function both(utc: string, hours: number, lat: number, lng: number) {
  const t = Date.parse(utc) / 1000, local = new Date((t + hours * 3600) * 1000).toISOString().slice(0, 19), files: RideSummary[] = []
  for await (const x of readFiles([{ name: 'ride.gpx', bytes: new TextEncoder().encode(gpx(t, lat, lng)) }])) if ('ride' in x) files.push(toKeep(x.ride, 'a'.repeat(64), 250).ride)
  return { file: files[0]!, web: summaryOf({ id: 'i5', type: 'Ride', name: 'Out', start_date: utc, start_date_local: local, moving_time: s.watts.length, icu_ftp: 250 }, s, { before: 250, after: 250 }) }
}
const inZone = async (zone: string, f: () => Promise<void> | void) => { const was = process.env.TZ; process.env.TZ = zone; try { await f() } finally { if (was === undefined) delete process.env.TZ; else process.env.TZ = was } }

/** A device zone, and a place at home in it that is as far from the middle of the zone as people ride. */
const HOMES: [string, number][] = [['America/New_York', -85], ['Europe/Madrid', -9.2], ['Asia/Shanghai', 75.9], ['Europe/London', -5], ['Asia/Kolkata', 72.8], ['America/Anchorage', -165], ['Pacific/Auckland', 178], ['Pacific/Kiritimati', -157.4], ['Pacific/Apia', -171.8], ['America/Argentina/Buenos_Aires', -71.3], ['Australia/Perth', 115]]
test('a ride at home keeps the time of the device, in every zone and season', async () => {
  for (const [zone, lng] of HOMES) await inZone(zone, () => { for (const utc of ['2026-01-10T12:00:00Z', '2026-07-10T12:00:00Z']) { const t = Date.parse(utc) / 1000; assert.equal(guessOffset(t, lng), -new Date(utc).getTimezoneOffset() * 60, `${zone} ${utc}`) } })
  await inZone('America/New_York', () => { const t = Date.parse('2026-07-10T08:00:00Z') / 1000; assert.equal(guessOffset(t, 2.9), 0, 'Mallorca, by the sun'); assert.equal(guessOffset(t, 174.8), 12 * 3600, 'New Zealand') })
})

test('a ride from a trip counts once, whatever the zone of the device', async () => {
  const trips: [string, number, number, number][] = [['2026-07-10T13:00:00Z', -4, 40.7, -74], ['2026-07-10T13:00:00Z', -6, 39.7, -105], ['2026-07-10T15:00:00Z', -7, 34, -118], ['2026-07-10T13:00:00Z', 1, 38.7, -9], ['2026-07-10T08:00:00Z', 2, 39.6, 2.9], ['2026-07-10T01:00:00Z', 8, 31, 104], ['2026-01-10T01:00:00Z', 13, -41, 174.8]]
  for (const zone of ['America/New_York', 'America/Los_Angeles', 'Europe/Madrid', 'Asia/Shanghai', 'Asia/Kolkata', 'Pacific/Auckland']) await inZone(zone, async () => {
    for (const [utc, hours, lat, lng] of trips) { const { file, web } = await both(utc, hours, lat, lng); assert.equal(file.startUtc, utc); assert.deepEqual(withoutCopies([file, web]).map(r => r.id), ['i5'], `${zone} ${utc} ${lng}`) }
  })
})

test('rides kept without a UTC start are compared by their local time, and two rides on one day stay two', () => {
  const at = (id: string, start: string, startUtc?: string): RideSummary => ({ ...summarize({ ...ride, id, start }), ...(startUtc ? { startUtc } : {}) }), day = ride.date
  const old = at('file-old', `${day}T10:00:00`), web = at('i1', `${day}T10:00:05`, `${day}T14:00:05Z`), far = at('i2', `${day}T10:00:00`, `${day}T22:00:00Z`)
  assert.deepEqual(withoutCopies([old, web]).map(r => r.id), ['i1']); assert.deepEqual(withoutCopies([web, far]).map(r => r.id), ['i1', 'i2'], 'the same clock time in two zones')
  const third = at('file-new', `${day}T04:00:05`, `${day}T14:00:05Z`), x = sortCopies([third, old, web]); assert.deepEqual(x.kept.map(r => r.id), ['i1']); assert.deepEqual(x.same.map(g => g.map(r => r.id).sort()), [['file-new', 'file-old', 'i1']]); assert.equal(x.same[0]![0], web)
})

const web = { id: 'i5', date: '2026-12-10' }, file = { id: 'file-a', date: '2026-12-09' }
test('a race mark stays with the ride when its copies swap places, in both directions', () => {
  assert.ok(saveRace('own', 'file-a', true)); setCopies([[web, file]]); assert.deepEqual(raceMarks('own'), { 'file-a': true, i5: true }); shareWithCopies()
  // Both directions, with and without the other copy.
  setCopies([[file, web]]); assert.equal(raceMarks('own')['file-a'], true); setCopies([]); assert.deepEqual(raceMarks('own'), { 'file-a': true, i5: true })
  setCopies([[web, file]]); assert.ok(saveRace('own', 'i5', false)); setCopies([]); assert.deepEqual(raceMarks('own'), { 'file-a': false, i5: false })
  setCopies([[web, file]]); assert.deepEqual(contents(snapshot(), () => 'You'), ['Your race marks on 1 ride']); assert.ok(saveRace('own', 'i5', null)); assert.deepEqual(raceMarks('own'), {})
  assert.deepEqual(idsOf('file-a'), ['i5', 'file-a']); assert.deepEqual(idsOf('other'), ['other'])
})

test('a mark that agrees with one copy is kept, because the other copy can say something else', () => {
  const a = { ...summarize({ ...ride, id: 'i5' }), race: true }, source = makeSource({ id: 'own', label: '', about: '', estimate: 200, today: ride.date, own: true }, () => [a]); setOwn(source, true)
  try {
    assert.ok(markRace('i5', true)); assert.deepEqual(raceMarks('own'), {}); setCopies([[web, file]]); assert.ok(markRace('i5', true)); setCopies([]); assert.equal(raceMarks('own')['file-a'], true)
  } finally { setOwn(null); choose(sources[0]!) }
})

test('ratings and climb comparisons move to the other copy, and the newer answer counts', () => {
  box.set('develo.plan.own', JSON.stringify({ zwift: 250, said: { 'file-a': { date: file.date, effort: 7 }, x: { date: '2026-12-01', effort: 3 } } }))
  box.set(`${REPLAYS}own`, JSON.stringify(cleanReplays([{ road: 'file-a-900', a: 'file-a-900', b: 'i7-40', at: 0.4 }, { road: 'i7-9' }])))
  setCopies([[web, file]]); shareWithCopies()
  assert.deepEqual(JSON.parse(box.get('develo.plan.own')!), { zwift: 250, said: { 'file-a': { date: file.date, effort: 7 }, x: { date: '2026-12-01', effort: 3 }, i5: { date: web.date, effort: 7 } } })
  assert.deepEqual(cleanReplays(JSON.parse(box.get(`${REPLAYS}own`)!)).map(r => [r.road, r.a, r.b]), [['i5-900', 'i5-900', 'i7-40'], ['i7-9', '', '']])
  assert.deepEqual(forCopies({ 'file-a': 1, i5: 2 }), { 'file-a': 2, i5: 2 }, 'the copy on the pages counts more')
})

test('a climb link to the other copy opens the climb of the one on the pages', () => {
  const all = made.map(summarize), r = all.find(r => r.climbs.some(c => c.detail))!, start = r.climbs.find(c => c.detail)!.start
  setOwn(makeSource({ id: 'own', label: '', about: '', estimate: 200, today: made.at(-1)!.date, own: true }, () => all), true)
  try {
    setCopies([[r, { id: 'file-b', date: r.date }]]); const id = loaded().roads.flatMap(v => v.times).find(t => t.ride.id === r.id && t.id.endsWith(`-${start}`))!.id
    assert.equal(presentTime(`file-b-${start + 3}`), id); assert.equal(presentTime(id), id); assert.equal(presentTime('file-c-10'), 'file-c-10')
  } finally { setOwn(null); choose(sources[0]!) }
})
