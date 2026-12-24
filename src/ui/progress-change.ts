import type { Measure } from '../calc/endurance-progress.ts'
import { hours, watts } from './format.ts'

export type ComparisonMetric = Measure | 'pulse'

// Keep the direction to look for separate from what this particular pair of
// readings did. Only the two efficiency comparisons have a favorable direction.
export const directionGuide = {
  efficiency: { arrow: '↑', title: 'Higher power at the same heart rate suggests better efficiency.' },
  pulse: { arrow: '↓', title: 'Lower heart rate at the same power suggests better efficiency.' },
  time: { arrow: '', title: 'Longer rides and more frequent rides can both raise this total.' },
  continuous: { arrow: '', title: 'Only the longest stretch on each ride counts.' },
} satisfies Record<ComparisonMetric, { arrow: string; title: string }>

// Report the change at the precision of the displayed values. A missing
// period is different from a measured zero, especially for time in range.
export function progressChange(key: ComparisonMetric, recent: number | null, earlier: number | null) {
  if (recent === null || earlier === null || !Number.isFinite(recent) || !Number.isFinite(earlier)) return null
  const time = key === 'time' || key === 'continuous'
  const displayed = (n: number) => key === 'pulse' ? Number(n.toFixed(1))
    : time && n >= 60 ? Math.round(n / 60) * 60 : Math.round(n)
  const delta = displayed(recent) - displayed(earlier)
  if (delta === 0) return 'No change'
  const size = Math.abs(delta)
  if (time) {
    const amount = size % 60 ? `${size} s` : hours(size / 60)
    const word = key === 'time' ? delta > 0 ? 'more' : 'less' : delta > 0 ? 'longer' : 'shorter'
    return `${amount} ${word}`
  }
  const amount = key === 'pulse' ? `${size.toFixed(1)} bpm` : watts(size)
  return `${amount} ${delta > 0 ? 'higher' : 'lower'}`
}
