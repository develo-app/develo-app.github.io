// Building up to a number of weekly hours: the choice, a picture of the weeks behind and ahead, and why the steps have their size.
import { bestStretch, BUILD, PACES, weekHours, type BuildUp, type Pace } from '../calc/buildup.ts'
import { isoOf, mondayBefore } from '../calc/plan.ts'
import { day } from '../words.ts'
import { h, s } from './dom.ts'
import { planTime } from './draw-plan.ts'
import { LIMITS, type Coming, type Kept } from './plan-choices.ts'

const half = (x: number) => Math.round(2 * x) / 2, percent = (p: Pace) => `${Math.round(100 * PACES[p])}%`
const span = (from: number, to: number) => `${day(isoOf(from), true)} to ${day(isoOf(to), true)}`

/** Weeks already ridden have solid dots, and planned weeks open ones on a dashed line. */
export function buildPicture(c: Coming, b: BuildUp, width: number): SVGElement {
  const W = Math.min(width, 760), H = 220, m = { l: 40, r: 16, t: 26, b: 30 }, monday = mondayBefore(c.start), hours = weekHours(c.days), past = Array.from({ length: 8 }, (_, i) => monday - 7 * (8 - i)).map(week => ({ week, hours: hours.get(week) ?? 0 }))
  const all = [...past, ...b.path], top = Math.max(b.target, ...all.map(v => v.hours)) * 1.12, X = (week: number) => m.l + (week - past[0]!.week) / Math.max(7, all.at(-1)!.week - past[0]!.week) * (W - m.l - m.r), Y = (v: number) => H - m.b - v / top * (H - m.t - m.b)
  const line = (x: typeof all) => x.map(v => `${X(v.week).toFixed(1)},${Y(v.hours).toFixed(1)}`).join(' '), step = top > 16 ? 5 : top > 6 ? 2 : 1, every = Math.ceil(all.length / (W < 500 ? 4 : 7)), few = b.path.length <= (W < 500 ? 5 : 10)
  const words = `Weekly hours. ${past.map(v => `${day(isoOf(v.week))}: ${planTime(v.hours)}`).join(', ')}. Planned: ${b.path.map(v => `${day(isoOf(v.week))}: ${planTime(v.hours)}`).join(', ')}.`
  return s('svg', { viewBox: `0 0 ${W} ${H}`, width: W, height: H, class: 'build-picture', role: 'img', 'aria-label': words },
    ...Array.from({ length: Math.floor(top / step) + 1 }, (_, i) => i * step).flatMap(v => [s('line', { x1: m.l, x2: W - m.r, y1: Y(v), y2: Y(v), class: 'build-grid' }), s('text', { x: m.l - 8, y: Y(v) + 4, 'text-anchor': 'end' }, `${v} h`)]),
    s('line', { x1: m.l, x2: W - m.r, y1: Y(b.target), y2: Y(b.target), class: 'build-target' }), s('text', { x: m.l + 4, y: Y(b.target) - 7, class: 'build-name' }, `Goal: ${planTime(b.target)} a week`),
    s('polyline', { points: line(past), class: 'build-past' }), s('polyline', { points: line([past.at(-1)!, ...b.path]), class: 'build-next' }),
    ...past.map(v => s('circle', { cx: X(v.week), cy: Y(v.hours), r: 4.5, class: 'build-dot' }, s('title', {}, `Week of ${day(isoOf(v.week))}: ${planTime(v.hours)} ridden`))),
    ...b.path.flatMap((v, i) => [s('circle', { cx: X(v.week), cy: Y(v.hours), r: 5, class: 'build-dot next' }, s('title', {}, `Week of ${day(isoOf(v.week))}: ${planTime(v.hours)} planned`)), ...(few && i < b.path.length - 1 ? [s('text', { x: X(v.week), y: Y(v.hours) + 20, 'text-anchor': 'middle', class: 'build-value' }, String(Math.round(4 * v.hours) / 4))] : [])]),
    ...all.filter((_, i) => i % every === 0).map(v => s('text', { x: X(v.week), y: H - 8, 'text-anchor': 'middle' }, day(isoOf(v.week)))))
}

