import assert from 'node:assert/strict'
import { test } from 'node:test'
import type { TestContext } from 'node:test'
import { player } from '../src/ui/climb-play.ts'
import type { Attempt, Screen } from '../src/ui/climb-play.ts'

function attempt(secs: number[]): Attempt {
  return { name: 'Ride', css: 'gold', climb: {
    start: 0, end: 100, secs: secs.at(-1)!, meters: 1800, gain: 100, watts: 200, hr: 150, shape: [.25, .5, .75],
    detail: { from: null, to: null, path: [], meters: [], watts: [], hr: [], road: [], secs },
  } }
}
const pair = () => [attempt([0, 40, 100]), attempt([0, 70, 120])]
const screen: Screen = { change() {}, draw() {} }
const close = (a: number, b: number) => assert.ok(Math.abs(a - b) < 1e-9, `${a} != ${b}`)

// Begin at timestamp and handle zero, so the tests also exercise the first frame.
function frames(t: TestContext) {
  const { requestAnimationFrame, cancelAnimationFrame } = globalThis
  const pending = new Map<number, FrameRequestCallback>()
  let handle = 0
  globalThis.requestAnimationFrame = f => { pending.set(handle, f); return handle++ }
  globalThis.cancelAnimationFrame = i => { pending.delete(i) }
  t.after(() => { Object.assign(globalThis, { requestAnimationFrame, cancelAnimationFrame }) })
  return (ms: number) => {
    const callbacks = [...pending.values()]; pending.clear()
    assert.equal(callbacks.length, 1)
    callbacks[0]!(ms)
  }
}

test('the chart marks a common distance and the riders move at a common elapsed time', () => {
  const p = player(pair())
  assert.equal(p.finish, 120)
  assert.equal(p.time, 100)
  close(p.place, .8)
  p.hand(.5)
  assert.equal(p.time, 70)
  close(p.belongs(0), .75); close(p.belongs(1), .5)
  p.drag(0, .5)
  assert.equal(p.time, 40)
  close(p.belongs(0), .5); close(p.belongs(1), 2 / 7); close(p.place, p.belongs(1))
  p.drag(1, .9)
  assert.equal(p.time, 110)
  close(p.belongs(0), 1); close(p.belongs(1), .9)
})

test('the common marker follows the trailing rider through a change of lead', () => {
  const p = player([attempt([0, 20, 60, 90, 110]), attempt([0, 30, 60, 75, 100])], 0)
  p.hand(.25); close(p.time, 30); close(p.place, p.belongs(1))
  assert.ok(p.belongs(0) > p.belongs(1))
  p.hand(.5); close(p.time, 60); close(p.belongs(0), p.belongs(1))
  p.hand(.75); close(p.time, 90); close(p.place, p.belongs(0))
  assert.ok(p.belongs(0) < p.belongs(1))
})

test('interpolation accounts for start offsets, duplicate seconds and different sample counts', () => {
  const p = player([attempt([3, 13, 13, 33, 53]), attempt([0, 30, 60])], 0)
  assert.equal(p.timeAt(0, 0), 0)
  assert.equal(p.timeAt(0, .625), 20)
  p.drag(1, 1 / 6)
  close(p.belongs(0), .5)
  p.drag(0, .625)
  close(p.belongs(1), 1 / 3)
  assert.equal(p.behindAt(-1), 0)
  assert.equal(p.behindAt(100), 1)
})

test('speed multiplies each view’s normal replay rate without losing time at low frame rates', t => {
  const tick = frames(t), p = player(pair(), .4, { id: 'speed', speed: .5 })
  const changes: number[] = [], places: number[] = []
  let following = false
  const view = { ...screen, secs: () => following ? p.following : undefined }
  p.onchange = () => changes.push(p.time)
  p.tell = v => places.push(v)
  p.show(view); p.play()
  assert.deepEqual(changes, [0]); assert.deepEqual(places, [0])
  tick(0); tick(1000)
  close(p.time, 3)
  p.setSpeed(1); tick(2000)
  close(p.time, 9)
  p.setSpeed(2); tick(3000)
  close(p.time, 21)
  assert.equal(changes.length, 6)
  close(places.at(-1)!, p.place)
  following = true; tick(4000)
  close(p.time, 21 + 240 / p.following)
  p.setSpeed(0); p.setSpeed(NaN)
  assert.equal(p.speed, 2)
  tick(60000)
  assert.equal(p.playing, false); assert.equal(p.place, 1); assert.equal(changes.at(-1), p.finish)
  p.play()
  assert.equal(p.time, 0)
  p.leave(view)
})

