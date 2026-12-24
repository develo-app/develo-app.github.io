import { sameRoad, type Climb } from './climbs.ts'
import { median } from './stats.ts'

export type PacingMode = 'watts' | 'start' | 'steep' | 'best' | 'target'
export interface PacingOptions {
  mode?: PacingMode
  /** Signed change along the whole climb, or the size of the shift for a different pacing strategy. */
  watts?: number
  best?: Climb
  /** Desired elapsed time on the replay clock, in whole seconds. */
  targetSeconds?: number
  history?: readonly Climb[]
}
export type PacingResult = { ok: false; reason: string } | {
  ok: true
  climb: Climb
  /** Measured ride, with the clock and power samples used as the baseline. */
  reference: Climb
  secondsSaved: number
  /** Change along the whole climb for watts and best, or change in average power for the two work-matched strategies. */
  wattsAdded: number
  workKJ: number
  baseKJ: number
  comparisons: number
}

const LIMIT = 50
const failure = (reason: string) => ({ ok: false as const, reason })

// Use the same clock as the replay. A raw ride may count both endpoints in climb.secs.
function elapsed(c: Climb) {
  const t = c.detail?.secs
  if (!t || t.length < 3 || !(c.meters > 0) || !Number.isFinite(c.meters) || !(c.secs > 0) || !Number.isFinite(c.secs)) return NaN
  for (let i = 0; i < t.length; i++) {
    if (!Number.isFinite(t[i]) || t[i]! < 0 || (i > 0 && t[i]! <= t[i - 1]!)) return NaN
  }
  return t.at(-1)! - t[0]!
}

// Three adjacent stretches smooth the speed used for drag. Never smooth the rider's actual clock.
function speed(c: Climb, i: number) {
  const t = c.detail!.secs, n = t.length - 1, a = Math.max(0, i - 1), b = Math.min(n, i + 2)
  return c.meters * (b - a) / n / (t[b]! - t[a]!)
}

// For a fixed grade, power for climbing and rolling scales with speed, aerodynamic power with its cube.
// Estimate the latter's share with a reference 85 kg bike and rider, rolling coefficient .005 and drag
// force 0.2 v² newtons. Scale both terms together to reproduce the measured power and time in each stretch.
function dragShare(grade: number, speed: number) {
  const air = .2 * speed ** 2
  return air / (air + 85 * 9.81 * Math.max(0, grade + .005))
}

// Solve (1 - drag) r + drag r³ = power ratio for the new speed ratio r. The allowed
// power changes keep the root close to one. Newton's method starts above the root.
function speedRatio(power: number, drag: number) {
  let r = Math.max(1, power)
  for (let i = 0; i < 6; i++) r -= (r * (1 - drag + drag * r * r) - power) / (1 - drag + 3 * drag * r * r)
  return r
}

function solve(limit: number, enough: (change: number) => boolean) {
  if (!enough(limit)) return null
  let low = 0, high = limit
  for (let i = 0; i < 40; i++) {
    const mid = (low + high) / 2
    if (enough(mid)) high = mid
    else low = mid
  }
  return high
}

const middle = (w: number[], i: number) => (w[i]! + w[i + 1]!) / 2

