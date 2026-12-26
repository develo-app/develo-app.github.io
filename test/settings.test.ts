// Settings: keeping, checking, and using them. Everything here is made up.
import './fixed-date.ts'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { beforeEach, test } from 'node:test'
import { daysRidden, START } from '../src/calc/plan.ts'
import { roundEven } from '../src/calc/stats.ts'
import { zoneShares } from '../src/ui/draw-ride.ts'
import { shareOf } from '../src/ui/page-rides.ts'
import { cleanPlan, comingWeek, readKept, saveKept, targetOf, workoutOn } from '../src/ui/plan-choices.ts'
import { checkFile, cleanLines, climbNames, contents, eraseAll, isDate, meterOf, meterScopeOf, restore, rideLines, riderSettings, mapLook, saveRideLines, setLook, setRider, settings, settingsFile, setTheme, setWide, snapshot } from '../src/ui/settings.ts'
import { choose, givenNames, loaded, makeSource, markRace, nameClimb, refresh, sources, state } from '../src/ui/state.ts'

const box = new Map<string, string>(); let full = false
Object.defineProperty(globalThis, 'localStorage', { configurable: true, value: {
  getItem: (k: string) => box.get(k) ?? null, setItem: (k: string, v: string) => { if (full) throw new Error('full'); box.set(k, v) }, removeItem: (k: string) => { box.delete(k) }, key: (i: number) => [...box.keys()][i] ?? null, get length() { return box.size } } })
beforeEach(() => { full = false; box.clear(); refresh(); choose(sources[0]!) })
const file = (kept: unknown, more = {}) => JSON.stringify({ app: 'develo', kind: 'settings', version: 1, saved: '2026-12-01', kept, ...more })
const label = (id: string) => sources.find(s => s.id === id)?.label

test('settings are kept for one rider and do not touch another', () => {
  assert.ok(setRider('new', { threshold: { watts: 205, from: '2026-11-01' } })); assert.ok(setRider('new', { meter: '2026-10-20' }))
  assert.deepEqual(riderSettings('new'), { threshold: { watts: 205, from: '2026-11-01' }, meter: '2026-10-20' })
  assert.deepEqual(riderSettings('steady'), { threshold: null, meter: null }); assert.equal(sources.find(s => s.id === 'steady')!.ftp, 255)
  assert.ok(setRider('new', { threshold: null, meter: null })); assert.deepEqual(settings().riders, {})
})

test('damaged or old stored data counts as none', () => {
  for (const bad of ['', '{', 'null', '7', '[]', '"x"', '{"riders":5}', '{"theme":"pink","riders":{"new":null,"steady":[],"improving":{"threshold":{"watts":"900","from":"x"},"meter":12}}}', '{"riders":{"__proto__":{"meter":"none"},"constructor":{"meter":"none"}}}']) {
    box.set('develo.settings', bad); box.set('develo.climbNames', bad); box.set(`develo.plan.${state.source.id}`, bad); refresh()
    assert.deepEqual(settings(), { theme: 'system', riders: {} }, bad); assert.deepEqual(climbNames(), [], bad); assert.equal(state.source.ftp, 252); assert.equal(riderSettings('toString').meter, null)
    assert.ok(loaded().rides.length && comingWeek(readKept()).plan.length === 7)
  }
  box.set('develo.climbNames', '[null,{"name":"A"},{"name":"B","climb":null},{"name":"C","climb":{"meters":1,"gain":"x","shape":[0,0,0]}}]'); refresh(); assert.equal(givenNames().mine.length, 0)
})

test('a threshold is used from its date on, for intensity and zones, and can be set back', () => {
  const before = loaded().rides.filter(r => r.facts), from = before[5]!.date, share = shareOf(before[0]!), old = before.at(-1)!
  setRider(state.source.id, { threshold: { watts: 300, from } }); refresh()
  const after = loaded().rides.filter(r => r.facts), now = after[0]!
  assert.equal(now.ftp, 300); assert.ok(Math.abs(shareOf(now) / share - before[0]!.ftp / 300) < 1e-9)
  assert.ok(after.every((r, i) => r.ftp === (r.date >= from ? 300 : before[i]!.ftp))); assert.equal(after.at(-1)!.ftp, old.ftp)
  const zone = (r: typeof now) => zoneShares(r.facts!, r.ftp).reduce((a, v, i) => a + v * i, 0); assert.ok(zone(now) < zone(before[0]!))
  setRider(state.source.id, { threshold: null }); refresh(); assert.deepEqual(loaded().rides.filter(r => r.facts).map(r => r.ftp), before.map(r => r.ftp)); assert.equal(state.source.ftp, 252)
})

test('a threshold changes the plan targets that start from it, and the easy rides', () => {
  const none = makeSource({ id: 'blank', label: 'Blank', about: '', estimate: 200, today: '2026-12-16', own: false }, () => []); choose(none)
  const easy = () => workoutOn({ date: 20000, kind: 'easy', session: 'Easy', hours: 1, why: 'enough' }).steps.at(-1)!.watts
  assert.equal(targetOf('4 x 8').watts, roundEven(START['4 x 8'] * 200)); assert.equal(easy(), 120)
  setRider('blank', { threshold: { watts: 300, from: '2026-11-01' } }); assert.equal(targetOf('4 x 8').watts, roundEven(START['4 x 8'] * 300)); assert.equal(easy(), 180)
})

