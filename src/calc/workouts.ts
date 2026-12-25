// Finds the main set of an interval workout from power alone. The R version is find_set() in
// lib_debrief.R, with work_bouts(), short_sets(), and find_session() from lib_sessions.R.
import { blockSeconds, LIBRARY, workoutTitle, type WorkoutId } from './library.ts'
import { finite, groupBy, mean, median, rollingMean, roundEven, runs, sd } from './stats.ts'

interface Bout { start: number; secs: number; w: number; hr: number; gap: number }
export interface Block { start: number; secs: number; w: number; hr: number; reps: number }
/** `kind` is what makes two workouts comparable, such as "8 min" or "30/15". */
export interface Workout { kind: string; label: string; blocks: Block[]; id?: WorkoutId | null }

/** Older ride summaries carried only a duration. Preserve the three original matches.
    In particular, a generic run of five-minute efforts does not establish its pacing or recovery. */
export function workoutId(w: Workout): WorkoutId | null {
  if (w.id !== undefined) return w.id && Object.hasOwn(LIBRARY, w.id) && LIBRARY[w.id].kind === w.kind ? w.id : null
  // Older imports could include a 16-minute effort in a 15-minute workout.
  if (w.kind === '15 min' && w.blocks.some(b => b.secs >= 930)) return null
  return w.kind === '30/15' ? '30/15' : w.kind === '8 min' ? '4 x 8' : w.kind === '15 min' ? '3 x 15' : null
}

function bouts(w: Float64Array, hr: ArrayLike<number>, low: number, r: Float64Array, shortest: number, longest: number): Bout[] {
  let end = NaN
  return runs(w.length, i => r[i]! >= low).filter(([a, b]) => b - a + 1 >= shortest && b - a + 1 <= longest).map(([a, b]) => {
    const beats = finite(Array.from({ length: b - a + 1 }, (_, i) => hr[a + i] ?? NaN)), gap = a - end; end = b + 1
    return { start: a, secs: b - a + 1, w: mean(w.subarray(a, b + 1)), hr: beats.length ? Math.max(...beats) : NaN, gap }
  })
}
const split = (b: Bout[], breaks: (gap: number) => boolean) => { let k = 0; return b.map(v => ({ ...v, run: Number.isNaN(v.gap) || breaks(v.gap) ? ++k : k })) }
const longest = <T extends { run: number }>(b: T[]) => [...groupBy(b, v => v.run).values()].reduce((a, v) => v.length > a.length ? v : a, [])
const even = (b: Bout[]) => Math.max(...b.map(v => v.w)) / Math.min(...b.map(v => v.w)) < 1.1
const spread = (x: number[]) => x.length < 2 ? 0 : sd(x) / mean(x)
const block = (b: Bout): Block => ({ start: b.start, secs: b.secs, w: b.w, hr: b.hr, reps: 1 })

/** Room for exactly one repeat of 30 s with its two rests. Rests between sets are longer. */
const MISSED = { least: 40, most: 80, secs: 30, share: 0.85 }
/** Puts back a single repeat that was a little too weak or too short to be found between two others: the best 30 s there, if it is clearly harder than the rests. */
function withWeak(w: Float64Array, hr: ArrayLike<number>, b: Bout[]): Bout[] {
  const usual = median(b.map(v => v.w))
  return b.flatMap((v, i) => {
    // One repeat that was started late. Workouts with longer rests throughout, such as 30 s on and 30 s off, are left as they are.
    if (v.gap > 25 && v.gap < MISSED.least && b[i - 1]!.gap <= 25) return [{ ...v, gap: 25 }]
    const last = b[i - 1]; if (!last || v.gap < MISSED.least || v.gap > MISSED.most) return [v]
    const from = last.start + last.secs; let start = -1, most = 0
    for (let k = from + 3; k + MISSED.secs + 3 <= v.start; k++) { const m = mean(w.subarray(k, k + MISSED.secs)); if (m > most) { most = m; start = k } }
    if (start < 0 || most < MISSED.share * usual) return [v]
    const beats = finite(Array.from({ length: MISSED.secs }, (_, j) => hr[start + j] ?? NaN))
    return [{ start, secs: MISSED.secs, w: most, hr: beats.length ? Math.max(...beats) : NaN, gap: Math.min(25, start - from) }, { ...v, gap: Math.min(25, v.start - start - MISSED.secs) }]
  })
}