function measurements(base: Climb) {
  const d = base.detail, duration = elapsed(base)
  if (!d || !Number.isFinite(duration)) return failure('This climb needs a continuous record of distance and elapsed time.')
  const n = d.secs.length - 1, step = base.meters / n
  if (d.meters?.length !== n + 1 || !d.meters.every(Number.isFinite) || !(d.meters[n]! > d.meters[0]!))
    return failure('This climb needs an elevation profile.')
  if (!(base.watts > 0) || !Number.isFinite(base.watts) || d.watts?.length !== n + 1 || !d.watts.every(w => w > 0 && w <= 3000))
    return failure('Choose a ride with power recorded throughout the climb.')
  const times = d.secs.slice(1).map((s, i) => s - d.secs[i]!)
  // The stored ride has one sample per riding second. Stopped time cannot be assigned
  // to a stretch safely. Allow for rounding both gates when attempts are matched.
  const stopped = base.end > base.start && duration > base.end - base.start + 1
  if (stopped || times.some(t => step / t < .8 || step / t > 25))
    return failure('The recorded speeds suggest a stop or a gap in this ride.')

  // Match the recorded average. Climb samples are local averages at evenly spaced distances.
  const joules = duration * base.watts
  const scale = joules / times.reduce((sum, t, i) => sum + middle(d.watts, i) * t, 0)
  if (!(scale > .75 && scale < 1.25)) return failure('The power samples differ too much from the recorded average to estimate a time.')
  const power = d.watts.map(w => w * scale)
  return { ok: true as const, d, duration, n, step, times, joules, power }
}

export function bestTarget(best: Climb) {
  return Math.min(Math.round(best.secs), Math.round(elapsed(best))) - 1
}

export function paceClimb(base: Climb, { mode = 'watts', watts = 10, best, targetSeconds, history = [] }: PacingOptions = {}): PacingResult {
  const measured = measurements(base)
  if (!measured.ok) return measured
  const { d, duration, n, step, times, joules, power } = measured
  const timed = mode === 'best' || mode === 'target'
  if (!timed && (!Number.isFinite(watts) || Math.abs(watts) > LIMIT || (mode !== 'watts' && watts < 0)))
    return failure('Choose a power change of up to 50 W.')
  // Stay close to measured power, including the low-power sections.
  const limit = Math.min(LIMIT, Math.min(...power) / 2)
  if (!timed && Math.abs(watts) > limit)
    return failure('That change is too large for the lowest power on this ride. Try a smaller change.')

  // A few similar rides can reduce the effect of rounded times on drag. Even with many rides,
  // at least 80% of the speed comes from this attempt. Other rides never change its baseline time.
  const similar = [...new Set(history)].filter(c => {
    if (c === base || c.start < 0 || c.detail?.secs?.length !== n + 1 || Math.abs(c.watts / base.watts - 1) > .15 ||
      Math.abs(c.meters / base.meters - 1) > .03 || !sameRoad(base, c)) return false
    const other = measurements(c)
    return other.ok && Math.abs(other.duration / duration - 1) <= .2
  })
  const weight = Math.min(.2, similar.length * .05)
  // Reduce elevation jitter before estimating drag or choosing the steepest pitches. Leave both gates intact.
  const height = d.meters.map((m, i, a) => i === 0 || i === n ? m : (a[i - 1]! + 2 * m + a[i + 1]!) / 4)
  const drag = times.map((_, i) => {
    const v = speed(base, i), others = weight ? median(similar.map(c => speed(c, i))) : v
    const typical = Math.max(.7 * v, Math.min(1.3 * v, others))
    return dragShare((height[i + 1]! - height[i]!) / step, v + weight * (typical - v))
  })
  function ride(w: number[]) {
    const secs = [0]
    let work = 0, time = 0
    for (let i = 0; i < n; i++) {
      const newPower = middle(w, i)
      const dt = times[i]! / speedRatio(newPower / middle(power, i), drag[i]!)
      time += dt; work += dt * newPower
      secs.push(time)
    }
    return { secs, time, work }
  }

  let added = watts, proposed: number[], target: number | undefined
  if (mode === 'watts' || timed) {
    if (timed) {
      if (mode === 'best' && (!best || !sameRoad(base, best) || !(elapsed(best) > 1))) return failure('Choose a best time on this climb.')
      const goal = mode === 'best' ? bestTarget(best!) : targetSeconds
      if (!goal || !Number.isInteger(goal) || goal < 1) return failure('Choose a finish time in whole seconds.')
      if (mode === 'best' && goal >= duration) return failure('This ride already beats the selected time.')
      const direction = Math.sign(duration - goal)
      const required = direction === 0 ? 0 : solve(limit, change =>
        direction * (ride(power.map(w => w + direction * change)).time - goal) <= 0)
      if (required === null) return failure('That time would require a larger power change than the model allows.')
      added = required * direction; target = goal
    }
    proposed = power.map(w => w + added)
  } else if (mode === 'start' || mode === 'steep') {
    const sign = mode === 'start' ? -1 : 1
    let share: number[]
    if (mode === 'start') {
      // Ease up for the first quarter of the distance. Blend across the sample at that boundary.
      share = power.map((_, i) => Math.max(0, Math.min(1, n / 4 + .5 - i)))
    } else {
      const grades = power.map((_, i) => {
        const lo = Math.max(0, i - 1), hi = Math.min(n, i + 1)
        return (height[hi]! - height[lo]!) / ((hi - lo) * step)
      })
      const high = Math.max(...grades), low = Math.min(...grades)
      if (watts && high - low < .0025) return failure('The gradient changes too little to move power to steeper parts.')
      share = grades.map(g => watts ? (g - low) / (high - low) : 0)
    }
    const shift = (offset: number) => power.map((w, i) => w + sign * (watts * share[i]! - offset * (1 - share[i]!)))
    // Recompute traversal times for every trial. Holding the arithmetic mean of the watts fixed
    // would change the total work because the rider spends a different time in each stretch.
    const offset = watts === 0 ? 0 : solve(limit, change => sign * (ride(shift(change)).work - joules) <= 0)
    if (offset === null) return failure('That shift would take too much power elsewhere to keep the same work. Try a smaller shift.')
    proposed = shift(offset)
  } else return failure('Choose a pacing option.')

  const recorded = d.secs.map(t => t - d.secs[0]!)
  const reference: Climb = { ...base, secs: duration, detail: { ...d, secs: recorded, watts: power } }
  const { secs, work } = added === 0 ? { secs: [...recorded], work: joules } : ride(proposed)
  // Keep the exact target when the solver finishes a fraction of a nanosecond below it.
  const time = target ?? secs[n]!
  secs[n] = time
  const climb: Climb = { ...base, start: -1, end: -1, secs: time, watts: work / time, hr: NaN,
    detail: { ...d, secs, watts: proposed, hr: secs.map(() => NaN) } }
  return { ok: true, climb, reference, secondsSaved: duration - time, wattsAdded: timed || mode === 'watts' ? added : climb.watts - base.watts,
    workKJ: work / 1000, baseKJ: joules / 1000, comparisons: similar.length }
}