test('the date of a new meter comes from the rider first, then from the rides', () => {
  assert.equal(meterOf('a'), undefined); assert.equal(meterOf('a', '2026-01-05'), '2026-01-05')
  setRider('a', { meter: '2026-03-02' }); assert.equal(meterOf('a', '2026-01-05'), '2026-03-02'); setRider('a', { meter: 'none' }); assert.equal(meterOf('a', '2026-01-05'), undefined)
  const was = loaded().result!.corrections; setRider(state.source.id, { meter: loaded().rides[60]!.date }); refresh(); assert.notDeepEqual(loaded().result!.corrections, was)
  setRider(state.source.id, { meter: null }); refresh(); assert.deepEqual(loaded().result!.corrections, was)
})

test('a file brings everything back as it was', () => {
  setRider('new', { threshold: { watts: 205, from: '2026-11-01' } }); setTheme('dark'); nameClimb(loaded().roads[0]!, 'Windmill'); box.set('develo.ridesView', 'intensity'); saveRideLines(['breathing', 'speed']); assert.ok(markRace(loaded().rides[3]!.id, !loaded().rides[3]!.race))
  const k = readKept(); k.zwift = 241; k.most = 3; k.marks['2026-12-19'] = { what: 'race', hours: 2, priority: 'C' } as typeof k.marks[string]; saveKept(k)
  const was = snapshot(), plan = readKept(), f = settingsFile('2026-12-16'), got = checkFile(f.text, cleanPlan)
  assert.equal(f.name, 'develo-settings-2026-12-16.json'); assert.ok('kept' in got); assert.equal(got.partly, false); assert.equal(contents(got.kept, label).length, contents(was, label).length)
  assert.ok(eraseAll()); assert.deepEqual(snapshot(), {}); assert.ok(restore(got.kept)); refresh()
  assert.deepEqual(readKept(), plan); assert.equal(settings().theme, 'dark'); assert.equal(settings().riders.new!.threshold!.watts, 205); assert.equal(givenNames().mine[0]!.name, 'Windmill'); assert.equal(box.get('develo.ridesView'), 'intensity'); assert.deepEqual(rideLines(), ['speed', 'breathing'])
})

test('the lines of the ride chart start with cadence, can all be off, and leave out what is not known', () => {
  assert.deepEqual(cleanLines(null), ['cadence']); assert.deepEqual(cleanLines('speed'), ['cadence']); assert.deepEqual(cleanLines([]), []); assert.deepEqual(cleanLines(['speed', 'x', 'speed', 4]), ['speed'])
  const got = checkFile(file({ rideLines: ['speed', '<b>'] }), cleanPlan); assert.ok('kept' in got); assert.equal(got.partly, true); assert.equal(got.kept['develo.rideLines'], '["speed"]'); assert.ok(contents(got.kept, label).length === 1)
})

test('a damaged or foreign file changes nothing', () => {
  for (const bad of ['', 'hello', '{}', '[]', 'null', file(null), file({}, { app: 'other' }), file({}, { version: 2 }), file({ ridesView: '<b>', junk: 1 }), ' '.repeat(1_000_001)]) assert.ok('error' in checkFile(bad, cleanPlan), bad.slice(0, 60))
  const got = checkFile(file({ settings: { theme: 'dark', riders: { new: { threshold: { watts: 9999, from: '2026-11-01' }, meter: '2026-02-30' } } }, climbNames: [{ name: 'x' }], 'plan.new': { zwift: 1e9, marks: { '2026-12-19': { what: 'bomb' }, nope: 1 }, week: { hours: 'x' } }, 'plan.../x': {}, other: 'x' }), cleanPlan)
  assert.ok('kept' in got); assert.equal(got.partly, true); assert.deepEqual(Object.keys(got.kept).sort(), ['develo.climbNames', 'develo.plan.new', 'develo.settings'])
  assert.deepEqual(JSON.parse(got.kept['develo.settings']!), { theme: 'dark', riders: {} }); assert.equal(got.kept['develo.climbNames'], '[]'); const p = JSON.parse(got.kept['develo.plan.new']!); assert.equal(p.zwift, null); assert.deepEqual(p.marks, {}); assert.equal(p.week, null)
})

test('erasing takes only what belongs to Develo', () => {
  box.set('someone.else', '1'); setRider('new', { meter: 'none' }); nameClimb(loaded().roads[0]!, 'Windmill'); box.set('develo.old', 'x')
  assert.ok(eraseAll()); assert.deepEqual([...box], [['someone.else', '1']])
})