/** The last repeats of a tired set are often too weak to be found. They belong to it, at the power they were ridden at, as long as they come on time and stand out from the rests. No set grows past the `most` repeats of the longest one. */
const TAIL = { early: 8, late: 35, secs: 30, share: 0.75, rest: 0.8 }
function withTail(w: Float64Array, hr: ArrayLike<number>, set: Bout[], most: number, before: number): Bout[] {
  const out = [...set], usual = mean(set.map(v => v.w))
  while (out.length < most) {
    const last = out.at(-1)!, from = last.start + last.secs; let start = -1, best = 0
    for (let k = from + TAIL.early; k <= from + TAIL.late && k + TAIL.secs <= before; k++) { const m = mean(w.subarray(k, k + TAIL.secs)); if (m > best) { best = m; start = k } }
    if (start < 0 || best < TAIL.share * usual || mean(w.subarray(from, start)) > TAIL.rest * best) break
    const beats = finite(Array.from({ length: TAIL.secs }, (_, j) => hr[start + j] ?? NaN))
    out.push({ start, secs: TAIL.secs, w: best, hr: beats.length ? Math.max(...beats) : NaN, gap: start - from })
  }
  return out
}

/** A recognized format has a comparable set of efforts, not just a similar average power.
    These timing tolerances are heuristics. Use start-to-start times because smoothing
    slightly shortens the efforts and lengthens the apparent rests. */
function fits(b: Bout[], id: WorkoutId, durationError: number, timingError: number, count = LIBRARY[id].blocks) {
  return b.length === count && b.every((v, i) => {
    if (Math.abs(v.secs - blockSeconds(id, i)) > durationError) return false
    if (!i) return true
    const rest = LIBRARY[id].sequence[i]!.before.reduce((s, [t]) => s + t, 0)
    return Math.abs(v.start - b[i - 1]!.start - blockSeconds(id, i - 1) - rest) <= timingError
  })
}
const identified = (id: WorkoutId, b: Bout[], label = LIBRARY[id].title): Workout => ({ id, kind: LIBRARY[id].kind, label, blocks: b.map(block) })

// A set's power averages only its efforts. The elapsed time includes the rests within the set.
function setBlock(g: Bout[]): Block {
  const start = g[0]!.start, last = g.at(-1)!, beats = finite(g.map(v => v.hr))
  return { start, secs: last.start + last.secs - start, reps: g.length, w: mean(g.map(v => v.w)), hr: beats.length ? Math.max(...beats) : NaN }
}

const sprintIds = (Object.keys(LIBRARY) as WorkoutId[]).filter(id => LIBRARY[id].sprint)
/** Sprints need second-by-second power. Require the full pattern, including breaks
    between sets. Never count just the first few in a longer series. */
function sprints(w: Float64Array, hr: ArrayLike<number>, ftp: number): Workout | null {
  const efforts = bouts(w, hr, 1.4 * ftp, w, 5, 34)
  if (efforts.length < 3) return null
  for (const id of sprintIds) {
    const { sequence, kind, title } = LIBRARY[id], phases = sequence[0]!.phases
    const reps = phases.filter(([, k]) => k === 'sprint').length
    if (efforts.length !== sequence.length * reps) continue
    const secs = phases[0]![0], rest = phases[1]?.[0] ?? 0
    if (efforts.some(v => Math.abs(v.secs - secs) > (secs === 6 ? 1 : 2))) continue
    const matches = efforts.every((v, i) => {
      if (!i) return true
      if (i % reps) return Math.abs(v.gap - rest) <= 15
      const pause = sequence[i / reps]!.before[0]![0]
      return Math.abs(v.gap - pause) <= (reps > 1 ? 40 : 20)
    })
    if (matches) return { id, kind, label: title, blocks: sequence.map((_, i) => setBlock(efforts.slice(i * reps, (i + 1) * reps))) }
  }
  return null
}

