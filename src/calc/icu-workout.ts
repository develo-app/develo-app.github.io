// A workout in the text that intervals.icu reads, with power in watts. The guide to it is at forum.intervals.icu/t/123701.
import type { Step } from './library.ts'

const length = (secs: number) => `${secs >= 60 ? `${Math.floor(secs / 60)}m` : ''}${secs % 60 ? `${secs % 60}s` : ''}`
/** Only plain words go in front of a step, because intervals.icu would read numbers there as part of the target. */
const label = (s: Step) => !s.hard && s.label && /^[A-Za-z -]+$/.test(s.label) ? `${s.label} ` : ''
const line = (s: Step) => `- ${label(s)}${length(s.secs)} ${s.free || !Number.isFinite(s.watts) ? 'freeride' : `${Math.round(s.watts)}w`}`
/** Two steps that take turns are written once, as "13x". Repeats need an empty line on both sides. */
export function icuText(steps: readonly Step[]): string {
  const x = steps.map(line), out: string[] = []
  for (let i = 0; i < x.length;) {
    let k = 1; while (x[i + 2 * k] !== undefined && x[i + 2 * k] === x[i] && x[i + 2 * k + 1] === x[i + 1] && x[i + 1] !== undefined) k++
    if (k > 1) { out.push('', `${k}x`, x[i]!, x[i + 1]!, ''); i += 2 * k } else out.push(x[i++]!)
  }
  return out.join('\n').replace(/\n{3,}/g, '\n\n').trim()
}