test('a browser that keeps nothing is told so, and nothing is lost', () => {
  nameClimb(loaded().roads[0]!, 'Windmill'); const was = snapshot(); full = true
  assert.equal(setRider('new', { meter: 'none' }), false); assert.equal(nameClimb(loaded().roads[0]!, 'Mill'), false); assert.equal(restore({ 'develo.settings': '{}' }), false)
  full = false; assert.deepEqual(riderSettings('new'), { threshold: null, meter: null }); assert.deepEqual(was, { ...was, ...snapshot() })
})

test('a climb can be renamed and its name removed', () => {
  const road = loaded().roads[0]!, plain = road.name; assert.ok(nameClimb(road, '  Windmill ')); assert.equal(givenNames().mine[0]!.road, road); assert.equal(road.name, 'Windmill')
  nameClimb(road, 'Mill'); assert.deepEqual(climbNames().map(n => n.name), ['Mill']); nameClimb(road, ''); assert.equal(climbNames().length, 0); assert.equal(road.name, plain)
})

test('dates are real days', () => { assert.ok(isDate('2024-02-29')); for (const d of ['2026-02-29', '1999-12-31', '2026-1-5', '0026-01-05', 5, null]) assert.equal(isDate(d), false) })

test('the dark colors are the same for a dark device and for the dark choice', () => {
  const css = readFileSync(new URL('../src/ui/style.css', import.meta.url), 'utf8'), list = (start: string) => { const a = css.indexOf(start); assert.ok(a >= 0, start); return css.slice(a + start.length, css.indexOf('}', a)).trim() }
  assert.equal(list(':root:not([data-theme=light]) {'), list(':root[data-theme=dark] {'))
})

test('working everything out again gives the same climbs and times', () => {
  const all = () => JSON.stringify(loaded().roads.map(r => [r.id, r.name, r.times.map(t => [t.ride.id, t.climb.start, t.climb.secs, t.climb.meters])])), first = all()
  refresh(); assert.equal(all(), first); refresh(); assert.equal(all(), first)
})

test('the meter location follows the imported date unless the rider identifies the equipment', () => {
  const found = '2026-10-20'
  assert.equal(meterScopeOf('new', found), 'all')
  assert.equal(meterScopeOf('new', found, 'indoor'), 'indoor')
  assert.ok(setRider('new', { meter: '2026-09-20' }))
  assert.equal(meterScopeOf('new', found, 'indoor'), 'all')
  assert.ok(setRider('new', { meter: found, meterScope: 'outdoor' }))
  assert.equal(meterScopeOf('new', found, 'indoor'), 'outdoor')
  assert.equal(meterScopeOf('steady', found), 'all')
  const original = snapshot()
  assert.ok(setRider('new', { meter: null }))
  assert.equal(meterScopeOf('new', found, 'indoor'), 'indoor')
  assert.ok(restore(original))
  assert.equal(meterScopeOf('new', found, 'indoor'), 'outdoor')
  assert.ok(setRider('new', { meter: 'none' }))
  assert.equal(meterOf('new', found), undefined)
  assert.equal(riderSettings('new').meterScope, undefined)
})

test('a ride can be marked as a race, which counts as a hard day, and the mark can be taken away', () => {
  const easy = loaded().rides.find(r => !r.race && !r.facts?.workout && (r.facts?.above ?? 0) < 60 && r.minutes >= 30)!, day = () => daysRidden(loaded().rides.filter(r => r.date === easy.date))[0]!, same = () => loaded().rides.find(r => r.id === easy.id)!
  assert.equal(day().hard, false); assert.ok(markRace(easy.id, true)); assert.equal(same().race, true); assert.equal(day().hard, true); assert.equal(easy.race, false, 'the ride itself stays as it was read')
  assert.match(contents(snapshot(), label).join(), /Your race marks on 1 ride\b/); assert.ok(markRace(easy.id, false)); assert.equal(same().race, false); assert.equal(contents(snapshot(), label).length, 0)
  const race = loaded().rides.find(r => r.race)!; markRace(race.id, false); assert.equal(loaded().rides.find(r => r.id === race.id)!.race, false); full = true; assert.equal(markRace(race.id, true), false); full = false
  const got = checkFile(file({ races: { new: { 'a-1': true, 'b 2': true, c: 'yes' }, '../x': { a: true } } }), cleanPlan); assert.ok('kept' in got); assert.equal(got.partly, true); assert.deepEqual(JSON.parse(got.kept['develo.races']!), { new: { 'a-1': true } })
})
test('maps of rides load nothing until the rider allows it, and never for a made-up rider', () => {
  box.clear(); assert.equal(mapLook(true), 'rides'); setLook('street'); assert.equal(mapLook(true), 'rides')
  setWide(true); assert.equal(mapLook(true), 'street'); assert.equal(mapLook(false), 'rides'); setLook('rides'); assert.equal(mapLook(true), 'rides')
  setWide(false); setWide(true); assert.equal(mapLook(true), 'dark'); setWide(false); assert.equal(mapLook(true), 'rides')
  box.set('develo.settings', JSON.stringify({ wide: true, look: 'other' })); assert.equal(mapLook(true), 'dark')
})
