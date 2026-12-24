// Notices when kept rides would no longer match what the calculations give. The rides are made up here, so that a change to
// the demo riders makes no difference.
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { test } from 'node:test'
import { summarize, type Ride } from '../src/calc/evaluate.ts'
import { CALCULATIONS } from '../src/store/version.ts'

/** The version of the calculations, and the fingerprint of these summaries made with it. */
const KNOWN = { version: 2, print: 'ae24d30f73f2222f' }

/** `parts` are seconds and watts. Waves of different lengths take the place of chance. */
function ride(id: string, parts: [number, number][], more: Partial<Ride> & { hilly?: boolean; noPower?: boolean } = {}): Ride {
  const { hilly, noPower, ...rest } = more, goal = parts.flatMap(([secs, w]) => Array.from({ length: secs }, () => w)), of = (f: (w: number, i: number) => number) => Float64Array.from(goal, f)
  const wave = (i: number) => Math.sin(i / 7) + Math.sin(i / 2.3 + 1), up = (d: number) => 100 + 90 / (1 + Math.exp((9000 - d) / 500)) + 3 * Math.sin(d / 700); let h = 95
  const hr = of((w, i) => { h += (85 + w / 3.2 + i / 1800 - h) / 45; return Math.round(h) }), meters = of((_, i) => i * 7), north = of((_, i) => 10 + i * 5e-5), clock = of((_, i) => i < 3000 ? i : i + 240)
  return { id, date: '2026-03-04', start: '2026-03-04T17:30:00', name: 'Made up', indoor: !hilly, minutes: Math.round(goal.length / 60), ftp: 240, ...rest, stream: {
    watts: noPower ? [] : of((w, i) => Math.round(w + w * 0.01 * wave(i))), hr, cadence: of(() => 88), temp: of(() => 18), breaths: of((w, i) => 14 + w / 12 + wave(i)),
    ...(hilly ? { meters, altitude: of((_, i) => up(i * 7)), speed: of(() => 7), lat: north, lng: of((_, i) => 10 + Math.sin(i / 400) * 1e-3), clock } : {}) } }
}
const easy: [number, number][] = [[900, 130]], repeat = (n: number, ...x: [number, number][]) => Array.from({ length: n }, () => x).flat()
const RIDES = [
  ride('steady', [...easy, [2400, 165], [2700, 180], [600, 110]], { hilly: true }), ride('noPower', [...easy, [2400, 165]], { hilly: true, noPower: true }),
  ride('micro', [...easy, ...repeat(3, ...repeat(13, [30, 285], [15, 130]), [180, 120]), [600, 110]]), ride('eights', [...easy, ...repeat(4, [480, 262], [120, 120]), [1200, 160]]),
]
const summaries = RIDES.map(summarize)

/** Fields in alphabetical order and numbers to 6 digits, so the order of the code and the last bits do not matter. */
const plain = (_: string, v: unknown): unknown => typeof v === 'number' ? Number.isFinite(v) ? Number(v.toPrecision(6)) : String(v)
  : v && typeof v === 'object' && !Array.isArray(v) ? Object.fromEntries(Object.entries(v).sort(([a], [b]) => a < b ? -1 : 1)) : v

test('these rides reach the main calculations', () => {
  const [steady, noPower, micro, eights] = summaries
  assert.ok(steady!.windows.length && steady!.climbs[0]?.detail?.road.length && steady!.facts!.trace.endurance && steady!.facts!.trace.more && steady!.facts!.late)
  assert.ok(noPower!.basics && noPower!.climbs.length); assert.ok(micro!.facts!.workout && micro!.facts!.trace.sharp); assert.deepEqual(eights!.facts!.workout!.blocks.map(b => b.reps), [1, 1, 1, 1])
})

test('the version of the calculations was raised if the summaries changed', () => {
  const print = createHash('sha256').update(JSON.stringify(summaries, plain)).digest('hex').slice(0, 16)
  assert.deepEqual({ version: CALCULATIONS, print }, KNOWN, 'Raise CALCULATIONS in src/store/version.ts, so that rides kept in browsers are read again, and copy the new version and fingerprint here.')
})
