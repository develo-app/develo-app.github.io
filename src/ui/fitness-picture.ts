// A picture of how power at the same heart rate has changed.
import { isBase, isRecent, mondayOf } from '../calc/answer.ts'
import type { Result } from '../calc/evaluate.ts'
import { mean } from '../calc/stats.ts'
import { clearest } from './now-summary.ts'
import { foot, INK, letters, lines, pictureDialog, sheet, type Choices } from './picture.ts'
import { state } from './state.ts'

export interface Gain { big: string; line: string; under: string }
/** The words on the picture. Percent leaves the watts out. */
export function gainText(r: Result, inWatts: boolean): Gain | null {
  const { answer: a, id, rule } = clearest(r); if (a.verdict === 'unknown' || !Number.isFinite(a.change)) return null
  const base = mean(r.weeks.filter(w => w.status === 'ok' && isBase(w.week, a.now, rule)).map(w => w.power)), sign = a.change >= 0 ? '+' : '−', amount = inWatts ? `${Math.round(Math.abs(a.change))} W` : `${Math.round(100 * Math.abs(a.change) / base)}%`, when = id === 'year' ? 'than in the past year' : 'than two years ago'
  return a.verdict === 'same' ? { big: 'Steady', line: 'Power at the same heart rate', under: `About the same ${id === 'year' ? 'as in the past year' : 'as two years ago'}` } : { big: `${sign}${amount}`, line: 'Power at the same heart rate', under: `${a.change > 0 ? 'Higher' : 'Lower'} ${when}` }
}
export function shareFitness(r: Result): void {
  pictureDialog({ name: 'Share your fitness', file: 'develo-fitness.png', step: 'fitness picture', post: 'How my cycling fitness has changed, made with Develo.', about: 'The picture is made in your browser. It never shows your heart rate.', options: [{ id: 'watts', text: 'Watts', on: true, note: 'Without them, the picture shows percent' }],
    async draw(canvas, v: Choices) {
      const g = canvas.getContext('2d')!, W = canvas.width, H = canvas.height, wide = W > H, { top, bottom, side } = sheet(g, W, H, !state.source.own), t = gainText(r, !!v.on.watts)!, { answer: a, rule } = clearest(r)
      let y = top + (wide ? 100 : H > 1500 ? 380 : 170); letters(g, wide ? 112 : H > 1500 ? 210 : 176, 850, true); g.fillStyle = INK.gold; g.fillText(t.big, side - 6, y); y += wide ? 44 : 66; letters(g, wide ? 28 : 40, 750); g.fillStyle = INK.white; g.fillText(lines(g, t.line, W - 2 * side, 1)[0]!, side, y); y += wide ? 34 : 48; letters(g, wide ? 24 : 34, 550); g.fillStyle = INK.soft; g.fillText(t.under, side, y)
      const weeks = r.weeks.filter(w => w.status === 'ok').sort((p, q) => p.week - q.week), x0 = side + (v.on.watts ? wide ? 70 : 92 : 0), x1 = W - side, y0 = y + (wide ? 34 : 70), y1 = Math.min(y0 + 780, bottom - (wide ? 66 : 110)), all = weeks.map(w => w.power), low = Math.min(...all), high = Math.max(...all), pad = Math.max(4, (high - low) * .08), first = weeks[0]!.week, last = weeks.at(-1)!.week
      const X = (w: number) => x0 + 10 + (w - first) / Math.max(1, last - first) * (x1 - x0 - 20), Y = (p: number) => y1 - (p - low + pad) / (high - low + 2 * pad) * (y1 - y0), step = [5, 10, 20, 50].find(s => (high - low + 2 * pad) / s <= 5) ?? 100, tick = wide ? 20 : 26
      letters(g, tick, 550); g.lineWidth = 2; for (let p = Math.ceil((low - pad) / step) * step; p <= high + pad; p += step) { g.strokeStyle = INK.line; g.beginPath(); g.moveTo(x0, Y(p)); g.lineTo(x1, Y(p)); g.stroke(); if (v.on.watts) { g.fillStyle = INK.soft; g.textAlign = 'right'; g.fillText(`${p} W`, x0 - 12, Y(p) + tick * .35); g.textAlign = 'left' } }
      let was = ''; for (const w of weeks) { const year = mondayOf(w.week).slice(0, 4); if (year !== was && (was || X(w.week) < x1 - 120)) { g.fillStyle = INK.soft; if (!was || X(w.week) > x0 + 110) g.fillText(year, was ? X(w.week) : x0, y1 + tick * 1.6); was = year } }
      const kind = (w: number) => isRecent(w, a.now, rule) ? 'recent' : isBase(w, a.now, rule) ? 'base' : 'rest', size = Math.max(5, Math.min(wide ? 8 : 11, (x1 - x0) / weeks.length * .62))
      for (const w of [...weeks].sort((p, q) => Number(kind(p.week) === 'recent') - Number(kind(q.week) === 'recent'))) { const k = kind(w.week); g.beginPath(); g.arc(X(w.week), Y(w.power), size, 0, 7); if (k === 'base') { g.fillStyle = INK.page; g.fill(); g.lineWidth = 3; g.strokeStyle = INK.soft; g.stroke() } else { g.fillStyle = k === 'recent' ? INK.blue : INK.gray; g.fill() } }
      for (const [k, ink] of [['base', INK.soft], ['recent', INK.blue]] as const) { const x = weeks.filter(w => kind(w.week) === k); if (!x.length) continue; const m = Y(mean(x.map(w => w.power))); g.strokeStyle = ink; g.lineWidth = wide ? 6 : 8; g.lineCap = 'round'; g.beginPath(); g.moveTo(X(x[0]!.week) - 6, m); g.lineTo(X(x.at(-1)!.week) + 6, m); g.stroke() }
      foot(g, W, H)
    } })
}
