// One calendar axis for every chart: years named once under the months they hold, a line where a year
// starts, and as many months as fit without crowding.
import { s } from './dom.ts'

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'], DAY = 864e5
/** "December 2026", or "Nov and Dec 2026" for a short stretch over two months. */
const monthsBetween = (a: number, b: number) => { const x = new Date(a), y = new Date(b), m = x.getUTCMonth(), n = y.getUTCMonth(); return `${m === n ? MONTHS[m] : `${MONTHS[m]} ${n - m > 1 ? 'to' : 'and'} ${MONTHS[n]}`} ${y.getUTCFullYear()}` }
/** Room the axis needs below the chart. */
export const AXIS = 44

/**
 * `bands = false` leaves the light year bands out, for charts that shade periods of their own.
 * Draws from time `t0` to `t1` (milliseconds) at the positions `X` gives, under a chart that ends at `floor` and starts at `top`.
 */
export function timeAxis(t0: number, t1: number, X: (t: number) => number, top: number, floor: number, bands = true): SVGElement {
  const g = s('g', { class: 'time-axis' }) as SVGElement, left = X(t0), right = X(t1), perMonth = (right - left) / Math.max(1, (t1 - t0) / (30.44 * DAY)), at = (y: number, m: number) => Date.UTC(y, m, 1)
  const years = new Date(t0).getUTCFullYear(), end = new Date(t1).getUTCFullYear()
  // Months at a regular step that always includes January, so the same months are named every year.
  const step = [1, 2, 3, 4, 6, 12].find(k => perMonth * k >= 34) ?? 12
  for (let y = years; y <= end; y++) {
    const from = Math.max(t0, at(y, 0)), to = Math.min(t1, at(y + 1, 0)), a = X(from), b = X(to)
    if (at(y, 0) > t0) g.append(s('line', { x1: a, x2: a, y1: top, y2: floor + 38, class: 'year-line' }))
    // Alternate years sit on a light band, so each can be found at a glance.
    if (bands && y % 2) g.prepend(s('rect', { x: a, y: top, width: Math.max(0, b - a), height: floor - top, class: 'year-band' }))
    if (b - a > 34) g.append(s('text', { x: (a + b) / 2, y: floor + 36, class: 'year', 'text-anchor': 'middle' }, t1 - t0 > 50 * DAY ? String(y) : monthsBetween(from, to - 1)))
    for (let m = 0; m < 12; m += 1) {
      const t = at(y, m), next = at(y, m + 1), x = X(t); if (next <= t0 || t > t1) continue
      const named = step < 12 && m % step === 0 && t1 - t0 > 50 * DAY
      if (t >= t0) g.append(s('line', { x1: x, x2: x, y1: floor, y2: floor + (named || m === 0 ? 6 : 3), class: 'month-tick' }))
      // A name stands under the middle of its month, or of the part of it that shows.
      const a = Math.max(left, x), b = Math.min(right, X(next)); if (named && b - a >= Math.min(26, perMonth * 0.6)) g.append(s('text', { x: (a + b) / 2, y: floor + 18, class: 'tick', 'text-anchor': 'middle' }, MONTHS[m]!))
    }
  }
  // Up to about seven weeks, days are marked as well: every Monday, with its date.
  if (t1 - t0 <= 50 * DAY) {
    const first = Math.ceil((t0 / DAY - 4) / 7) * 7 + 4
    for (let d = first; d * DAY <= t1; d += 7) { const t = d * DAY, x = X(t); g.append(s('line', { x1: x, x2: x, y1: floor, y2: floor + 6, class: 'month-tick' })); if (perMonth / 4.35 >= 24 && x < right - 6) g.append(s('text', { x, y: floor + 18, class: 'tick', 'text-anchor': 'middle' }, String(new Date(t).getUTCDate()))) }
  }
  return g
}
