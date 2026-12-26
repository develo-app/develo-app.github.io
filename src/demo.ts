// Made-up riders, second by second, so the demo runs the same calculations as a real account.
import { weekOf, mondayOf } from './calc/answer.ts'
import type { Ride } from './calc/evaluate.ts'
import { alongLoop, hasLoops } from './demo-roads.ts'

export interface Rider { id: string; label: string; about: string; ftp: number; weeks: number; change: number; perWeek: number; seed: number }
/** The fixed date the tests use. The page gives the visitor's own date instead. */
export const TODAY = '2026-12-16'
/** The date on this device's calendar. */
export const localDate = (now = new Date()) => [now.getFullYear(), now.getMonth() + 1, now.getDate()].map(v => String(v).padStart(2, '0')).join('-')
export const RIDERS: Rider[] = [
  { id: 'improving', label: 'Getting fitter', about: 'This rider has been out about four times a week for over two years, and their fitness has gone up in the last five months.', ftp: 230, weeks: 130, change: 22, perWeek: 4, seed: 11 },
  { id: 'steady', label: 'Holding steady', about: 'This rider goes out four or five times a week and has kept the same routine for over a year.', ftp: 255, weeks: 66, change: 0, perWeek: 5, seed: 3 },
  { id: 'new', label: 'Just starting', about: 'This rider bought a power meter ten weeks ago.', ftp: 190, weeks: 10, change: 5, perWeek: 3, seed: 5 },
]

// mulberry32: small, and gives the same rides on every device.
function random(seed: number, week = 0) {
  let a = (seed * 7919 + week * 104729 + 1) | 0
  const u = () => { a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296 }
  return { u, n: () => Math.sqrt(-2 * Math.log(1 - u())) * Math.cos(2 * Math.PI * u()), int: (lo: number, hi: number) => lo + Math.floor(u() * (hi - lo + 1)) }
}

type Kind = 'trainer' | 'outdoors' | 'micro' | 'eights' | 'fifteens' | 'climb' | 'race' | 'errand' | 'noStrap'
const NAMES: Record<Kind, string[]> = {
  trainer: ['Easy trainer ride', 'Steady hour indoors', 'Trainer and a podcast'], outdoors: ['River loop', 'Lake loop', 'Out and back'],
  micro: ['30/15s'], eights: ['4 x 8 minutes'], fifteens: ['3 x 15 minutes'], climb: ['Long climb indoors'], race: ['Tuesday night race'], errand: ['Coffee run', 'Ride to work'], noStrap: ['Easy ride, forgot the strap'],
}
/** Parts of a workout as seconds and share of threshold. */
const WORKOUTS: Partial<Record<Kind, [number, number][]>> = {
  micro: [0, 1, 2].flatMap(() => [...Array.from({ length: 13 }, () => [[30, 1.18], [15, 0.55]] as [number, number][]).flat(), [180, 0.5] as [number, number]]),
  eights: Array.from({ length: 4 }, () => [[480, 1.04], [120, 0.5]] as [number, number][]).flat(), fifteens: Array.from({ length: 3 }, () => [[900, 0.94], [240, 0.5]] as [number, number][]).flat(),
}
const rise = (x: number) => 1 / (1 + Math.exp(-x))
/** Elevation in meters by distance. The indoor climb is the same road every time. */
const ROADS: Partial<Record<string, (d: number) => number>> = {
  'River loop': d => 230 + 55 * (rise((d - 6000) / 300) - rise((d - 11000) / 500)) + 40 * (rise((d - 19000) / 220) - rise((d - 24000) / 500)) + 4 * Math.sin(d / 800),
  'Lake loop': d => 260 + 6 * Math.sin(d / 1100) + 4 * Math.sin(d / 430), 'Out and back': d => 240 + 70 * (rise((d - 12000) / 420) - rise((d - 17000) / 420)) + 5 * Math.sin(d / 900),
  'Long climb indoors': d => 40 + Math.max(0, Math.min(d, 13000) - 4000) * 0.055 + (d > 4000 ? 12 * Math.sin((Math.min(d, 13000) - 4000) / 1400) : 0),
  'Tuesday night race': d => 60 + 45 * [5000, 13000, 21000, 29000].reduce((s, k) => s + rise((d - k) / 160) - rise((d - k - 2600) / 300), 0),
}
/** How much of the rise is there, from 0 to 1: flat until 22 weeks ago, then a steady rise for 14 weeks. */
export const progressOf = (p: Rider, back: number) => p.weeks > 30 ? Math.min(1, Math.max(0, (22 - back) / 14)) : 1 - back / p.weeks

/**
 * A rider's rides, a week at a time, oldest first. The last week is that of `today`, with only the days before it.
 * The weeks up to TODAY share one run of random numbers, and each later week has its own. A week is therefore the same
 * whenever the visitor comes, and a ride that is still in the list keeps its date, name, and road.
 * With `mine`, only those weeks are given, so that several workers can share the rides.
 */
