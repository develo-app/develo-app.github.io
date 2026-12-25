import { fastest, fastestOf, type Road } from './state.ts'

export type Time = Road['times'][number]
export const key = (t: Time) => t.id

/** Older links used the latest attempt at the time they were made. All original starts remain valid. */
export function resolveRoad(roads: readonly Road[], id: string) {
  return roads.find(r => r.id === id) ?? roads.find(r => r.times.some(t => key(t) === id))
    ?? roads.find(r => r.times.some(t => `${t.ride.id}-${t.climb.start}` === id)) ?? roads.find(r => r.also?.includes(id)) ?? around(roads, id)
}

/** The longest climb that goes on at that moment of the same ride. A link can be from before two parts became one climb. */
function around(roads: readonly Road[], id: string) {
  const [, ride, at] = /^(.*)-(\d+)$/.exec(id) ?? [], second = Number(at); if (!ride) return
  return roads.filter(r => r.times.some(t => t.ride.id === ride && t.climb.start - 30 <= second && t.climb.end >= second)).sort((a, b) => b.climb.meters - a.climb.meters)[0]
}

/** Keep each selected attempt that still exists on this road. A plain link opens best against latest. */
export function resolvePair(r: Road, a?: string, b?: string): { a: Time; b: Time | undefined } {
  const first = r.times.find(t => key(t) === a), second = r.times.find(t => key(t) === b)
  const other = (t: Time) => fastestOf(r.times.filter(v => v !== t))
  if (first) return { a: first, b: second && second !== first ? second : other(first) }
  if (second && r.times.length > 1) return { a: other(second)!, b: second }
  const best = fastest(r), latest = r.times[0]!
  return { a: best, b: latest === best ? other(best) : latest }
}

export function climbLink(r: Road, a?: Time, b?: Time): string {
  const path = `#/climb/${encodeURIComponent(r.id)}`
  if (!a || r.times.length < 2) return path
  const pair = resolvePair(r, key(a), b && key(b))
  return `${path}/${encodeURIComponent(key(pair.a))}/${encodeURIComponent(key(pair.b!))}`
}
