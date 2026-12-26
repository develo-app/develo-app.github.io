// Reads the road in a GPX or TCX file, with or without times. A planned route has none, so it is not a ride.
import { scan } from './xml.ts'

export const MOST_BYTES = 40e6
export interface RouteFile { name: string; points: [lat: number, lng: number, up: number][] }
const NAMES: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" }
/** Null when the file holds no road. The longest track or route is taken when there are several. */
export function readRoute(text: string): RouteFile | null {
  let title = '', now: RouteFile | null = null, point: Partial<Record<'lat' | 'lng' | 'up', number>> | null = null; const all: RouteFile[] = [], number = (tag: string, name: string) => { const v = new RegExp(`\\s${name}\\s*=\\s*["']([^"']*)["']`, 'i').exec(tag)?.[1]; return v ? Number(v) : NaN }
  const plain = (s: string) => s.replace(/&(\w+);/g, (m, k) => NAMES[k] ?? m).replace(/\s+/g, ' ').trim().slice(0, 80)
  scan(text, {
    open(name, tag) {
      if (name === 'trk' || name === 'rte' || name === 'course' || name === 'activity') all.push(now = { name: '', points: [] })
      else if (name === 'trkpt' || name === 'rtept') point = { lat: number(tag, 'lat'), lng: number(tag, 'lon') }
      else if (name === 'trackpoint') point = {}
    },
    close(name, value) {
      if (point) {
        if (name === 'ele' || name === 'altitudemeters') point.up = Number(value); else if (name === 'latitudedegrees') point.lat = Number(value); else if (name === 'longitudedegrees') point.lng = Number(value)
        else if (name === 'trkpt' || name === 'rtept' || name === 'trackpoint') { if (now && Number.isFinite(point.lat) && Number.isFinite(point.lng)) now.points.push([point.lat!, point.lng!, point.up ?? NaN]); point = null }
      } else if (name === 'name') { if (now && !now.points.length && !now.name) now.name = plain(value); else if (!now) title ||= plain(value) }
    },
  })
  const best = all.reduce<RouteFile | null>((a, r) => !a || r.points.length > a.points.length ? r : a, null); return best?.points.length ? { name: best.name || title, points: best.points } : null
}