/** Check the shape inside each interval before assigning it to a target history.
    The samples nearest a change in power are left out of these comparisons. */
function pacing(w: Float64Array, b: Bout[], secs: 180 | 300) {
  const ratios = b.flatMap(v => {
    const power = (start: number, end: number) => mean(w.subarray(v.start + start + 8, v.start + end - 10))
    return secs === 180 ? [power(0, 60) / power(60, 180)] :
      [0, 90, 180].map(t => power(t, t + 30) / power(t + 30, t + 90))
  })
  if (ratios.every(x => Math.abs(x - 1) <= 0.05) && Math.abs(mean(ratios) - 1) <= 0.025) return 'steady'
  if (ratios.every(x => x >= (secs === 180 ? 1.07 : 1.12))) return 'surges'
  return null
}

function shortIntervals(b: Bout[]): Workout | null {
  const one = b.filter(v => v.secs >= 54 && v.secs <= 64)
  if (fits(one, 'minute', 6, 12) && spread(one.map(v => v.w)) <= 0.1) return identified('minute', one)
  // Riders may stop this one early. Four efforts, each shorter than the last, already set it apart. The last may be cut short.
  const last = b.length - 1
  if (b.length >= 4 && b.length <= LIBRARY.down.blocks && b[last]!.secs <= blockSeconds('down', last) + 5 &&
    fits([...b.slice(0, last), { ...b[last]!, secs: blockSeconds('down', last) }], 'down', 5, 6, b.length)) return identified('down', b, workoutTitle('down', b.length))
  return decreasingSets(b)
}
/** Two or three whole sets of the decreasing intervals. The last one may lack its final efforts. */
function decreasingSets(b: Bout[]): Workout | null {
  const each = LIBRARY.down.blocks, sets = Math.ceil(b.length / each); if (sets < 2 || sets > 3 || b.length < each * (sets - 1) + 4) return null
  const parts = Array.from({ length: sets }, (_, i) => b.slice(i * each, (i + 1) * each))
  if (!parts.every(x => fits(x, 'down', 5, 6, x.length)) || parts.some((x, i) => i > 0 && Math.abs(x[0]!.gap - 300) > 40)) return null
  const id = sets === 2 ? 'down2' : 'down3'
  return { id, kind: LIBRARY[id].kind, label: LIBRARY[id].title, blocks: parts.map(setBlock) }
}

// These patterns describe recorded efforts. They do not establish completion
// of a library workout or supply a target for the next session.
function minuteCycles(w: Float64Array, hr: ArrayLike<number>, smooth: Float64Array, ftp: number): Workout | null {
  // Outdoor efforts can dip below threshold for a second. Identify edges at
  // a lower cutoff, then require high mean power AND distinct recoveries.
  const peaks = bouts(w, hr, .95 * ftp, smooth, 16, 47)
  if (peaks.length < 8) return null
  const groups: Bout[][] = []
  for (const v of peaks) {
    if (v.w < 1.08 * ftp) continue
    const group = groups.at(-1), last = group?.at(-1)
    if (group && last && Math.abs(v.start - last.start - 60) <= 5 &&
        mean(w.subarray(last.start + last.secs, v.start)) < .75 * Math.min(last.w, v.w)) group.push(v)
    else groups.push([v])
  }
  for (const seconds of [40, 30, 20]) {
    const sets = groups.filter(g => g.length >= 4 && spread(g.map(v => v.w)) <= .12 &&
      Math.abs(median(g.map(v => v.secs)) - seconds) <= 3 &&
      g.filter(v => Math.abs(v.secs - seconds) <= 6).length >= .75 * g.length &&
      Math.abs(median(g.slice(1).map((v, i) => v.start - g[i]!.start)) - 60) <= 3)
    const kind = `${seconds}/${60 - seconds}`
    if (sets.length >= 2 && sets.some(g => g.length >= 5)) return { id: null, kind, label: `${kind}, ${sets.length} sets`, blocks: sets.map(setBlock) }
    if (sets.length === 1 && sets[0]!.length >= 8) return { id: null, kind: `${kind} repeats`, label: `${sets[0]!.length} × ${kind}`, blocks: sets[0]!.map(block) }
  }
  return null
}

