// What the kept tracks say together: which rides went the same way, and which roads a ride was the first on.
import type { RideSummary } from './evaluate.ts'
import type { Point } from './climbs.ts'
import { FINE as SECONDS } from './lines.ts'
import { feetIndex, PASS, passesOver, wayOf, type Way } from './track.ts'

export const trackOf = (r: RideSummary) => (r.facts ?? r.basics)?.trace.track
export const wayOfRide = (r: RideSummary): Way | null => { const t = r.indoor ? undefined : trackOf(r); return t ? wayOf(t) : null }
/** Seconds of riding, without stops. A café stop does not make a loop slower. */
export const movingOf = (r: RideSummary) => (r.facts ?? r.basics)?.secs ?? r.minutes * 60

const DEGREE = 111195
export const SAME = {
  /** Places compared along the ride. */ places: 48, /** Meters between the two rides at a place. */ near: 160, /** How many of the places have to agree. */ share: 0.88
  /** Lengths may differ by this share, so that the times can be compared. */, length: 0.04, /** Meters between the starts. */ start: 600, /** Where along the other ride a place may lie, as a share of its length. */ drift: 0.05, /** Shorter rides are left out, in meters. */ least: 5000
}
interface Line { ride: RideSummary; meters: number; lat: Float64Array; lng: Float64Array; k: number }
const FINE = 4   // the other ride is looked at in steps this much smaller
function lineOf(ride: RideSummary): Line | null {
  const w = wayOfRide(ride); if (!w) return null
  const meters = w.far.at(-1) ?? 0, n = SAME.places * FINE, lat = new Float64Array(n + 1), lng = new Float64Array(n + 1); if (!(meters >= SAME.least)) return null
  let i = 0; for (let j = 0; j <= n; j++) {
    const at = meters * j / n; while (i < w.far.length - 1 && (w.far[i]! < at || Number.isNaN(w.lat[i]!))) i++
    lat[j] = w.lat[i]!; lng[j] = w.lng[i]!; if (Number.isNaN(lat[j]!)) { lat[j] = lat[j - 1]!; lng[j] = lng[j - 1]! }
  }
  return { ride, meters, lat, lng, k: Math.cos(lat[0]! * Math.PI / 180) }
}
const gap = (a: Line, i: number, b: Line, j: number) => Math.hypot(a.lat[i]! - b.lat[j]!, (a.lng[i]! - b.lng[j]!) * a.k) * DEGREE
/** Whether two rides follow the same roads in the same direction from about the same start. */
function together(a: Line, b: Line): boolean {
  if (Math.abs(a.meters / b.meters - 1) > SAME.length || gap(a, 0, b, 0) > SAME.start) return false
  const n = SAME.places * FINE, reach = Math.round(SAME.drift * n), most = Math.floor((1 - SAME.share) * (SAME.places + 1)); let missed = 0
  for (let i = 0; i <= n; i += FINE) {
    let near = false; for (let j = Math.max(0, i - reach); j <= Math.min(n, i + reach) && !near; j++) near = gap(a, i, b, j) <= SAME.near
    if (!near && ++missed > most) return false
  }
  return true
}
/** Whether a ride went over the whole of a road from its start to its end, at any point of the ride, and the seconds of riding it took. */
export function timeOver(r: RideSummary, lat: readonly number[], lng: readonly number[], meters: number): number | null {
  const w = wayOfRide(r); if (!w || (w.far.at(-1) ?? 0) < meters * PASS.short) return null
  const n = Math.min(60, Math.max(PASS.checks, Math.round(meters / 200))), places = Array.from({ length: n + 1 }, (_, k): Point => { const i = Math.round(k / n * (lat.length - 1)); return [lat[i]!, lng[i]!] }), near = feetIndex([places[0]!])(w).get(0); if (!near) return null
  const secs = passesOver(w, places, meters, near).map(p => (p.at.at(-1)! - p.at[0]!) * SECONDS); return secs.length ? Math.min(...secs) : null
}
/** Rides that went the same way, newest first. Every one of them agrees with the first ride of the group, so a route does not slowly turn into another. */
export interface Route { rides: RideSummary[]; meters: number }
export function repeatedRoutes(rides: readonly RideSummary[]): Route[] {
  const groups: { first: Line; lines: Line[] }[] = []
  for (const r of [...rides].sort((a, b) => (a.start ?? a.date).localeCompare(b.start ?? b.date))) {
    const line = lineOf(r); if (!line) continue
    const had = groups.find(g => together(line, g.first) && together(g.first, line)); if (had) had.lines.push(line); else groups.push({ first: line, lines: [line] })
  }
  return groups.filter(g => g.lines.length > 1).map(g => ({ rides: g.lines.map(l => l.ride).reverse(), meters: g.lines.reduce((s, l) => s + l.meters, 0) / g.lines.length })).sort((a, b) => b.rides.length - a.rides.length || b.meters - a.meters)
}

/** Roads are told apart in squares of about 55 meters. The squares around a ridden one count as ridden too, because positions are off by a few meters. */
const CELL = 0.0005, WIDE = 1e7, BACK = 14   // points of five seconds after which a road counts as ridden before in the same ride
/** Meters of each ride on roads that no earlier ride had been on, by ride. Indoor rides and rides without positions are left out. */
export function newRoads(rides: readonly RideSummary[]): Map<string, number> {
  const seen = new Set<number>(), out = new Map<string, number>()
  for (const r of [...rides].sort((a, b) => (a.start ?? a.date).localeCompare(b.start ?? b.date))) {
    const w = wayOfRide(r); if (!w) continue
    const mine = new Map<number, number>(); let fresh = 0, was = -1, isNew = false
    for (let i = 1; i < w.lat.length; i++) {
      const a = w.lat[i]!, b = w.lng[i]!; if (Number.isNaN(a)) continue
      const key = Math.floor((a + 90) / CELL) * WIDE + Math.floor((b + 180) / CELL)
      if (key !== was) {
        // The way back over a road that was new an hour ago is not new again.
        was = key; isNew = !seen.has(key) && i - (mine.get(key) ?? i) <= BACK
        for (let y = -1; y <= 1; y++) for (let x = -1; x <= 1; x++) { const k = key + y * WIDE + x; if (!mine.has(k)) mine.set(k, i) }
      }
      if (isNew) fresh += w.far[i]! - w.far[i - 1]!
    }
    for (const key of mine.keys()) seen.add(key)
    out.set(r.id, fresh)
  }
  return out
}