test('pausing, scrubbing and holding offscreen exclude inactive time', t => {
  const tick = frames(t), p = player(pair())
  p.show(screen); p.play(); tick(0); tick(1000)
  p.hold(true)
  assert.equal(p.playing, true); assert.equal(p.running, false)
  p.hold(false); tick(5000); tick(6000)
  close(p.time, 12)
  p.seek(.9)
  close(p.time, 12)
  p.go(.5)
  assert.equal(p.playing, true)
  p.pause(); p.play(); tick(10000); tick(11000)
  close(p.time, 76)
  p.drag(0, .5)
  assert.equal(p.playing, false); close(p.time, 40)
  p.play(); close(p.time, 40)
  p.hand(.25)
  assert.equal(p.playing, false); close(p.time, 35)
  p.leave(screen)
})

test('resizing and changing views transfer the clock exactly once, but leaving the page ends playback', async t => {
  const tick = frames(t), id = 'rider/road/a/b'
  const a = player(pair(), 0, { id, speed: 2 })
  a.show(screen); a.play(); tick(0); tick(1000)
  const b = player(pair(), .8, { id })
  a.leave(screen); b.show(screen)
  assert.equal(a.running, false); assert.equal(b.running, true)
  close(b.time, 12); assert.equal(b.speed, 2)
  b.leave(screen)
  const c = player(pair(), .8, { id })
  c.show(screen); tick(5000); tick(6000)
  close(c.time, 24); close(c.place, c.behindAt(24))
  c.leave(screen)
  await Promise.resolve()
  const d = player(pair(), .25, { id, resume: true })
  assert.equal(d.playing, false); assert.equal(d.speed, 1); close(d.place, .25)
  d.play(); close(d.place, .25)
})

test('switching riders or ordered attempts cannot carry over a running clock or its speed', () => {
  const attempts = pair()
  const a = player(attempts, .5, { id: 'first/road/a/b', resume: true, speed: 2 })
  a.play()
  const b = player(attempts, .2, { id: 'second/road/a/b' })
  assert.equal(b.playing, false); assert.equal(b.speed, 1); close(b.place, .2)
  b.play()
  const c = player([...attempts].reverse(), .3, { id: 'second/road/b/a' })
  assert.equal(c.playing, false); close(c.place, .3)
  const d = player(attempts)
  d.play()
  const e = player([attempts[0]!, attempt([0, 50, 90])], .7)
  assert.equal(e.playing, false); close(e.place, .7)
})

test('a saved position resumes on Play only when requested, including just below the summit', () => {
  const p = player([attempt([0, 50, 100])], .999, { id: 'saved', resume: true, speed: .5 })
  assert.equal(p.playing, false)
  p.play(); close(p.time, 99.9); assert.equal(p.speed, .5)
  const q = player(pair(), .5, { id: 'preview', speed: 3 })
  close(q.place, .5); assert.equal(q.speed, 1)
  q.play(); close(q.time, 0)
  const r = player(pair(), 1, { id: 'completed', resume: true })
  r.play(); close(r.time, 0)
})

test('effort selection follows the shared clock across screens, stops at the end and releases on seek', t => {
  const frame = frames(t)
  const p = player(pair(), 0, { id: 'efforts' })
  p.show(screen)
  const effort = { rider: 1, start: 75, end: 105, watts: 270 }
  p.selectEffort(effort)
  assert.equal(p.time, 75)
  assert.equal(p.playing, false)
  p.play()
  frame(0); frame(4500)
  close(p.time, 90)
  const next = player(pair(), 0, { id: 'efforts' })
  next.show(screen)
  assert.deepEqual(next.effort, effort)
  frame(5000); frame(17000)
  assert.equal(next.time, 105)
  assert.equal(next.playing, false)
  assert.equal(next.belongs(0), 1)
  assert.ok(next.belongs(1) < 1)
  next.play()
  frame(18000); frame(19000)
  assert.ok(next.time > 105)
  assert.equal(next.effort, null)
  next.selectEffort(effort)
  next.hand(.05)
  assert.equal(next.effort, null)
  next.selectEffort({ ...effort, rider: 0 })
  assert.equal(next.effort, null)
})
