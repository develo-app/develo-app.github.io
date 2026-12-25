// The tour: which steps a rider gets, when it is offered, and what is kept about it. Everything here is made up.
import './fixed-date.ts'
import assert from 'node:assert/strict'
import { beforeEach, test } from 'node:test'
import { cleanPlan } from '../src/ui/plan-choices.ts'
import { checkFile, contents, eraseAll, keepTour, restore, setTheme, settingsFile, snapshot, tourMark } from '../src/ui/settings.ts'
import { loaded, sources } from '../src/ui/state.ts'
import { offers, roadFor, stepBeside, stepOn, stepsFor } from '../src/ui/tour-steps.ts'

const box = new Map<string, string>(); let full = false
Object.defineProperty(globalThis, 'localStorage', { configurable: true, value: {
  getItem: (k: string) => box.get(k) ?? null, setItem: (k: string, v: string) => { if (full) throw new Error('full'); box.set(k, v) }, removeItem: (k: string) => { box.delete(k) }, key: (i: number) => [...box.keys()][i] ?? null, get length() { return box.size } } })
beforeEach(() => { full = false; box.clear() })
const { roads } = loaded(sources[0]!), road = roadFor(roads)!, keys = (v: Parameters<typeof stepsFor>[0]) => stepsFor(v).map(s => s.key).join(' ')
const demo = { own: false, power: true, road, connect: true }

test('every made-up rider gets the whole tour, in the order of the pages', () => {
  for (const s of sources) {
    const { rides, roads } = loaded(s)
    assert.equal(keys({ own: false, power: rides.some(r => r.facts), road: roadFor(roads), connect: true }), 'today week fitness measures plan settings climb rides', s.id)
  }
})
test('steps a rider has nothing for are left out', () => {
  assert.equal(keys({ ...demo, power: false }), 'today week plan settings climb rides')
  assert.equal(keys({ ...demo, road: null }), 'today week fitness measures plan settings rides')
  assert.equal(keys({ own: true, power: false, road: null, connect: false }), 'today week plan settings rides')
})
test('every step has two sentences or three, a page that its address opens, and something to outline', () => {
  for (const own of [true, false]) for (const s of stepsFor({ ...demo, own })) {
    const said = s.text.match(/[.?](?= |$)/g)!.length; assert.ok(said >= 2 && said <= 3, s.text)
    assert.ok(s.text.length <= 150, s.text); assert.equal(s.to.split('/')[1], s.page); assert.ok(s.at.length)
    assert.doesNotMatch(s.text, /\b(I|we|our|us|my)\b/i)
  }
})
test('the last step fits the rider and the ways to add rides', () => {
  const last = (own: boolean, connect: boolean) => stepsFor({ ...demo, own, connect }).at(-1)!
  assert.match(last(false, true).text, /connect intervals\.icu/); assert.doesNotMatch(last(false, false).text, /intervals/)
  assert.equal(last(true, true).title, 'Your rides'); assert.match(last(true, true).text, /Settings/); assert.doesNotMatch(last(true, false).text, /intervals/)
})
test('the climb is the biggest one with two attempts, and one attempt is not called two', () => {
  const again = roads.filter(r => r.times.length > 1); assert.ok(again.includes(road)); assert.ok(again.every(r => r.climb.gain <= road.climb.gain))
  assert.match(stepsFor(demo).find(s => s.key === 'climb')!.text, /two attempts/)
  const bigger = { ...road, id: 'no-route', climb: { ...road.climb, gain: road.climb.gain + 100 }, times: road.times.map(t => ({ ...t, climb: { ...t.climb, detail: { ...t.climb.detail!, path: [] } } })) }
  assert.equal(roadFor([bigger, road]), road, 'a climb without a route comes after one with a route'); assert.equal(roadFor([bigger]), bigger)
  const once = { ...road, times: road.times.slice(0, 1) }; assert.equal(roadFor([once]), once); assert.equal(roadFor([]), null)
  assert.doesNotMatch(stepsFor({ ...demo, road: once }).find(s => s.key === 'climb')!.text, /two attempts/)
})
test('the tour follows the visitor to the nearest step on a page', () => {
  const all = stepsFor(demo), on = (page: string, now: string) => stepOn(all, page, now)?.key ?? null
  assert.equal(on('now', 'week'), 'week'); assert.equal(on('now', 'plan'), 'fitness'); assert.equal(on('plan', 'today'), 'plan'); assert.equal(on('plan', 'rides'), 'settings')
  assert.equal(on('rides', 'week'), null); assert.equal(on('better/easy', 'measures'), null)
})
test('Next and Back skip what was left out', () => {
  const all = stepsFor({ ...demo, power: false }), beside = (now: string, by: 1 | -1) => stepBeside(all, now, by)?.key ?? null
  assert.equal(beside('week', 1), 'plan'); assert.equal(beside('plan', -1), 'week'); assert.equal(beside('measures', 1), 'plan'); assert.equal(beside('today', -1), null); assert.equal(beside('rides', 1), null)
})

test('the tour is offered on the pages of a rider, until it is answered', () => {
  assert.equal(tourMark(), null); assert.ok(offers(tourMark(), false, 'now')); for (const page of ['welcome', 'your-rides', 'settings', 'climb', 'better/easy']) assert.equal(offers(null, false, page), false, page)
  // Closing the browser without an answer is not an answer, even though the made-up rider is kept by then.
  assert.ok(keepTour('open')); assert.ok(offers(tourMark(), true, 'plan'))
  assert.ok(keepTour('done')); assert.equal(offers(tourMark(), false, 'now'), false)
})
test('someone who already uses Develo gets no offer', () => assert.equal(offers(null, true, 'now'), false))
test('a damaged mark counts as none, and a browser that keeps nothing says so', () => { box.set('develo.tour', '{'); assert.equal(tourMark(), null); full = true; assert.equal(keepTour('open'), false) })

test('the mark stays out of the settings file, is listed in Settings, and is erased with everything else', () => {
  setTheme('dark'); const before = snapshot(), file = settingsFile('2026-12-16').text
  keepTour('done'); assert.equal(settingsFile('2026-12-16').text, file)
  const got = checkFile(file, cleanPlan); assert.ok('kept' in got && !got.partly); assert.deepEqual(got.kept, before)
  assert.ok(contents(snapshot(), () => undefined).includes('That the tour was offered'))
  // An undo in Settings puts back everything that was kept, the mark included.
  const was = snapshot(); assert.ok(eraseAll()); assert.equal(tourMark(), null); assert.deepEqual(snapshot(), {}); assert.ok(restore(was)); assert.equal(tourMark(), 'done')
})