/** Where the plan is on the way, in one line. */
export function buildLine(c: Coming): string {
  const b = c.build; if (!b) return 'Not set. The plan keeps your usual hours'
  if (b.reached) return `You ride about ${planTime(b.target)} a week now`
  const last = b.path.at(-1)!; return `${planTime(b.now)} this week, up to ${planTime(b.target)}${last.hours >= b.target ? ` by the week of ${day(isoOf(last.week))} if you ride the planned hours` : ''}`
}
/** Why the steps have their size. */
function why(b: BuildUp): string {
  if (b.chosen) return `You chose steps of about ${percent(b.pace)} a week.`
  return b.held ? `You averaged ${planTime(half(b.held.hours))} a week from ${span(b.held.from, b.held.to)}, so you have handled about this much before. The steps are ${percent('quick')} a week, and at least half an hour.`
    : `Your rides here show no ${BUILD.held.weeks} weeks at about ${planTime(b.target)}, so the steps are ${percent('gentle')} a week, and at least half an hour. If you rode this much before, choose the quicker steps.`
}

export function buildPanel(kept: Kept, current: () => Coming, use: () => void, width: number) {
  const line = h('span', {}), body = h('div', { class: 'build' })
  const set = (hours: number | null, pace?: Pace | null) => { kept.target = hours === null ? null : { hours, pace: pace === undefined ? kept.target?.pace ?? null : pace }; use() }
  function draw() {
    const c = current(), b = c.build, focus = body.contains(document.activeElement) ? document.activeElement?.id : null, best = bestStretch(c.days, c.today), offer = best ? half(best.hours) : 0
    line.textContent = buildLine(c)
    const wrong = h('span', { class: 'plan-wrong', role: 'alert' }), [low, high] = LIMITS.total
    const input = h('input', { id: 'build-hours', type: 'number', inputmode: 'decimal', min: low, max: high, step: .5, value: kept.target?.hours ?? '', placeholder: 'Hours', change: () => {
      const v = input.valueAsNumber; if (input.value === '' && !input.validity.badInput) set(null); else if (v >= low && v <= high) set(v); else wrong.textContent = `Enter ${low} to ${high}`
    } })
    const pace = h('select', { id: 'build-pace', change: () => set(kept.target!.hours, pace.value === 'auto' ? null : pace.value as Pace) }, ...([['auto', 'Let Develo choose'], ['gentle', `About ${percent('gentle')} a week`], ['quick', `About ${percent('quick')} a week`]] as const).map(([v, text]) => h('option', { value: v, selected: v === (kept.target?.pace ?? 'auto') }, text)))
    body.replaceChildren(h('p', {}, 'Set the hours a week you want to reach. The plan gets there step by step from what you ride now.'),
      h('div', { class: 'training-choices' }, h('label', { class: 'training-field build-hours' }, 'Hours a week', input, wrong), kept.target && h('label', { class: 'training-field' }, 'Size of the steps', pace)),
      !kept.target && offer > c.usual.total * 1.15 && h('p', {}, `You averaged ${planTime(offer)} a week from ${span(best!.from, best!.to)}. `, h('button', { type: 'button', class: 'more', id: 'build-offer', click: () => set(offer) }, `Use ${planTime(offer)}`)) || '',
      ...(b && !b.reached ? [buildPicture(c, b, width), h('p', {}, why(b)), c.back && !c.back.skipped && (c.back.cause === 'break' || c.back.cause === 'sick') && h('p', {}, 'The first weeks are lighter because you are coming back. The steps continue from there.') || '',
        h('p', { class: 'note' }, `Each week starts from what you rode the week before. After a week with much less riding, the next one goes down instead of up. The longest ride also grows in small steps. If your riding days are too few for these hours, add days under Usual week.`),
        h('p', { class: 'note' }, 'No trial has tested how fast cyclists can add hours. In a trial with 532 new runners, a plan with steps of 10% a week led to as many injuries as a faster one. These steps are cautious choices, so repeat a week if you feel very tired.')] : []),
      kept.target ? h('button', { type: 'button', class: 'more', id: 'build-off', click: () => set(null) }, 'Stop building up') : '')
    if (focus) document.getElementById(focus)?.focus({ preventScroll: true })
  }
  return { line, body, draw }
}
