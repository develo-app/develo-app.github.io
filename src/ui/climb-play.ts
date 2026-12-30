// Playing a climb: one clock for every picture of the road. It knows where each attempt is, moves them up the road at their
// own pace, and decides where Play starts. The pictures only draw what it says.
import type { Climb } from '../calc/climbs.ts'
import { along, clamp } from './climb3d-road.ts'

export interface Attempt {
  climb: Climb; name: string; css: 'gold' | 'easy' | 'plain'
  /** Packed five-second power for the whole ride. Null when the ride has no power, absent on older traces. */
  fine?: string | null
}
/** The picture that is on the page now. `change` comes after the place or Play and Pause changed, and `draw` in every frame while it plays. */
export interface Screen { change(): void; draw(now: number): void; /** Seconds from the foot to the top, when it should not be the usual time. */ secs?(): number | undefined }
export interface Effort { rider: number; start: number; end: number; watts: number }
export interface Player {
  /** A temporary selection on the shared elapsed clock. */
  readonly effort: Effort | null
  selectEffort(value: Effort | null): void
  readonly place: number; readonly time: number; readonly playing: boolean; /** Whether it plays and the picture is on the screen. */ readonly running: boolean
  readonly duo: boolean; readonly finish: number; readonly following: number
  /** Increments on a deliberate scrub, never on a playback frame or hover. */
  readonly scrubs: number
  readonly chosen: boolean; readonly speed: number; setSpeed(multiplier: number): void
  timeAt(i: number, share: number): number; behindAt(time: number): number
  /** Where each attempt is. With two, it is the moment when the later one reaches the place. */
  belongs(i: number): number
  /** Moves the place and plays on. */
  go(share: number): void
  /** The place was chosen with a click or a drag in a picture. */
  hand(share: number): void
  /** Seek the shared replay clock directly from the power chart. */
  seekTime(seconds: number): void
  /** One marker was dragged to a place, and the other one goes where it was at that moment. */
  drag(i: number, share: number): void
  /** Something else on the page moved the place. */
  seek(share: number): void
  play(): void; pause(): void
  /** Waits while the picture is off the screen. */
  hold(v: boolean): void
  show(s: Screen): void; leave(s: Screen): void
  /** Called when the place changes by Play or by a hand in a picture. */
  tell?: (share: number) => void
  /** Runs after a change in playback, position or speed, including each step of a replay. */
  onchange?: () => void
}
interface Replay { id: string; resume?: boolean; speed?: number }
interface Live extends Player {
  matches(attempts: Attempt[], id?: string): boolean
  stop(): void
  visibility(): void
}
let now: Live | null = null
const validSpeed = (value: number) => value === 0.5 || value === 1 || value === 2

// Whether a finger or button is down, or a key was pressed last. A pointer that only passes by is neither.
let pressed = false, keyed = false, spot = ''
if (typeof document !== 'undefined') for (const n of ['pointerdown', 'pointerup', 'pointercancel', 'pointermove', 'wheel', 'touchmove', 'keydown']) document.addEventListener(n, e => {
  const p = e instanceof PointerEvent ? `${e.clientX} ${e.clientY}` : ''; if (n === 'pointermove') { if (p !== spot) keyed = false; spot = p; return } if (p) spot = p
  keyed = n === 'keydown'; if (n === 'pointerdown') pressed = true; if (n === 'pointerup' || n === 'pointercancel') pressed = false
}, { capture: true, passive: true })

if (typeof window !== 'undefined') {
  window.addEventListener('hashchange', () => {
    now?.stop(); now = null
    pressed = keyed = false
  }, { capture: true })
  document.addEventListener('visibilitychange', () => now?.visibility())
}

// The samples are evenly spaced by distance. Use the last matching sample if rounding gave several the same time.
function shareAt(t: number[], time: number) {
  const n = t.length - 1
  if (time <= 0) return 0
  if (time >= t[n]!) return 1
  let lo = 0, hi = n
  while (hi - lo > 1) {
    const mid = (lo + hi) >> 1
    if (t[mid]! <= time) lo = mid
    else hi = mid
  }
  return (lo + (time - t[lo]!) / (t[hi]! - t[lo]!)) / n
}

/**
 * Give the replay an id for the rider, road and ordered attempts. The same replay keeps its clock across
 * resizes and view changes. On a fresh page, resume lets Play start at the saved share without autoplay.
 */
