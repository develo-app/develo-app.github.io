// Two numbers instead of rides: FTP and weight, with a slider for each. The time of a climb follows while they move.
import { MODEL, powerCurve, type Body, type Fit } from '../calc/course.ts'
import { h } from './dom.ts'
import { FTP, keptNumbers, WEIGHT, type Numbers } from './numbers.ts'
import { units } from './settings.ts'
import { state } from './state.ts'

/** A rider made of two numbers. Without rides the air resistance is a typical one, and the range of the time is wider. */
export interface Rider { body: Body; fit: Fit; curve: (secs: number) => number; known: boolean }
export const riderFrom = (n: Numbers): Rider => ({ body: { kg: n.kg, kit: MODEL.kit, cda: MODEL.cda }, fit: { cda: MODEL.cda, rides: 0, error: MODEL.error, own: false, home: 0 }, curve: powerCurve([], state.source.today, n.watts), known: true })
/** The numbers the visitor entered, as long as their own rides are not on screen. */
export const typed = () => state.source.own ? null : keptNumbers()

const POUND = .45359237
/** Follows the units until the visitor chooses, since weight and roads do not go together everywhere. */
let pounds: boolean | null = null
export const inPounds = () => pounds ?? units() === 'miles'
export const weightText = (kg: number) => inPounds() ? `${Math.round(kg / POUND)} lb` : `${Math.round(kg)} kg`

/** `change` gets both numbers after each step. A number that makes no sense is named and changes nothing. */
export function numbersForm(start: Numbers, change: (n: Numbers) => void): HTMLElement {
  const now = { ...start }, wrong = h('p', { class: 'numbers-wrong', role: 'alert' })
  const field = (o: { id: string; name: string; unit: () => Node | string; range: () => [number, number, number]; most: () => readonly [number, number]; get: () => number; set: (v: number) => void }) => {
    const box = h('input', { id: `numbers-${o.id}`, type: 'number', inputmode: 'numeric', focus: () => box.select(), input: () => take(box.valueAsNumber, slide), change: () => take(box.valueAsNumber, slide, true) }), slide = h('input', { type: 'range', 'aria-label': o.name, input: () => take(slide.valueAsNumber, box) })
    // A number that is still being typed is too low at first, which is only said once it is finished.
    const take = (v: number, other: HTMLInputElement, done = false) => {
      const [lo, hi] = o.most(), ok = v >= lo && v <= hi, tell = !ok && (done || v > hi); box.setAttribute('aria-invalid', String(tell)); wrong.textContent = !tell ? '' : `${o.name}: enter ${Math.ceil(lo)} to ${Math.floor(hi)}.`
      if (!ok || done) return; o.set(v); other.value = String(v); change({ ...now })
    }
    const fill = () => { const [min, max, step] = o.range(); Object.assign(slide, { min, max, step }); box.value = slide.value = String(Math.round(o.get())) }
    fill(); return { el: h('div', { class: 'numbers-field' }, h('label', { for: box.id }, o.name), h('span', { class: 'numbers-box' }, box, o.unit()), slide), fill }
  }
  const K = () => inPounds() ? POUND : 1
  const ftp = field({ id: 'ftp', name: 'FTP', unit: () => h('span', {}, 'W'), range: () => [100, 400, 5], most: () => FTP, get: () => now.watts, set: v => { now.watts = v } })
  const scale = h('select', { 'aria-label': 'Unit of weight', change: () => { pounds = scale.value === 'lb'; weight.fill(); change({ ...now }) } }, ...['lb', 'kg'].map(u => h('option', { value: u, selected: (u === 'lb') === inPounds() }, u)))
  const weight = field({ id: 'weight', name: 'Weight', unit: () => scale, range: () => inPounds() ? [95, 275, 1] : [43, 125, 1], most: () => [WEIGHT[0] / K(), WEIGHT[1] / K()], get: () => now.kg / K(), set: v => { now.kg = v * K() } })
  return h('div', { class: 'numbers' }, ftp.el, weight.el, wrong)
}