// The weakest stretch and, for redistributed effort, the work balance can
// narrow the slider range. Only offer changes the model can actually solve.
export function pacingBounds(base: Climb, mode: PacingMode, history: readonly Climb[] = []) {
  const data = measurements(base)
  if (!data.ok) return data
  let limit = Math.floor(Math.min(LIMIT, Math.min(...data.power) / 2))
  if (mode === 'target' || mode === 'best') {
    const fast = paceClimb(base, { watts: limit, history })
    const slow = paceClimb(base, { watts: -limit, history })
    if (!fast.ok || !slow.ok) return failure('Choose a different recording for this estimate.')
    const min = Math.ceil(fast.climb.secs), max = Math.floor(slow.climb.secs)
    if (max <= min) return failure('The recorded power allows too little change to set a time.')
    return { ok: true as const, min, max }
  }
  if (mode !== 'watts' && limit > 0) {
    const can = (watts: number) => paceClimb(base, { mode, watts })
    const smallest = can(1)
    if (!smallest.ok) return smallest
    if (!can(limit).ok) {
      let lo = 1
      while (lo < limit) {
        const mid = Math.ceil((lo + limit) / 2)
        if (can(mid).ok) lo = mid
        else limit = mid - 1
      }
    }
  }
  if (!limit) return failure('The recorded power is too low to model a change on this ride.')
  return { ok: true as const, min: mode === 'watts' ? -limit : 0, max: limit }
}
