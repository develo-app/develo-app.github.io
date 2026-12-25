// Intervals.icu links a ride to the planned workout of that day, and then gives the ride the name of the workout and adds its tags
// (forum.intervals.icu/t/4951 and /t/42807). The rider may have ridden something else. For a linked ride, the recording decides.
import { findAsked } from './asked.ts'
import type { RideSummary } from './evaluate.ts'
import type { Facts } from './facts.ts'
import { LIBRARY, type WorkoutId } from './library.ts'
import { median } from './stats.ts'

/** What a name or tag says was ridden. `any` is an interval workout without its format, which the recording can never rule out: real
    interval days have failed every simple test of their power. */
type Named = { short: string } | { secs: number; times: number } | 'any'
/** Null when no interval workout is named, or one that the power cannot settle: sprints are too short, and sweet spot looks like steady riding. */
export function namedIn(text: string): Named | null {
  if (/sprint|sweet.?spot|\bsst\b/i.test(text)) return null
  const short = /\b(30|40|20)\s?[/-]\s?(15|30|20|40)(?:\s?'?s)?\b/i.exec(text); if (short && ['30/15', '30/30', '40/20', '20/40'].includes(`${short[1]}/${short[2]}`)) return { short: `${short[1]}/${short[2]}` }
  const long = /\b(\d{1,2})\s?[x×]\s?(\d{1,3})(?!\d)\s?(s\b|sec)?/i.exec(text), secs = long ? Number(long[2]) * (long[3] ? 1 : 60) : 0
  if (long && Number(long[1]) > 1 && secs >= 60 && secs <= 3600) return { secs, times: Number(long[1]) }
  return /\bintervals?\b|vo.?2|\bthreshold\b/i.test(text) ? 'any' : null
}
/** Judgments: how far the length of the efforts may be from the name, and the least share of the named power, or of FTP, that leaves the name standing. */
const NEAR = 0.25, LEAST = 0.85
const libraryId = (n: Exclude<Named, 'any'>): WorkoutId | null => 'short' in n ? n.short === '30/15' ? '30/15' : null : (Object.keys(LIBRARY) as WorkoutId[]).find(id => LIBRARY[id].kind === `${n.secs / 60} min` && !LIBRARY[id].sprint) ?? null

/** Whether the recording speaks against the named workout. When it cannot be told, the name stands. */
export function contradicts(f: Facts, n: Named, ftp: number, watts: number | null): boolean {
  if (n === 'any') return false
  const w = f.workout
  if (w && ('short' in n ? w.kind === n.short : Math.abs(median(w.blocks.map(b => b.secs)) / n.secs - 1) <= NEAR)) return false
  const id = libraryId(n); if (id && f.trace.fine) return !findAsked(f, { workout: id, watts, blocks: 'times' in n ? Math.min(n.times, LIBRARY[id].blocks) : LIBRARY[id].blocks }, ftp)
  if (w) return true
  const secs = 'short' in n ? 300 : n.secs, best = f.efforts.filter(e => e.secs <= secs && e.secs >= 60).at(-1), target = watts ?? ftp
  return !!best && best.watts < LEAST * target * ('short' in n ? 0.8 : 1)
}

const partOfDay = (start: string) => { const h = Number(start.slice(11, 13)); return h >= 5 && h < 12 ? 'Morning' : h >= 12 && h < 17 ? 'Afternoon' : h >= 17 && h < 22 ? 'Evening' : 'Night' }
/** The name of a ride that has none of its own. */
export const usualName = (start: string, indoor: boolean, zwift = false) => `${partOfDay(start)} ${zwift ? 'Zwift ride' : indoor ? 'indoor ride' : 'ride'}`

/** The ride without the name and tag of a planned workout that its recording does not show. `notRidden` keeps that name. */
export function asRidden(r: RideSummary): RideSummary {
  if (!r.planned || !r.facts || r.race || r.commute || !(r.ftp > 0)) return r
  const name = namedIn(r.name), tag = r.intervalTag ? namedIn(r.intervalTag) : null, watts = Number(/\b(\d{2,3})\s?W\b/i.exec(r.name)?.[1]) || null
  const wrongName = !!name && contradicts(r.facts, name, r.ftp, watts), wrongTag = !!tag && (tag === 'any' && name ? wrongName : contradicts(r.facts, tag, r.ftp, watts))
  if (!wrongName && !wrongTag) return r
  return { ...r, ...(wrongName ? { name: usualName(r.start ?? `${r.date}T12`, r.indoor) } : {}), ...(wrongTag ? { intervalTag: undefined } : {}), notRidden: wrongName ? r.name : r.intervalTag }
}