export function player(climbs: Attempt[], at?: number, config?: Replay): Player {
  const c = climbs[0]!.climb, duo = climbs.length > 1
  const secs = climbs.map(v => {
    const t = v.climb.detail!.secs
    return t[0] === 0 ? t : t.map(s => s - t[0]!)
  })
  const timeAt = (i: number, share: number) => along(secs[i]!, share)
  const moment = (share: number) => duo ? Math.max(timeAt(0, share), timeAt(1, share)) : timeAt(0, share)
  const behindAt = (time: number) => duo ? Math.min(shareAt(secs[0]!, time), shareAt(secs[1]!, time)) : shareAt(secs[0]!, time)
  const finish = moment(1), lasting = clamp(17 + c.meters / 1150, 20, 30), following = clamp(45 + c.meters / 1400, 45, 60)
  const was = now?.matches(climbs, config?.id) ? now : null
  // Without a starting place, show the gap when the first rider finishes.
  const start = at !== undefined && Number.isFinite(at) ? clamp(at, 0, 1) : undefined
  let time = was?.time ?? (start === undefined ? Math.min(...secs.map(t => t.at(-1)!)) : moment(start))
  let place = was?.place ?? start ?? behindAt(time), playing = was?.playing ?? false
  let chosen = was?.chosen ?? (start !== undefined && !!config?.resume)
  let effort = was?.effort ?? null, scrubs = 0
  let speed = was?.speed ?? (config?.speed !== undefined && validSpeed(config.speed) ? config.speed : 1)
  now?.stop()
  let screen: Screen | null = null, held = false, gone = false, frame: number | null = null, last: number | null = null
  const changed = (tell = false) => {
    screen?.change()
    if (tell) me.tell?.(place)
    me.onchange?.()
  }
  const cancel = () => {
    if (frame !== null) cancelAnimationFrame(frame)
    frame = last = null
  }
  const run = () => {
    if (frame === null && me.running) frame = requestAnimationFrame(tick)
  }
  function tick(t: number) {
    frame = null
    if (!me.running || !screen) return
    // A new screen or a return from a hidden tab gets a new baseline. Count all the visible time, even at low frame rates.
    const dt = last === null ? 0 : Math.max(0, t - last) / 1000
    last = t
    if (dt > 0) {
      const duration = screen.secs?.() ?? lasting, previous = place
      // Slow short efforts down enough to watch. Stop on the exact last frame.
      const end = effort?.end ?? finish
      const rate = effort ? Math.min(finish / duration, (end - effort.start) / 9) : finish / duration
      time = Math.min(end, time + dt * speed * rate)
      place = time >= finish ? 1 : behindAt(time)
      if (time >= end) { playing = false; last = null }
      changed(previous !== place)
    }
    screen?.draw(t); run()
  }
  function position(seconds: number, share: number, tell: boolean, pick: boolean) {
    const previous = place
    if (pick) { playing = false; cancel() }
    if (pick && tell) scrubs++
    if (effort && (seconds < effort.start || seconds > effort.end)) effort = null
    chosen = pick || tell
    time = seconds; place = share
    changed(tell && place !== previous)
  }
  function move(share: number, tell: boolean, pick: boolean, rider?: number) {
    if (gone || !Number.isFinite(share)) return
    const v = clamp(share, 0, 1)
    const seconds = rider === undefined ? moment(v) : timeAt(rider, v)
    position(seconds, rider === undefined ? v : behindAt(seconds), tell, pick)
  }
  const me: Live = {
    duo, finish, following, timeAt, behindAt,
    get effort() { return effort }, get scrubs() { return scrubs },
    selectEffort(value) {
      if (gone) return
      if (value && !(value.start >= 0 && value.start < value.end && secs[value.rider] && value.end <= secs[value.rider]!.at(-1)!)) return
      effort = value
      if (effort) me.seekTime(effort.start)
      else changed()
    },
    matches: (attempts, id) => attempts.length === climbs.length && id === config?.id &&
      (!!id || attempts.every((a, i) => a.climb === climbs[i]!.climb)),
    get place() { return place }, get time() { return time }, get chosen() { return chosen },
    get playing() { return playing },
    get running() { return playing && !held && !gone && !!screen && (typeof document === 'undefined' || !document.hidden) },
    get speed() { return speed },
    setSpeed(multiplier) {
      if (gone || !validSpeed(multiplier) || speed === multiplier) return
      speed = multiplier; changed()
    },
    belongs: i => duo ? shareAt(secs[i]!, time) : place,
    go: share => move(share, true, false),
    hand: share => move(share, true, true),
    seekTime(seconds) {
      if (gone || !Number.isFinite(seconds)) return
      const t = clamp(seconds, 0, finish)
      position(t, behindAt(t), true, true)
    },
    drag: (i, share) => move(share, true, true, duo ? i : undefined),
    seek(share) {
      // Hover may inspect a paused replay. Only a deliberate action takes over during playback.
      const meant = pressed || keyed
      if (!playing || meant) move(share, false, meant)
    },
    play() {
      if (playing || gone) return
      const previous = place
      if (effort && time >= effort.end) effort = null
      if (!effort && (!chosen || time >= finish)) time = place = 0
      playing = true; changed(previous !== place); run()
    },
    pause() {
      if (!playing || gone) return
      playing = false; chosen = true; cancel(); changed()
    },
    hold(v) { held = v; if (held) cancel(); else run() },
    visibility() { cancel(); run() },
    show(s) { if (!gone) { screen = s; run() } },
    leave(s) {
      if (screen !== s) return
      screen = null; cancel()
      // A replacement picture in the same render can inherit the clock. A subsequent visit starts paused.
      queueMicrotask(() => { if (now === me && !screen) { me.stop(); now = null } })
    },
    stop() { gone = true; playing = false; screen = null; cancel(); me.tell = me.onchange = undefined },
  }
  return now = me
}

/** Moves a place along the road to the one nearest to the hand. It only looks close to where it is now, so it never leaps to another hairpin. */
export function slide(from: number, away: (share: number) => number): number {
  let found = from, least = Infinity; for (let k = -60; k <= 60; k++) { const v = clamp(from + k / 1000, 0, 1), q = away(v) + Math.abs(k) * 0.02; if (q < least) { least = q; found = v } }
  for (let w = 0.0005; w > 1e-5; w /= 2) for (const v of [found - w, found + w]) { const x = clamp(v, 0, 1), q = away(x); if (q < least) { least = q; found = x } }
  return found
}
