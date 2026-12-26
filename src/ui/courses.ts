// The rider's own courses and what Develo guessed for them, kept in this browser.
import type { Course } from '../calc/course.ts'

export const COURSES = 'develo.courses'
type Row = [lat: number, lng: number, up: number]
export interface OwnCourse { id: string; name: string; /** Meters along the road, before points were left out. */ meters: number; road: Row[] }
/** What Develo said before the rider had been there, by rider and course. */
export interface Said { rider: string; course: string; on: string; secs: number }
export interface KeptCourses { own: OwnCourse[]; said: Said[] }
const MOST = { own: 8, said: 80, points: 900 }
const text = (v: unknown, most: number) => typeof v === 'string' ? v.trim().slice(0, most) : ''
export function cleanCourses(v: any): KeptCourses {
  const own = (Array.isArray(v?.own) ? v.own : []).flatMap((c: any): OwnCourse[] => { const id = text(c?.id, 40), road = (Array.isArray(c?.road) ? c.road : []).filter((p: any) => Array.isArray(p) && p.length === 3 && p.every(Number.isFinite) && Math.abs(p[0]) <= 85 && Math.abs(p[1]) <= 180).slice(0, MOST.points); return /^my-[a-z0-9]+$/.test(id) && road.length >= 10 && c.meters >= 500 && c.meters <= 7e5 ? [{ id, name: text(c.name, 80) || 'My route', meters: Math.round(c.meters), road }] : [] }).slice(0, MOST.own)
  const said = (Array.isArray(v?.said) ? v.said : []).filter((s: any) => text(s?.rider, 80) && text(s?.course, 40) && /^\d{4}-\d\d-\d\d$/.test(s.on) && s.secs > 0 && s.secs < 4e5).map((s: any): Said => ({ rider: s.rider, course: s.course, on: s.on, secs: Math.round(s.secs) })).slice(-MOST.said); return { own, said }
}
const read = (): KeptCourses => { try { return cleanCourses(JSON.parse(localStorage.getItem(COURSES) ?? 'null')) } catch { return cleanCourses(null) } }
const save = (v: KeptCourses) => { try { localStorage.setItem(COURSES, JSON.stringify(v)); return true } catch { return false } }
export const ownCourses = () => read().own
/** Keeps the course with fewer points. The address of a course does not say anything about where it is. */
export function addCourse(c: Course): OwnCourse | null {
  const v = read(), n = Math.min(MOST.points - 1, c.meters.length - 1), road = Array.from({ length: n + 1 }, (_, k): Row => { const i = Math.round(k / n * (c.meters.length - 1)); return [+c.lat[i]!.toFixed(5), +c.lng[i]!.toFixed(5), +c.up[i]!.toFixed(1)] })
  const made = { id: `my-${Date.now().toString(36)}`, name: c.name, meters: Math.round(c.meters.at(-1)!), road }; return save({ ...v, own: [made, ...v.own].slice(0, MOST.own) }) ? made : null
}
export const removeCourse = (id: string) => { const v = read(); save({ own: v.own.filter(c => c.id !== id), said: v.said.filter(s => s.course !== id) }) }
/** The first guess stays, so that it can be compared with the ride later. */
export function firstGuess(rider: string, course: string, on: string, secs: number): Said {
  const v = read(), had = v.said.find(s => s.rider === rider && s.course === course); if (had) return had
  const said = { rider, course, on, secs: Math.round(secs) }; save({ ...v, said: [...v.said, said].slice(-MOST.said) }); return said
}
