// The numbers behind the two pictures on the welcome page. They come ready with the page for about a year ahead, so the
// pictures are there at once. check/make_welcome.ts makes them, and a test compares them with the rides.
import { RULE, RULE_LONG, weekOf } from '../calc/answer.ts'
import type { Climb, Point } from '../calc/climbs.ts'
import type { Comparison, Result } from '../calc/evaluate.ts'
import { climbLink } from './climb-links.ts'
import { clearest } from './now-summary.ts'
import { fastest, type Loaded } from './state.ts'

/** Power in hundredths of a watt for each week from `first`, or 0 for a week that does not count. */
export interface FitnessPicture { hr: number; id: Comparison['id']; now: number; verdict: Comparison['answer']['verdict']; change: number; first: number; power: number[] }
export interface RoadPicture { name: string; meters: number; gain: number; heights: number[]; path: Point[] }
/** `road` is a place in the list of roads. */
export interface ClimbPicture { link: string; secs: number; date: string; times: number; road: number }
/** One entry a week from `week` on. The climb can change within a week, after its Tuesday, so there are two for each week. */
export interface Shipped { rider: string; week: number; roads: RoadPicture[]; weeks: { fitness: FitnessPicture; climbs: [ClimbPicture, ClimbPicture] }[] }

export function fitnessPicture(r: Result): FitnessPicture {
  const c = clearest(r), good = r.weeks.filter(w => w.status === 'ok'), first = Math.min(...good.map(w => w.week)), power = Array.from({ length: Math.max(...good.map(w => w.week)) - first + 1 }, () => 0)
  for (const w of good) power[w.week - first] = Math.round(w.power * 100)
  return { hr: r.hrRef, id: c.id, now: c.answer.now, verdict: c.answer.verdict, change: Math.round(c.answer.change), first, power }
}
/** The part of a result that the headline and the picture of the weeks read. */
export function resultOf(f: FitnessPicture): Result {
  const c: Comparison = { id: f.id, rule: f.id === 'year' ? RULE : RULE_LONG, rides: [], answer: { now: f.now, nRecent: NaN, nBase: NaN, change: f.change, half: NaN, likely: NaN, verdict: f.verdict } }
  return { hrRef: f.hr, weeks: f.power.flatMap((v, i) => v ? [{ week: f.first + i, status: 'ok', power: v / 100 } as Result['weeks'][number]] : []), comparisons: [c], nextLook: NaN } as unknown as Result
}

/** The road with the most climbing that was ridden more than once. */
export function climbPicture({ roads }: Loaded): { road: RoadPicture; climb: Omit<ClimbPicture, 'road'> } | null {
  const r = roads.filter(v => v.times.length > 1).sort((a, b) => b.climb.gain - a.climb.gain)[0]; if (!r) return null
  const best = fastest(r), d = r.climb.detail!
  return { road: { name: r.name, meters: r.climb.meters, gain: r.climb.gain, heights: d.meters, path: d.path }, climb: { link: climbLink(r), secs: best.climb.secs, date: best.ride.date, times: r.times.length } }
}
export const climbOf = (r: RoadPicture) => ({ meters: r.meters, gain: r.gain, detail: { meters: r.heights, path: r.path } }) as unknown as Climb

/** The pictures for one day, or null when that day is not covered. */
export function shippedFor(all: Shipped, today: string) {
  const w = all.weeks[weekOf(today) - all.week]; if (!w) return null
  const climb = w.climbs[['Mon', 'Tue'].includes(new Date(today + 'T00:00:00Z').toUTCString().slice(0, 3)) ? 0 : 1]
  return { fitness: w.fitness, climb, road: all.roads[climb.road]! }
}