export function* demoWeeks(p: Rider, today: string, mine = (_week: number) => true): Generator<Ride[]> {
  const last = weekOf(today), first = last - p.weeks, own = weekOf(TODAY), run = random(p.seed); let hard = 0
  // The run starts with the first week it was made for, even when that week is no longer in the list.
  for (let week = first < own ? Math.min(first, own - p.weeks) : first; week <= last; week++) {
    if (week >= own && !mine(week)) continue
    const g = week < own ? run : random(p.seed, week), rides: Ride[] = []
    const back = last - week, monday = Date.parse(mondayOf(week) + 'T00:00:00Z'), season = 15 - 13 * Math.cos(2 * Math.PI * new Date(monday).getUTCMonth() / 12)
    const progress = progressOf(p, back), /* watts at 135 bpm */ fitness = p.ftp * 0.68 + p.change * progress + g.n() * 1.5, ftp = p.ftp + p.change * progress
    const days = [1, 2, 3, 5, 6, 0, 4].slice(0, p.perWeek).filter(() => g.u() > 0.08).sort()
    for (const day of days) {
      const date = new Date(monday + day * 864e5).toISOString().slice(0, 10)
      // The days just before TODAY had no rides when the tests were written.
      if (date >= today || week === own && date < TODAY) continue
      const r = g.u(), winter = season < 8, kind: Kind = day === 1 ? (r < 0.75 ? (['eights', 'micro', 'fifteens', 'eights', 'race', 'climb'] as const)[(week < own ? hard++ : week) % 6]! : 'trainer') : r < 0.1 ? 'errand' : r < 0.13 ? 'noStrap' : (winter ? r < 0.8 : r < 0.35) ? 'trainer' : 'outdoors'
      const name = NAMES[kind][g.int(0, NAMES[kind].length - 1)]!, indoor = kind !== 'outdoors' && kind !== 'errand', minutes = kind === 'errand' ? g.int(12, 15) : kind === 'outdoors' ? g.int(65, 110) : kind === 'climb' ? 70 : kind === 'fifteens' ? 80 : g.int(62, 72)
      const temp = indoor ? 20 : Math.round(season + g.n() * 4), n = minutes * 60, watts = new Float64Array(n), hr = new Float64Array(n), cadence = new Float64Array(n), meters = new Float64Array(n), altitude = new Float64Array(n), lat = new Float64Array(n), lng = new Float64Array(n), origin = 10 + Object.keys(ROADS).indexOf(name)
      const perBpm = p.ftp / 85, offset = g.n() * 1.6, noise = kind === 'outdoors' ? 0.16 : kind === 'race' ? 0.22 : 0.03, road = ROADS[name], plan = WORKOUTS[kind], form = 1 + 0.012 * g.n(), climbing = 0.8 + 0.03 * g.n()
      let goal = 0, until = 0, h = 92, coast = 0, part = 0, d = 0, north = 0, east = 0
      for (let i = 0; i < n; i++) {
        const alt = road ? road(d) : NaN, grade = road ? (road(d + 20) - alt) / 20 : 0
        if (i >= until) {
          if (i < 600) { goal = ftp * 0.48; until = 600 }
          else if (plan && part < plan.length) { const [secs, share] = plan[part++]!; goal = ftp * share * (share > 0.8 ? form * (1 - 0.0006 * part) : 1); until = i + secs }
          else if (kind === 'race') { goal = ftp * (0.75 + 0.3 * g.u()); until = i + g.int(40, 160) }
          else { goal = ftp * (0.5 + 0.3 * g.u()); until = i + 60 * g.int(6, 13) }
        }
        if (kind === 'outdoors' && coast <= 0 && g.u() < 0.0012) coast = g.int(5, 25)
        const push = kind === 'climb' && grade > 0.02 ? ftp * climbing : kind === 'race' && grade > 0.03 ? ftp * 1.25 : goal
        const w = coast-- > 0 ? 0 : Math.max(0, push * (1 + noise * g.n())), heat = indoor ? 1.5 : 0.35 * (temp - 18), target = 135 + (w - fitness) / perBpm + heat + offset + i / 3600 * 1.5
        h += (target - h) / (kind === 'micro' || kind === 'race' ? 60 : 45)
        watts[i] = Math.round(w); cadence[i] = w ? Math.round(86 + 3 * g.n()) : 0; hr[i] = kind === 'noStrap' ? NaN : Math.round(Math.min(h, 186) + 0.5 * g.n())
        const was = d
        d += Math.min(15, Math.max(2, grade > 0.005 ? push * 0.96 / (84 * 9.81 * (grade + 0.005) + 12) : 8.5 - 60 * grade)); meters[i] = d; altitude[i] = Math.round((road ? alt : NaN) * 10) / 10
        // Indoors, a made-up winding road: the direction depends only on the distance, so it is the same every time.
        const turn = 1.3 * Math.sin(d / 900) + 0.9 * Math.sin(d / 370) + d / 9000; north += (d - was) * Math.cos(turn); east += (d - was) * Math.sin(turn); lat[i] = road ? origin + north / 111195 : NaN; lng[i] = road ? 10 + east / 111195 : NaN
      }
      // Outdoors, the rides are loops on the roads around one town.
      if (hasLoops(name)) { const at = alongLoop(name, meters); for (let i = 0; i < n; i++) { lat[i] = 10 + at.north[i]! / 111195; lng[i] = 10 + at.east[i]! / 111195 / Math.cos(10 * Math.PI / 180) } }
      rides.push({ id: `${p.id}-${date}`, date, start: `${date}T17:30:00`, name, indoor, minutes, race: kind === 'race', ftp, stream: { watts, hr, cadence, temp: new Float64Array(n).fill(temp), meters, altitude, lat, lng } })
    }
    if (week >= first && mine(week)) yield rides
  }
}
/** The FTP that goes with the newest rides. The one in `RIDERS` is from before the rise. */
export const ftpNow = (p: Rider) => p.ftp + p.change
export const demoRides = (p: Rider, today = TODAY): Ride[] => [...demoWeeks(p, today)].flat()

/** Names for the climbs on the made-up roads. */
export function demoClimbName(ride: string, gain: number): string | null {
  return ride === 'Long climb indoors' ? 'Summit Road' : ride === 'Out and back' ? 'Quarry Hill' : ride === 'River loop' ? (gain > 47 ? 'Mill Hill' : 'Tower Hill') : ride === 'Tuesday night race' ? 'Finish Line Hill' : null
}
