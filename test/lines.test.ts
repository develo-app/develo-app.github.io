import assert from 'node:assert/strict'
import { test } from 'node:test'
import { summarize, type Ride } from '../src/calc/evaluate.ts'
import { factsOf } from '../src/calc/facts.ts'
import { FINE, pack, readLine, unpack } from '../src/calc/lines.ts'
import { everySecond } from '../src/calc/resample.ts'
import { demoRides, RIDERS } from '../src/demo.ts'
import { powerPoints, ZONES, zoneShares } from '../src/ui/draw-ride.ts'

const ON = 440, OFF = 220, EASY = 180
/** Three sets of 13 times 30 s on and 15 s off, with 5 minutes between the sets. `parts` holds the middle second of each part and its true power. */
function thirtyFifteen(shift: number) {
  const watts: number[] = new Array(600 + shift).fill(EASY), parts: [number, number][] = [], add = (w: number, n: number) => { parts.push([watts.length + Math.floor(n / 2), w]); for (let i = 0; i < n; i++) watts.push(w + (i % 3 - 1) * 6) }
  for (let set = 0; set < 3; set++) { for (let i = 0; i < 13; i++) { add(ON, 30); add(OFF, 15) } for (let i = 0; i < 300; i++) watts.push(EASY) }
  return { watts, parts, hr: watts.map(() => 150) }
}

test('a 30/15 workout is drawn with its true power in every hard part and every rest, on a wide screen and a phone', () => {
  for (const shift of [0, 1, 2, 3, 4]) {
    const { watts, parts, hr } = thirtyFifteen(shift), f = factsOf({ watts, hr }, 350), fine = unpack(f.trace.fine!); assert.equal(f.workout?.kind, '30/15')
    for (const pixels of [1266, 281]) { const p = powerPoints(fine, watts.length / FINE / pixels, true); for (const [at, w] of parts) { const drawn = p.power[Math.floor(at / (FINE * p.join))]!; assert.ok(Math.abs(drawn / w - 1) < 0.05, `${drawn} for ${w}, ${pixels} pixels`) } }
  }
})
test('a long ride keeps its highest and lowest power behind a calmer line', () => {
  const fine = Array.from({ length: 4000 }, (_, i) => i === 1777 ? 900 : 200), p = powerPoints(fine, 4000 / 1266, false); assert.ok(p.power.length < 700); assert.equal(Math.max(...p.peaks), 900); assert.equal(Math.min(...p.lows), 200)
})
test('time in zones matches a count of every second, for any threshold', () => {
  const { watts, hr } = thirtyFifteen(2), f = factsOf({ watts, hr }, 350)
  for (const ftp of [287, 350, 411.5]) { const count = ZONES.map(() => 0); for (const w of watts) count[ZONES.findIndex(z => w < z[0] * ftp)]!++; zoneShares(f, ftp).forEach((v, i) => assert.ok(Math.abs(v - count[i]! / watts.length) < 1e-12)) }
})

test('packed numbers come back, gaps included', () => {
  assert.deepEqual(unpack(pack([0, -345, 2500, NaN, 7])), [0, -345, 2500, NaN, 7]); assert.deepEqual(unpack(pack([18.4, -3.2], 10), 10), [18.4, -3.2]); const all = pack(Array.from({ length: 8200 }, (_, i) => i - 400)); assert.equal(JSON.stringify(all).length, all.length + 2 + all.split('"').length - 1)
})
const ride = (stream: Ride['stream']) => summarize({ id: 'r', date: '2026-01-01', name: 'r', indoor: false, minutes: 20, stream }), n = 1200, of = (v: number | ((i: number) => number)) => Array.from({ length: n }, (_, i) => typeof v === 'number' ? v : v(i))
test('cadence leaves out time without pedaling and impossible values', () => {
  const r = ride({ watts: of(200), hr: of(130), cadence: of(i => i >= 300 && i < 400 ? 0 : i === 700 ? 65000 : i === 800 ? 0 : 90) }), c = readLine(r.facts!.trace.more, 'cadence')!
  assert.equal(c.length, r.facts!.trace.watts.length); assert.ok(c.slice(61, 79).every(Number.isNaN)); assert.ok(c.filter(Number.isFinite).every(v => v === 90)); assert.equal(c.filter(Number.isNaN).length, 20)
})
test('steepness, speed, temperature, and breathing come out in the units shown, without power too', () => {
  const meters = of(i => i * 5), s = { hr: of(130), meters, altitude: meters.map(d => d < 3000 ? 100 + d * 0.06 : 280 - (d - 3000) * 0.03), speed: of(5), temp: of(20), breaths: of(i => i % 400 < 20 ? 0 : 28) }
  for (const watts of [of(200), []]) {
    const r = ride({ ...s, watts }), more = (r.facts ?? r.basics)!.trace.more, at = (k: 'steepness' | 'speed' | 'temperature' | 'breathing', i: number) => readLine(more, k)![i]!
    assert.ok(Math.abs(at('steepness', 50) - 6) < 0.2 && Math.abs(at('steepness', 200) + 3) < 0.2); assert.equal(at('speed', 50), 11.2); assert.equal(at('temperature', 50), 68); assert.equal(at('breathing', 50), 28); assert.ok(Number.isNaN(at('breathing', 1)))
  }
})
test('a ride has only the lines it was recorded with, and rides saved every few seconds are filled in', () => {
  assert.equal(ride({ watts: of(200), hr: of(130) }).facts!.trace.more, undefined)
  const r = everySecond({ watts: [], hr: [100, 100, 100], speed: [4, 8, 8], breaths: [20, 24, 24] }, [0, 4, 8]); assert.deepEqual(Array.from(r.speed!), [4, 5, 6, 7, 8, 8, 8, 8, 8]); assert.equal(r.breaths![2], 22)
  const demo = summarize(demoRides(RIDERS[2]!).find(v => v.name === 'Out and back')!); assert.deepEqual(Object.keys(demo.facts!.trace.more!), ['cadence', 'speed', 'steepness', 'temperature'])
})