// Only report bouts we observed. A regular series of short efforts can be
// useful for review even when the rider followed no specific prescription.
function shortRepeats(w: Float64Array, hr: ArrayLike<number>, brief: Bout[], smooth: Float64Array, ftp: number): Workout | null {
  const minute = brief.filter(v => v.secs >= 54 && v.secs <= 65 && v.w >= 1.08 * ftp)
  const fast = bouts(w, hr, 1.4 * ftp, smooth, 12, 19).filter(v => v.w >= 1.7 * ftp)
  for (const [kind, efforts, longestRest] of [['1 min', minute, 180], ['15 s', fast, 300]] as const) {
    if (efforts.length < 5) continue
    const groups: Bout[][] = []
    for (const v of efforts) {
      const group = groups.at(-1), last = group?.at(-1)
      const gap = last ? v.start - last.start - last.secs : NaN
      // A longer break can separate two sets even when it is short
      // enough to be a valid rest between isolated efforts.
      if (group && last && gap >= 30 && gap <= longestRest && (group.length < 3 || gap <= 2 * last.gap) &&
        mean(w.subarray(last.start + last.secs, v.start)) < .8 * ftp) group.push({ ...v, gap })
      else groups.push([v])
    }
    const sets = groups.filter(g => g.length >= 4 && spread(g.map(v => v.w)) <= .1 &&
      spread(g.slice(1).map(v => v.gap)) <= .12)
    if (sets.length >= 2 || sets[0] && sets[0].length >= 5) {
      const blocks = sets.flat().map(block)
      return { id: null, kind: `${kind} repeats`, label: `${blocks.length} × ${kind}`, blocks }
    }
  }
  return null
}

// Long, steady repeats can be well below threshold. Require reproducible
// duration, easy recoveries and even power to separate them from long rides.
function twenties(w: Float64Array, hr: ArrayLike<number>, ftp: number): Workout | null {
  if (w.length < 3 * 1150 + 2 * 90) return null
  const sustained = bouts(w, hr, .8 * ftp, rollingMean(w, 45, 'center'), 1150, 1230)
  const group = longest(split(sustained, gap => gap < 90 || gap > 600))
  if (group.length < 3 || !even(group) || spread(group.slice(1).map(v => v.gap)) > .18) return null
  if (group.some((v, i) => v.w < .85 * ftp ||
    i > 0 && mean(w.subarray(v.start - v.gap, v.start)) > .7 * ftp)) return null
  return { id: null, kind: '20 min', label: `${group.length} × 20 min`, blocks: group.map(block) }
}


