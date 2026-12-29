// The sheet a poster is printed on, and what follows from its size: the dots, the size of the letters, and where the picture goes.
import { inUnits } from '../format.ts'

export type Layout = 'above' | 'below' | 'none'
export type Unit = 'in' | 'cm'
/** A sheet, in its own unit. `own` is one the rider typed. */
export interface Paper { w: number; t: number; unit: Unit; own: boolean }
export interface Box { x: number; y: number; w: number; h: number }
const LEAST: Record<Unit, number> = { in: 5, cm: 13 }, MOST: Record<Unit, number> = { in: 48, cm: 120 }, WORD: Record<Unit, string> = { in: 'inches', cm: 'centimeters' }, SLIMMEST = 3
/** Common sheets and frames, the short side first. */
export const sheets = (): [number, number][] => inUnits([[12, 16], [16, 20], [18, 24], [24, 36]], [[30, 40], [45, 60], [50, 70], [60, 90]])
export const usualPaper = (): Paper => inUnits({ w: 18, t: 24, unit: 'in', own: false }, { w: 45, t: 60, unit: 'cm', own: false })
const inches = (p: Paper): [number, number] => p.unit === 'in' ? [p.w, p.t] : [p.w / 2.54, p.t / 2.54]
export const shapeOf = (p: Paper) => p.w / p.t
/** What is wrong with a size the rider typed, or nothing. */
export function wrongSize(w: number, t: number, unit: Unit): string {
  if (![w, t].every(v => v >= LEAST[unit] && v <= MOST[unit])) return `Each side can be ${LEAST[unit]} to ${MOST[unit]} ${WORD[unit]}.`
  return Math.max(w, t) > SLIMMEST * Math.min(w, t) + 1e-9 ? 'The long side can be at most 3 times the short one.' : ''
}
export const turned = (p: Paper, wide: boolean): Paper => (p.w > p.t) === wide || p.w === p.t ? p : { ...p, w: p.t, t: p.w }
const tidy = (v: number) => Math.round(v * 100) / 100
export function inUnit(p: Paper, unit: Unit): Paper { if (p.unit === unit) return p; const k = unit === 'cm' ? 2.54 : 1 / 2.54, to = (v: number) => Math.min(MOST[unit], Math.max(LEAST[unit], tidy(v * k))); return { ...p, w: to(p.w), t: to(p.t), unit } }
/** The dots of the file for print. Beyond some 80 million a browser may run out of memory, so very large sheets get fewer per inch. */
export function dotsOf(p: Paper): { px: [number, number]; inches: [number, number]; per: number } { const [w, t] = inches(p), per = Math.min(300, Math.floor(Math.sqrt(8e7 / (w * t)))); return { px: [Math.round(w * per), Math.round(t * per)], inches: [w, t], per } }
export const sizeText = (p: Paper) => `${tidy(p.w)} by ${tidy(p.t)} ${WORD[p.unit]}`
/** A picture for a post, in the shape of the poster as far as Instagram takes it. */
export function postOf(p: Paper): [number, number] { const s = Math.min(1.91, Math.max(.8, shapeOf(p))), w = s > 1 ? 1350 : 1080; return [w, Math.round(w / s)] }
/** The largest picture of this shape that fits into a box. */
export function within(shape: number, w: number, t: number): [number, number] { const x = Math.min(w, t * shape); return [Math.round(x), Math.round(x / shape)] }

/** The letters and spaces are measured by this. Sheets with the same area get letters of the same size, upright or not, and slim ones get smaller letters so that the words fit. */
export const measureOf = (W: number, H: number) => Math.min(W, Math.sqrt(.75 * W * H))
/** Wide sheets have the words in two halves next to each other, so the picture keeps its height. */
export const isWide = (W: number, H: number) => W / H > 1.15
/** Where the picture is on the sheet. The rest is paper, with the words on it. */
export function artOf(l: Layout, W: number, H: number): Box { if (l === 'none') return { x: 0, y: 0, w: W, h: H }; const u = measureOf(W, H), m = Math.round(u * .06); return { x: m, y: m, w: W - 2 * m, h: Math.round(H - m - u * (l === 'above' ? .118 : isWide(W, H) ? .194 : .292)) } }
/** What the marks and names on the picture are measured by. */
export const marksBy = (l: Layout, W: number, H: number) => { const u = measureOf(W, H); return l === 'none' ? u : u - 2 * Math.round(u * .06) }
