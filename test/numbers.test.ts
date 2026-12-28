import './fixed-date.ts'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { beforeEach, test } from 'node:test'
import { courseFrom, guess, MODEL, powerCurve, secsAt, shareAt } from '../src/calc/course.ts'

const box = new Map<string, string>()
Object.assign(globalThis, { localStorage: { get length() { return box.size }, key: (i: number) => [...box.keys()][i] ?? null, getItem: (k: string) => box.get(k) ?? null, setItem: (k: string, v: string) => { box.set(k, v) }, removeItem: (k: string) => { box.delete(k) } } })
const { cleanNumbers, keepNumbers, keptNumbers, NUMBERS } = await import('../src/ui/numbers.ts')
const { checkFile, contents, settingsFile, snapshot } = await import('../src/ui/settings.ts')
beforeEach(() => box.clear())

const famous = JSON.parse(readFileSync(new URL('../src/famous.json', import.meta.url), 'utf8')) as { id: string; name: string; meters: number; road: [number, number, number][] }[]
const alpe = (() => { const a = famous.find(c => c.id === 'alpe-dhuez')!; return courseFrom(a.name, a.road, a.meters)! })()
const ride = (watts: number, kg: number, kit = MODEL.kit) => guess(alpe, powerCurve([], '2026-12-16', watts), { kg, kit, cda: MODEL.cda })

test('two numbers are kept, and numbers that make no sense are not', () => {
  assert.equal(keptNumbers(), null); assert.ok(keepNumbers({ watts: 251.4, kg: 74.8427 })); assert.deepEqual(keptNumbers(), { watts: 251, kg: 74.84 })
  for (const bad of [null, {}, { watts: 250 }, { watts: '250', kg: 70 }, { watts: 9999, kg: 70 }, { watts: 250, kg: 7 }, { watts: NaN, kg: 70 }]) assert.equal(cleanNumbers(bad), null)
  assert.equal(keepNumbers({ watts: 20, kg: 70 }), false); assert.deepEqual(keptNumbers(), { watts: 251, kg: 74.84 })
  box.set(NUMBERS, '{broken'); assert.equal(keptNumbers(), null)
})

test('the two numbers are named in Settings and move with the settings file', () => {
  keepNumbers({ watts: 250, kg: 75 }); assert.ok(contents(snapshot(), () => undefined).includes('The FTP and weight you entered for a climb time'))
  const got = checkFile(settingsFile('2026-12-16').text, () => ({})); assert.ok('kept' in got); assert.equal(got.partly, false); assert.equal(got.kept[NUMBERS], box.get(NUMBERS))
  const bad = checkFile(JSON.stringify({ app: 'develo', kind: 'settings', version: 1, kept: { numbers: { watts: 1, kg: 75 } } }), () => ({})); assert.ok('error' in bad)
})

test('more power and a lighter bike are faster, and the time is believable', () => {
  const base = ride(250, 75).time; assert.ok(base > 70 * 60 && base < 85 * 60, `${base}`); assert.ok(ride(260, 75).time < base); assert.ok(ride(250, 75, MODEL.kit - 1).time < base); assert.ok(ride(250, 80).time > base)
})

test('a place on the road and the time there go back and forth', () => {
  const r = ride(250, 75); assert.equal(shareAt(alpe, r, 0), 0); assert.equal(shareAt(alpe, r, r.time + 1), 1); assert.equal(secsAt(r, 0), 0); assert.ok(Math.abs(secsAt(r, 1) - r.time) < 1e-6)
  let before = -1; for (let t = 0; t < r.time; t += 97) { const share = shareAt(alpe, r, t); assert.ok(share > before); before = share; assert.ok(Math.abs(secsAt(r, share) - t) < .01, `${t}`) }
})

test('the road on the picture starts at the bottom, ends near the top, and stays inside', () => {
  const road = JSON.parse(readFileSync(new URL('../src/ui/alpe.json', import.meta.url), 'utf8')) as [number, number][]; assert.equal(road.length, 241)
  assert.ok(road.every(([x, y]) => x > 0 && x < 1000 && y > 0 && y < 470)); assert.ok(road[0]![1] > road.at(-1)![1] + 200)
})
