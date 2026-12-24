// Miles and feet, or kilometers and meters: the choice, the writing, and that nothing is written around it.
import './fixed-date.ts'
import assert from 'node:assert/strict'
import { readdirSync, readFileSync } from 'node:fs'
import { beforeEach, test } from 'node:test'
import { distance, fromFahrenheit, fromFeet, fromMph, height, heightOfFeet, inUnits, rode, speed, temperature, toFeet } from '../src/ui/format.ts'
import { cleanPlan } from '../src/ui/plan-choices.ts'
import { checkFile, cleanSettings, contents, eraseAll, setRider, settings, settingsFile, setTheme, setUnits, snapshot, units, usualUnits } from '../src/ui/settings.ts'
import { choose, loaded, nameClimb, refresh, sources } from '../src/ui/state.ts'

const box = new Map<string, string>()
Object.defineProperty(globalThis, 'localStorage', { configurable: true, value: { getItem: (k: string) => box.get(k) ?? null, setItem: (k: string, v: string) => { box.set(k, v) }, removeItem: (k: string) => { box.delete(k) }, key: (i: number) => [...box.keys()][i] ?? null, get length() { return box.size } } })
const speaks = (language: string | undefined) => Object.defineProperty(globalThis, 'navigator', { configurable: true, value: { language } })
beforeEach(() => { box.clear(); speaks('en-US'); refresh(); choose(sources[0]!) })

test('the language gives the first choice, and a saved one always wins', () => {
  for (const l of ['en-US', 'en-GB', 'en-LR', 'my-MM', 'EN-us']) assert.equal(usualUnits(l), 'miles', l)
  for (const l of ['en', 'en-CA', 'en-AU', 'de-DE', 'fr', 'my', '', undefined]) assert.equal(usualUnits(l), 'kilometers', l)
  assert.equal(units(), 'miles'); speaks('de-DE'); assert.equal(units(), 'kilometers'); setUnits('miles'); assert.equal(units(), 'miles'); speaks('en-US'); setUnits('kilometers'); assert.equal(units(), 'kilometers')
})

test('the choice is kept with the other settings, goes into the file, and is erased', () => {
  setUnits('kilometers'); setTheme('dark'); setRider('new', { meter: 'none' }); assert.equal(units(), 'kilometers'); assert.equal(settings().theme, 'dark')
  assert.ok(contents(snapshot(), () => 'A').includes('Your choice of kilometers and meters'))
  const got = checkFile(settingsFile('2026-12-16').text, cleanPlan); assert.ok('kept' in got); assert.equal(got.partly, false); assert.equal(JSON.parse(got.kept['develo.settings']!).units, 'kilometers')
  assert.ok(eraseAll()); assert.equal(units(), 'miles'); assert.equal('units' in settings(), false)
  for (const bad of ['km', 5, null, {}, ['miles']]) assert.equal('units' in cleanSettings({ units: bad }), false)
  // A file from before there was a choice is whole.
  const old = checkFile(JSON.stringify({ app: 'develo', kind: 'settings', version: 1, kept: { settings: { theme: 'dark', riders: {} } } }), cleanPlan); assert.ok('kept' in old); assert.equal(old.partly, false)
})

test('every kind of number is written in both units', () => {
  const all = () => [distance(1609.344), distance(5000, 2), height(100), height(1036), heightOfFeet(328), rode(10), rode(0.05), rode(NaN), speed(fromMph(20)), temperature(fromFahrenheit(68)), temperature(fromFahrenheit(14)), temperature(fromFahrenheit(31.6)), inUnits(1, 2)]
  assert.deepEqual(all(), ['1.0 mi', '3.11 mi', '328 ft', '3,399 ft', '328 ft', '10.0 mi', 'None', 'None', '20.0 mph', '68°F', '14°F', '32°F', 1])
  setUnits('kilometers'); assert.deepEqual(all(), ['1.6 km', '5.00 km', '100 m', '1,036 m', '100 m', '16.1 km', 'None', 'None', '32.2 km/h', '20°C', '−10°C', '0°C', 2])
  assert.ok(Math.abs(toFeet(fromFeet(1234)) - 1234) < 1e-9)
})

test('names made from a height follow the units, and given names do not', () => {
  choose(sources.find(s => s.id === 'new')!); const road = loaded().roads[0]!; nameClimb(road, '12 mi road'); const given = loaded().roads[0]!.id
  const ride = { ...loaded().rides[0]! }; assert.ok(ride)
  setUnits('kilometers'); refresh(); assert.equal(loaded().roads.find(r => r.id === given)!.name, '12 mi road'); assert.ok(loaded().roads.every(r => !/\d ft\b/.test(r.name)))
})

test('no unit is written by hand outside format.ts', () => {
  const folder = new URL('../src/ui/', import.meta.url), wrong: string[] = []
  for (const f of readdirSync(folder).filter(f => f.endsWith('.ts') && f !== 'format.ts')) readFileSync(new URL(f, folder), 'utf8').split('\n').forEach((line, i) => {
    const code = line.replace(/^\s*(\/\/|\*|\/\*\*).*$/, '').replace(/\/\*\*.*?\*\//g, '')
    if (/[\d}] ?(mi|ft|km|mph|km\/h)\b(?! \?)|['"`](mi|ft|km|mph|km\/h)['"`]|mph\b|°|[\d}] (miles|feet|meters|kilometers)\b|1609|3\.28|0\.3048|2\.2369/.test(code)) wrong.push(`${f}:${i + 1}`)
  })
  assert.deepEqual(wrong, [])
})
