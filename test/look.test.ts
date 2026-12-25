import './fixed-date.ts'
import assert from 'node:assert/strict'
import { readdirSync, readFileSync } from 'node:fs'
import { test } from 'node:test'
import { lengthMarks } from '../src/ui/draw-ride.ts'
import { axisStep, middleName } from '../src/ui/draw-work.ts'

const root = new URL('../', import.meta.url), read = (path: string) => readFileSync(new URL(path, root), 'utf8')
const files = [...readdirSync(new URL('src/', root), { recursive: true }).map(f => `src/${f}`).filter(f => /\.(ts|css)$/.test(f)), 'index.html', 'privacy.html']
/** The three color lists: light, dark for a dark device, and dark for the choice in Settings. */
const [light, ...darks] = [...read('src/ui/style.css').matchAll(/:root[^{}]*\{([^{}]*--page:[^{}]*)\}/g)].map(m => m[1]!.replace(/\s+/g, ' ').trim()) as [string, ...string[]]
const value = (list: string, name: string) => list.match(new RegExp(`--${name}: (#[0-9a-f]{3,6})`))?.[1] ?? light.match(new RegExp(`--${name}: (#[0-9a-f]{3,6})`))![1]!
function luminance(hex: string) {
  const full = hex.length === 4 ? hex.replace(/[0-9a-f]/g, '$&$&') : hex
  const [r, g, b] = [1, 3, 5].map(i => parseInt(full.slice(i, i + 2), 16) / 255).map(v => v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4) as [number, number, number]
  return 0.2126 * r + 0.7152 * g + 0.0722 * b
}
const contrast = (a: string, b: string) => { const [x, y] = [luminance(a), luminance(b)].sort((p, q) => q - p) as [number, number]; return (x + 0.05) / (y + 0.05) }

test('both dark rules hold the same colors', () => {
  assert.equal(darks.length, 2)
  assert.equal(darks[0], darks[1])
})

test('text, ride colors, and the focus ring stand out from the page in both themes', () => {
  for (const list of [light, darks[0]!]) {
    const page = value(list, 'page')
    for (const name of ['ink', 'soft']) assert.ok(contrast(value(list, name), page) >= 4.5, name)
    for (const name of ['easy', 'workout', 'race', 'soft', 'gold-line']) assert.ok(contrast(value(list, name), page) >= 3, name)
    assert.ok(contrast(value(list, 'easy'), page) >= 4.5, 'letters on a ride circle')
    // Hero strips have white text and a gold focus ring.
    for (const name of ['blue', 'green', 'red']) { assert.ok(contrast('#ffffff', value(list, name)) >= 4.5, name); assert.ok(contrast(value(light, 'gold'), value(list, name)) >= 3, name) }
  }
})

test('the app has no long dashes, not even as a stand-in for a missing value', () => {
  for (const f of files) assert.doesNotMatch(read(f), /[\u2013\u2014]|\\u201[34]|&[mn]dash;/, f)
})

test('no click handler asks for the kind of pointer, because Safari calls the click after a touch a mouse click', () => {
  for (const f of files.filter(f => f.endsWith('.ts'))) assert.doesNotMatch(read(f), /addEventListener\('click', \(?e\)? => [^\n]*pointerType/, f)
})

test('a chart of workouts of about the same length still has three lengths on its axis', () => {
  const X = (x0: number, x1: number, width: number) => (v: number) => 40 + Math.log(v / x0) / Math.log(x1 / x0) * (width - 60)
  for (const width of [335, 640]) {
    const marks = lengthMarks(55, 85, X(55, 85, width))
    assert.ok(marks.length >= 3, `${width}: ${marks.join()}`)
    for (const v of marks) assert.ok(v >= 55 && v <= 85)
  }
  assert.deepEqual(lengthMarks(20, 240, X(20, 240, 640)), [20, 30, 45, 60, 90, 120, 180, 240])
})

test('a short axis never shows a single number', () => {
  const shown = (lo: number, hi: number, ticks: number) => { const step = axisStep(lo, hi, ticks); return Math.floor(hi / step) - Math.ceil(lo / step) + 1 }
  assert.ok(shown(152.5, 169.5, 3) >= 2)
  for (let lo = 100; lo < 180; lo += 0.5) for (const range of [16, 20, 30, 45]) assert.ok(shown(lo, lo + range, 3) >= 2, `${lo} to ${lo + range}`)
  assert.equal(axisStep(200, 260, 5), 20)
})

test('the middle of a gauge is named in full only where there is room', () => {
  assert.equal(middleName(40), '0')
  assert.equal(middleName(80), 'No change')
})
