// One fact about a ride of today, compared with similar earlier rides. It uses the same matches as the ride's own page.
import type { RideSummary } from '../calc/evaluate.ts'
import { enduranceReview } from '../calc/endurance.ts'
import { beforeRide, reviewRide } from '../calc/ride-review.ts'
import { median } from '../calc/stats.ts'
import { bpm, daysBetween, watts } from './format.ts'

/** The fewest similar rides worth comparing with. */
const LEAST = 3
const than = (gap: number) => gap === 0 ? 'the same as' : `${bpm(Math.abs(gap))} ${gap < 0 ? 'lower' : 'higher'} than`

export function rideFact(r: RideSummary, rides: RideSummary[]): string {
  if (!r.facts) return withoutPower(r, rides)
  const { matches, heart } = reviewRide(r, rides)
  if (heart) return `Your heart rate was ${bpm(heart.hr)} at about ${watts(heart.watts)}. That is ${than(heart.hr - heart.typical)} the middle value of ${heart.count} rides from the 90 days before.`
  const inRange = (v: RideSummary) => { const x = enduranceReview(v); return x ? 100 * x.inside / x.total : NaN }, mine = inRange(r), others = matches.map(inRange).filter(Number.isFinite)
  if (Number.isFinite(mine) && others.length >= LEAST) return `${Math.round(mine)}% of this ride was in the endurance range. The middle value of ${others.length} similar rides is ${Math.round(median(others))}%.`
  if (matches.length >= LEAST) return `You averaged ${watts(r.facts.watts)}. The middle value of ${matches.length} similar rides is ${watts(median(matches.map(v => v.facts!.watts)))}.`
  return 'There are too few similar rides to compare it with yet.'
}

/** Rides without power are alike when they were in the same setting and about as long. */
function withoutPower(r: RideSummary, rides: RideSummary[]) {
  const none = 'This ride has no recorded power.', hr = r.basics?.hr ?? NaN; if (!(hr > 0)) return none
  const past = rides.filter(v => beforeRide(v, r) && daysBetween(v.date, r.date) <= 365 && v.indoor === r.indoor && !v.race && !v.commute && Math.abs(v.minutes - r.minutes) <= r.minutes / 4).map(v => v.facts?.hr ?? v.basics?.hr ?? NaN).filter(v => v > 0)
  return past.length < LEAST ? none : `Your heart rate averaged ${bpm(hr)}. That is ${than(Math.round(hr) - Math.round(median(past)))} the middle value of ${past.length} similar rides.`
}
