// Building blocks every page uses.
import type { RideSummary } from '../calc/evaluate.ts'
import { day } from '../words.ts'
import { h } from './dom.ts'
import { KIND, kindOf, thumb } from './draw.ts'
import { bpm, hours, rode, watts } from './format.ts'

export type Kid = Node | string | false | null | undefined

export interface Page { hero: HTMLElement; body: Kid[] }

export const go = (path: string) => `#/${path}`

export const hero = (css: string, ...kids: Kid[]) => h('div', { class: `hero ${css}` }, h('div', { class: 'wrap' }, ...kids))

export const part = (title: string, ...kids: Kid[]) => h('section', {}, h('h2', {}, title), ...kids)

export const note = (text: string) => h('p', { class: 'note' }, text)

export const plural = (n: number, one: string) => `${n.toLocaleString('en-US')} ${one}${n === 1 ? '' : 's'}`

export const place = (r: RideSummary) => r.indoor ? 'indoors' : 'outdoors'

export const figure = (value: string, name: string) => h('div', {}, h('b', {}, value), h('span', {}, name))

export const figures = (...f: [string, string][]) => h('div', { class: 'figures' }, ...f.filter(v => v[0] !== 'None').map(v => figure(...v)))

export const pills = <K extends string>(label: string, now: K, all: [K, string][], pick: (k: K) => void) => h('div', { class: 'pills', role: 'group', 'aria-label': label }, ...all.map(([k, text]) => h('button', { type: 'button', 'aria-pressed': String(k === now), click: () => pick(k) }, text)))

export const table = (head: string[], rows: (Node | string)[][]) => h('div', { class: 'scroll' }, h('table', {}, h('thead', {}, h('tr', {}, ...head.map(t => h('th', { scope: 'col' }, t)))), h('tbody', {}, ...rows.map(r => h('tr', {}, ...r.map(c => h('td', {}, c)))))))

export const tag = (r: RideSummary) => h('span', { class: `tag ${kindOf(r)}` }, r.race ? KIND.race : kindOf(r) === 'workout' ? r.facts?.workout?.label ?? r.intervalTag : r.indoor ? 'Indoors' : 'Outdoors')

export function rideCard(r: RideSummary) {
  return h('a', { class: `ride ${kindOf(r)}`, href: go(`ride/${r.id}`) }, h('span', { class: 'when' }, day(r.date)), h('span', { class: 'what' }, h('b', {}, r.name), tag(r)), r.facts ? thumb(r.facts.trace) : h('span', { class: 'thumb none' }, 'No power data'),
    h('span', { class: 'nums' }, h('b', {}, hours(r.minutes)), r.facts && Number.isFinite(r.facts.miles) ? rode(r.facts.miles) : ''), h('span', { class: 'nums' }, h('b', {}, r.facts ? watts(r.facts.np) : ''), r.facts ? Number.isFinite(r.facts.hr) ? bpm(r.facts.hr) : 'No heart rate' : ''))
}