/** `ftp` is the rider's threshold power before the ride. */
export function findWorkout(watts: ArrayLike<number>, hr: ArrayLike<number>, ftp: number): Workout | null {
  if (!(ftp > 0) || !Number.isFinite(ftp)) return null
  const w = Float64Array.from(watts, v => Number.isFinite(v) ? v : 0)

  // 30 s on, 15 s off: at least two sets of eight or more.
  const smooth = rollingMean(w, 5, 'center')
  const brief = bouts(w, hr, 1.02 * ftp, smooth, 20, 185)
  const short = brief.filter(v => v.secs <= 40).map((v, i, b) => ({
    ...v, gap: i ? v.start - b[i - 1]!.start - b[i - 1]!.secs : NaN
  }))
  if (short.length >= 16) {
    // A late effort is allowed, but a series with a different work/rest cycle is not a 30/15.
    // The centered 5 s average above typically trims 1 or 2 s from either end.
    const sets = [...groupBy(split(withWeak(w, hr, short), g => g > 25), v => v.run).values()].filter(v =>
      v.length >= 8 && Math.abs(median(v.slice(1).map((b, i) => b.start - v[i]!.start)) - 45) <= 3 &&
      Math.abs(median(v.map(b => b.secs)) - 28) <= 4)
    if (sets.length >= 2) return { id: '30/15', kind: '30/15', label: `30/15, ${sets.length} sets`, blocks: sets.map((found, i) => {
      return setBlock(withTail(w, hr, found, Math.max(...sets.map(x => x.length)), sets[i + 1]?.[0]!.start ?? w.length))
    }) }
  }
  const rapid = shortIntervals(brief) ?? sprints(w, hr, ftp)
  if (rapid) return rapid

  const smoothed = rollingMean(w, 15, 'center')
  const all = bouts(w, hr, 0.95 * ftp, smoothed, 60, 1800)
  // Preserve the original power and timing estimates on the two established formats.
  const eights = all.filter(v => v.secs >= 440 && v.secs <= 530)
  if (eights.length >= 2 && eights.length <= 4 && fits(eights, '4 x 8', 24, 20, eights.length) && even(eights)) {
    return identified('4 x 8', eights, `${eights.length} x 8 min`)
  }
  if (!(eights.length >= 3 && eights.length <= 5 && even(eights))) {
    const sustained = bouts(w, hr, 0.88 * ftp, smoothed, 280, 990)
    // The steady pace between surges can fall below the general 95% cutoff.
    const varied = sustained.filter(v => v.secs <= 320)
    if (fits(varied, 'vary', 20, 20) && even(varied) && pacing(w, varied, 300) === 'surges') return identified('vary', varied)
    const group = longest(split(sustained, g => g > 600 || g < 60))
    const n = group.length
    if (n >= 2 && n <= 4 && even(group)) {
      // A 16-minute effort loses a few seconds at either end after smoothing.
      // Its power should never contribute to a 15-minute target.
      if (group.every(v => v.secs >= 930 && v.secs <= 980)) return { kind: '16 min', label: `${n} x 16 min`, blocks: group.map(block) }
      if (n <= 3 && fits(group, '3 x 15', 30, 25, n)) return identified('3 x 15', group, `${n} x 15 min`)
      if (n >= 3 && group.every(v => v.secs >= 840 && v.secs <= 920)) return { id: null, kind: '15 min', label: `${n} x 15 min`, blocks: group.map(block) }
      for (const id of ['two', 'three', 'twelve', 'long'] as const) if (fits(group, id, 25, 20)) return identified(id, group)
    }
  }
  // Anything else: the longest run of hard efforts of like length and power, with regular rests.
  let best: Bout[] = []
  all.forEach((first, i) => {
    const k = [first]
    for (let j = i + 1; j < all.length && all[j]!.gap <= 600 && Math.abs(all[j]!.secs / median(k.map(v => v.secs)) - 1) <= 0.15; j++) k.push(all[j]!)
    if (k.length > best.length) best = k
  })
  const other = () => minuteCycles(w, hr, smooth, ftp) ?? shortRepeats(w, hr, brief, smooth, ftp) ?? twenties(w, hr, ftp)
  if (all.length < 3) return other()
  const length = median(best.map(v => v.secs)), rests = best.slice(1).map(v => v.gap), rest = median(rests)
  if (best.length < (length >= 290 ? 3 : 4) || spread(best.map(v => v.w)) > 0.08 || mean(rests.map(g => Math.abs(g / rest - 1) <= 0.3 ? 1 : 0)) < 0.6) return other()
  if (fits(best, 'even', 16, 18)) {
    const shape = pacing(w, best, 180)
    if (shape) return identified(shape === 'surges' ? 'fast' : 'even', best)
  }
  if (fits(best, 'four', 18, 15)) return identified('four', best)
  if (fits(best, 'five', 20, 20) || fits(best, 'fixed', 20, 20)) {
    const shape = pacing(w, best, 300)
    if (best.length === LIBRARY.fixed.blocks && shape) return identified(shape === 'surges' ? 'vary' : 'fixed', best)
    if (best.length === LIBRARY.five.blocks && shape === 'steady') return identified('five', best, '5 x 5 min')
  }
  const minutes = roundEven(length / 30) / 2
  return { id: null, kind: `${minutes} min`, label: `${best.length} x ${minutes} min`, blocks: best.map(block) }
}

/** How far power fell from the first block to the last, in percent. */
export const fade = (w: Workout) => 100 * (1 - w.blocks.at(-1)!.w / w.blocks[0]!.w)
export const workoutPower = (w: Workout) => mean(w.blocks.map(b => b.w))
