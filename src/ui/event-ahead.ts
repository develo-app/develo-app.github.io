// The weeks before an event: how the long ride can grow toward it, and the choice to put those rides in the plan.
import { LONG, longRides, type LongRides } from '../calc/event-rides.ts'
import { TAPER } from '../calc/adapt.ts'
import { dayOf, isoOf } from '../calc/plan.ts'
import { day } from '../words.ts'
import { h, s } from './dom.ts'
import { planTime } from './draw-plan.ts'
import type { Coming, Kept } from './plan-choices.ts'

function picture(x: LongRides, event: { date: number; hours: number }, width: number): SVGElement {
  const last = x.path.at(-1)!.week, weeks = Math.floor((event.date - x.path[0]!.week) / 7) + 1, W = Math.min(width, 760), H = 190, m = { l: 36, r: 8, t: 26, b: 30 }, top = Math.max(event.hours, x.goal) * 1.08, step = top > 8 ? 2 : 1
  const slot = (W - m.l - m.r) / weeks, X = (i: number) => m.l + i * slot, Y = (v: number) => H - m.b - v / top * (H - m.t - m.b), bar = Math.min(44, slot * .72), every = Math.ceil(weeks / (W < 500 ? 4 : 8)), room = slot >= 34
  const box = (i: number, v: number, css: string, title: string) => s('rect', { x: X(i) + (slot - bar) / 2, y: Y(v), width: bar, height: Math.max(0, H - m.b - Y(v)), rx: 3, class: `ahead-bar ${css}` }, s('title', {}, title))
  const words = `Longest ride of each week. ${x.path.map(p => `${day(isoOf(p.week))}: ${planTime(p.hours)}${p.done ? ', ridden' : ''}`).join(', ')}. The event is ${planTime(event.hours)}.`
  return s('svg', { viewBox: `0 0 ${W} ${H}`, width: W, height: H, class: 'ahead-picture', role: 'img', 'aria-label': words },
    ...Array.from({ length: Math.floor(top / step) + 1 }, (_, i) => i * step).flatMap(v => [s('line', { x1: m.l, x2: W - m.r, y1: Y(v), y2: Y(v), class: 'build-grid' }), s('text', { x: m.l - 7, y: Y(v) + 4, 'text-anchor': 'end' }, `${v} h`)]),
    ...x.path.flatMap((p, i) => [box(i, p.hours, p.done ? 'done' : '', `Week of ${day(isoOf(p.week))}: ${planTime(p.hours)}${p.done ? ' ridden' : ''}`), ...(room ? [s('text', { x: X(i) + slot / 2, y: Y(p.hours) - 6, 'text-anchor': 'middle', class: 'build-value' }, String(p.hours))] : [])]),
    (last + 7 < x.path[0]!.week + 7 * (weeks - 1)) && s('text', { x: (X(x.path.length) + X(weeks - 1)) / 2, y: H - m.b - 10, 'text-anchor': 'middle' }, 'Easier'),
    box(weeks - 1, event.hours, 'event', `The event: ${planTime(event.hours)}`),
    ...Array.from({ length: weeks }, (_, i) => i).filter(i => i % every === 0 && i < weeks - 1 && weeks - 1 - i >= every / 2).map(i => s('text', { x: X(i) + slot / 2, y: H - 9, 'text-anchor': 'middle' }, day(isoOf(x.path[0]!.week + 7 * i)))),
    s('text', { x: X(weeks - 1) + slot / 2 + bar / 2, y: H - 9, 'text-anchor': 'end', class: 'build-name' }, 'Event'))
}

/** Null for an event that needs no long rides, or that is too close for them. `use` puts the rides in the plan or takes them out. */
export function eventAhead(date: string, k: Kept, c: Coming, width: number, use: (on: boolean) => void): HTMLElement | null {
  const m = k.marks[date]!, d = dayOf(date), left = d - c.today; if (left < 14) return null
  if (!m.hours) return h('p', { class: 'note' }, 'Add its length under Edit to see how your long rides could build up to it.')
  const event = { date: d, hours: m.hours, priority: m.priority ?? 'C' as const }, x = longRides(c.days, c.start, event, c.build?.pace); if (!x) return null
  const other = Object.entries(k.marks).find(([v, o]) => v !== date && o.what === 'race' && o.build && dayOf(v) >= c.start)
  const lead = x.from >= x.goal ? `You already ride as long as it takes: ${planTime(x.from)} in the last ${LONG.days} days.` : x.enough ? `From ${x.from ? `${planTime(x.from)} now` : 'your present rides'}, your longest ride can reach ${planTime(x.goal)} before it.`
    : `In normal steps your longest ride gets to ${planTime(x.reached)} before it. ${planTime(x.goal)} would be usual for an event of this length, so start it gently.`
  const button = h('button', { type: 'button', class: m.build ? 'button small quiet' : 'button small', id: `event-build-${date}`, 'aria-pressed': String(!!m.build), click: () => use(!m.build) }, m.build ? 'Take these rides out of my plan' : 'Put these rides in my plan')
  return h('div', { class: 'event-ahead' }, h('p', {}, h('b', {}, lead)), picture(x, event, width),
    x.from < x.goal || m.build ? h('div', { class: 'plan-row' }, button, h('span', { class: 'note' }, m.build ? 'The longest ride of your week follows these steps.' : other ? `This replaces the steps toward ${other[1].name || 'the race'} on ${day(other[0])}.` : 'They take the place of your longest ride of the week, so your weeks get longer by the difference.')) : null,
    h('details', {}, h('summary', {}, 'Where these numbers come from'), h('p', { class: 'note' }, `The longest ride grows by up to 10% a week or half an hour, whichever is more, and by up to 20% when your plan already takes the quicker steps. It stops ${event.priority === 'A' ? `${TAPER.days} days` : 'a week'} before the event. Riding up to ${Math.round(100 * LONG.share)}% of the length of the event, and at most ${LONG.most} hours, is common practice among coaches. No trial has tested it. A week you miss moves the later steps down, and easier weeks and days after a break stay easy.`)))
}
