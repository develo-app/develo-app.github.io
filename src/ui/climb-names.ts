// What to call a climb that has no name of its own.
import { day } from '../words.ts'
import { distance, height } from './format.ts'
import type { Road } from './state.ts'

const length = (r: Road) => distance(r.climb.meters)

/** A ride's name as a place: without words such as "Road Cycling" at the end, and nothing when only a time of day is left. */
function placeIn(name: string) {
  const v = name.trim().replace(/\s+((road|gravel|mountain|mountain bike|virtual|outdoor|bike)\s+)?(cycling|biking|riding|ride)$/i, '')
  return /^((early|late)\s+)?(morning|lunch|midday|afternoon|evening|night|road|gravel|mountain|virtual|outdoor)?$/i.test(v) || /^(cycling|biking|riding|ride)$/i.test(v) ? '' : v
}

/** What to call each climb. Without a name, it is known by its place, its height, and, outdoors, the month. Whatever is still shared gets one more detail, so no two climbs have the same title. */
export function titlesOf(roads: readonly Road[]): Map<Road, string> {
  const first = (r: Road) => r.times.at(-1)!.ride, month = (r: Road) => new Date(`${first(r).date}T00:00:00Z`).toLocaleDateString('en-US', { month: 'long', year: 'numeric', timeZone: 'UTC' }), out = new Map<Road, string>()
  for (const r of roads) out.set(r, r.named ? r.name : r.part ? `${r.name}, ${height(r.climb.gain)}` : r.indoor ? `${r.where === 'Indoors' ? 'Indoor climb' : r.where}, ${height(r.climb.gain)}` : `${placeIn(first(r).name) || 'Outdoor climb'}, ${height(r.climb.gain)}, ${month(r)}`)
  for (const more of [(r: Road) => r.named ? height(r.climb.gain) : '', length, (r: Road) => day(first(r).date, true), () => '']) {
    const same = new Map<string, Road[]>(); for (const [r, v] of out) same.set(v, [...same.get(v) ?? [], r])
    for (const [v, all] of same) if (all.length > 1) all.forEach((r, i) => { const extra = more(r); out.set(r, extra ? `${v}, ${extra}` : more === length || r.named ? v : i ? `${v}, number ${i + 1}` : v) })
  }
  return out
}
