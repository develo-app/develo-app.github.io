import type { RideSummary } from './evaluate.ts'

// Only the explicit rider tag establishes intent. Keep the display vocabulary
// small so unrelated tags never enter the local summary or affect recognition.
const formats = [
  ['30-15s', '30/15'], ['30-30s', '30/30'], ['40-20s', '40/20'], ['20-40s', '20/40'],
  ['4x8min', '4 × 8 min'], ['8x2min', '8 × 2 min'], ['sst-intervals', 'Sweet spot'],
  ['sprints', 'Sprints'], ['threshold', 'Threshold'], ['vo2max', 'VO₂max']
] as const

export function intervalLabel(tags: unknown): string | undefined {
  if (!Array.isArray(tags)) return
  const names = new Set(tags.filter(t => typeof t === 'string').map(t => t.trim().toLowerCase()))
  if (!names.has('intervals')) return
  return formats.find(([key]) => names.has(key))?.[1] ?? 'Intervals'
}

/** Workout history includes a rider's label even without enough power to find the repeats. */
export const intervalRide = (r: RideSummary) => !r.race && !r.commute && !!(r.intervalTag || r.facts?.workout)
export const tagOnly = (r: RideSummary) => intervalRide(r) && !r.facts?.workout
