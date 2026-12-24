// Finds the activity each file of a downloaded zip belongs to.
import type { FileRide } from '../files/read.ts'
import type { Activity } from './activity.ts'

/** Files are named i123_Name_of_the_ride.fit. The rest of the name is the rider's own text, which can hold anything. */
const idIn = (file: string) => /^[^_.]*/.exec(file)![0]
const START = 120, seconds = (iso: string | undefined) => iso ? Date.parse(/Z$|[+-]\d\d:?\d\d$/.test(iso) ? iso : `${iso}Z`) / 1000 : NaN

/** Starts within two minutes, and lengths that fit. A file has no time zone, so only UTC is compared. */
function fits(a: Activity, r: FileRide) {
  if (!(Math.abs(seconds(a.start_date) - seconds(r.startUtc)) <= START)) return false
  const clock = r.stream?.clock, whole = clock?.length ? clock[clock.length - 1]! : NaN, near = (x: number, y: number) => Math.abs(x - y) <= Math.max(120, 0.1 * y)
  return !(a.elapsed_time! > 0) || !Number.isFinite(whole) || near(whole, a.elapsed_time!) || near(r.minutes * 60, a.moving_time ?? NaN)
}

/** By the id, or else by time. Null when no activity fits, or more than one does. Such rides are asked for by themselves, so nothing is guessed. */
export function activityFor(file: string, ride: FileRide, wanted: readonly Activity[]): Activity | null {
  const id = idIn(file); if (/^i?\d{4,}$/.test(id)) return wanted.find(a => a.id === id) ?? null
  const near = wanted.filter(a => fits(a, ride)); return near.length === 1 ? near[0]! : null
}
