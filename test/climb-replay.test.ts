import assert from 'node:assert/strict'
import { test } from 'node:test'
import type { Climb } from '../src/calc/climbs.ts'
import { buildRoad } from '../src/ui/climb3d-road.ts'
import { relief } from '../src/ui/climb-terrain.ts'
import { cleanReplays, rememberReplay, replayFor } from '../src/ui/replay-settings.ts'
import { checkFile, contents, eraseAll, restore, settingsFile, snapshot } from '../src/ui/settings.ts'

test('the replay keeps only known view choices and caps the number of saved comparisons', () => {
  const saved = cleanReplays([null, {}, { road: 8 }, { road: 'one', terrain: false, at: -1, speed: 200, overlay: 'unsafe', coords: [44, 1] },
    { road: 'one', at: .4 }, { road: 'two', a: 'A', b: 'B', at: 1, view: 'above', speed: .5, overlay: 'power' }])
  assert.deepEqual(saved, [
    { road: 'one', a: '', b: '', at: null, view: 'space', terrain: false, overlay: 'gap', speed: 1, large: false },
    { road: 'two', a: 'A', b: 'B', at: 1, view: 'above', terrain: true, overlay: 'power', speed: .5, large: false }
  ])
  assert.equal(cleanReplays(Array.from({ length: 40 }, (_, i) => ({ road: String(i) }))).length, 32)
  assert.deepEqual(cleanReplays('not an array'), [])
  assert.equal(cleanReplays([{ road: 'one', contours: true }])[0]!.contours, true); assert.ok(!('contours' in cleanReplays([{ road: 'one', contours: 'yes' }])[0]!))
})

test('saved positions follow the rider and road, round-trip with settings, and can be erased', () => {
  const box = new Map<string, string>()
  Object.defineProperty(globalThis, 'localStorage', { configurable: true, value: {
    getItem: (k: string) => box.get(k) ?? null, setItem: (k: string, v: string) => box.set(k, v),
    removeItem: (k: string) => box.delete(k), key: (i: number) => [...box.keys()][i], get length() { return box.size }
  } })
  const replay = replayFor('improving', 'r', [])
  Object.assign(replay, { a: 'nov', b: 'jan', at: .425, overlay: 'hr', speed: 2, view: 'above' })
  assert.ok(rememberReplay('improving', replay))
  assert.equal(replayFor('steady', 'r', []).at, null)
  assert.equal(replayFor('improving', 'other', []).at, null)
  assert.deepEqual(replayFor('improving', 'earlier', ['r']), replay)
  const file = checkFile(settingsFile('2026-12-17').text, () => ({}))
  assert.ok('kept' in file && !file.partly)
  assert.match(contents(snapshot(), () => undefined).join(' '), /climb comparisons/i)
  assert.ok(eraseAll())
  assert.equal(replayFor('improving', 'r', []).at, null)
  assert.ok(restore(file.kept))
  assert.deepEqual(replayFor('improving', 'r', []), replay)
})

test('the relief stays below a straight road and never changes its recorded elevation', () => {
  const points = Array.from({ length: 61 }, (_, i) => i / 60)
  const road = points.map(f => [45, 7 + f * .03, f * 140] as [number, number, number])
  const c: Climb = { start: 12, end: 612, secs: 600, gain: 140, meters: 2360, watts: 210, hr: 145, shape: [.25,.5,.75],
    detail: { road, meters: points.map(f => f * 140), path: [], from: null, to: null, secs: points.map(f => f * 600), watts: [], hr: [] } }
  const before = structuredClone(c), r = buildRoad(c)!
  const { positions, triangles } = relief(r)
  assert.deepEqual(c, before)
  assert.ok(positions.every(Number.isFinite))
  assert.ok(triangles.length > 0 && triangles.length % 3 === 0 && triangles.every(i => i >= 0 && i < positions.length / 3))
  let below = 0
  for (let i = 0; i < positions.length; i += 3) {
    const x = positions[i]!, y = positions[i + 1]!, z = positions[i + 2]!
    assert.ok(y >= 0 && y <= r.box.hi[1] + 1e-5)
    if (Math.abs(x) < 50 && Math.abs(z) < r.width / 2) {
      assert.ok(y < r.y[Math.round((x + 50) / 100 * r.n)]!)
      below++
    }
  }
  assert.ok(below > 100)
  assert.equal(buildRoad({ ...c, detail: { ...c.detail!, road: [] } }), null)
})
