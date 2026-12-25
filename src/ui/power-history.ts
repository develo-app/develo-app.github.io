// Critical power, W′ and the compound score over the last years, for riders who follow these numbers. Weeks without qualifying efforts stay empty.
import type { Peak } from '../calc/fitness-profile.ts'
import { HISTORY_YEARS, type PowerPoint } from '../calc/power-history.ts'
import { day } from '../words.ts'
import { h, s } from './dom.ts'
import { rideUrl } from './fitness-curve.ts'
import { span, watts } from './format.ts'
import { units } from './settings.ts'
import { note, plural } from './shared.ts'
import { state } from './state.ts'

interface Track { id: 'cp' | 'reserve' | 'score'; name: string; about: string; text: (v: number) => string; value: (p: PowerPoint) => number | null; range: (p: PowerPoint) => [number, number] | null }
const TRACKS: Track[] = [
  { id: 'cp', name: 'Critical power', about: 'The highest power you can hold for a long time without tiring quickly.', text: watts, value: p => p.model?.cp ?? null, range: p => p.model?.cp ? p.model.cpRange : null },
  { id: 'reserve', name: 'W′', about: 'The amount of work you can do above critical power before you have to ease off.', text: v => `${v.toFixed(1)} kJ`, value: p => p.model?.reserve ?? null, range: p => p.model?.reserve ? p.model.reserveRange : null },
  { id: 'score', name: 'Compound score', about: 'Your best 5 minutes in watts, multiplied by the same power in watts per kilogram.', text: v => Math.round(v).toLocaleString('en-US'), value: p => p.score?.value ?? null, range: () => null }
]
const link = (e: Peak) => h('a', { href: rideUrl(e.ride.id, String(e.secs)) }, `${watts(e.watts)} for ${span(e.secs)} on ${day(e.ride.date, true)}`)

function detail(t: Track, p: PowerPoint): HTMLElement {
  const v = t.value(p)!, range = t.range(p), pounds = units() === 'miles'
  return h('div', { class: 'ph-detail' }, h('p', {}, h('b', {}, `${t.name}: ${t.text(v)}`), ` · six weeks to ${day(p.to, true)}`),
    range && h('p', { class: 'note' }, `Leaving out one ride at a time gives ${t.text(range[0])} to ${t.text(range[1])}.`),
    h('div', { class: 'pe-efforts' }, ...(t.id === 'score' ? [p.score!.effort] : p.model!.efforts).map(link)),
    t.id === 'score' && h('p', { class: 'note' }, `Weight used: ${pounds ? `${(p.score!.kg / 0.45359237).toFixed(1)} lb` : `${p.score!.kg.toFixed(1)} kg`}, ${p.score!.own ? 'which came with the ride' : state.source.own ? 'which you entered' : 'made up for this rider'}.`))
}

function chart(t: Track, points: PowerPoint[], width: number, first: number, last: number, select: (p: PowerPoint) => void, reported: { date: string; watts: number }[]): SVGElement {
  const W = Math.min(width, 1000), H = 150, m = { l: 58, r: 14, t: 14, b: 26 }, known = points.filter(p => t.value(p) !== null), all = [...known.flatMap(p => [t.value(p)!, ...(t.range(p) ?? [])]), ...reported.map(r => r.watts)], hi = Math.max(...all), lo = Math.min(...all), pad = Math.max((hi - lo) * .15, hi * .02)
  const X = (d: string) => m.l + (Date.parse(d) - first) / Math.max(1, last - first) * (W - m.l - m.r), Y = (v: number) => m.t + (hi + pad - v) / (hi - lo + 2 * pad) * (H - m.t - m.b), years = Array.from({ length: 5 }, (_, i) => new Date(first).getUTCFullYear() + i).map(y => `${y}-01-01`).filter(d => Date.parse(d) >= first && Date.parse(d) <= last)
  const index = (p: PowerPoint) => points.indexOf(p)
  return s('svg', { viewBox: `0 0 ${W} ${H}`, width: W, height: H, class: 'ph-chart', role: 'group', 'aria-label': `${t.name} over time, ${plural(known.length, 'value')}` },
    ...[hi, (hi + lo) / 2, lo].filter((v, i, x) => x.indexOf(v) === i).flatMap(v => [s('line', { x1: m.l, x2: W - m.r, y1: Y(v), y2: Y(v), class: 'ph-grid' }), s('text', { x: m.l - 8, y: Y(v) + 4, 'text-anchor': 'end' }, t.text(v).replace(' W', ''))]),
    ...years.flatMap(d => [s('line', { x1: X(d), x2: X(d), y1: m.t - 6, y2: H - m.b, class: 'ph-year' }), s('text', { x: X(d) + 4, y: H - 8 }, d.slice(0, 4))]),
    ...(reported.length > 1 ? [s('polyline', { points: reported.map(r => `${X(r.date).toFixed(1)},${Y(r.watts).toFixed(1)}`).join(' '), class: 'ph-reported' })] : []),
    // Six-week periods next to each other are joined by a solid line, and a gap by a dashed one.
    ...known.slice(1).map((p, i) => { const q = known[i]!; return s('line', { x1: X(q.to), y1: Y(t.value(q)!), x2: X(p.to), y2: Y(t.value(p)!), class: `ph-line${index(p) - index(q) > 1 ? ' gap' : ''}` }) }),
    ...known.flatMap(p => { const r = t.range(p); return r ? [s('line', { x1: X(p.to), x2: X(p.to), y1: Y(r[0]), y2: Y(r[1]), class: 'ph-range' })] : [] }),
    ...known.map(p => { const pick = () => select(p); return s('g', { class: 'ph-dot', tabindex: 0, role: 'button', 'aria-label': `${t.text(t.value(p)!)}, six weeks to ${day(p.to, true)}`, click: pick, keydown: (e: KeyboardEvent) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); pick() } } }, s('circle', { cx: X(p.to), cy: Y(t.value(p)!), r: 12, class: 'ph-hit' }), s('circle', { cx: X(p.to), cy: Y(t.value(p)!), r: 5 }), s('title', {}, `${t.text(t.value(p)!)}, ${day(p.to, true)}`)) }))
}

export function powerHistoryPanel(points: PowerPoint[], indoor: boolean, width: number, reported: { date: string; watts: number }[] = []): HTMLElement {
  const place = indoor ? 'indoor' : 'outdoor', has = TRACKS.map(t => points.filter(p => t.value(p) !== null)), some = has.flat(), first = Math.min(...some.map(p => Date.parse(p.from))), last = Date.parse(points.at(-1)?.to ?? '2026-01-01'), shown = reported.filter(r => Date.parse(r.date) >= first)
  return h('section', { class: 'ph' }, h('h2', {}, 'Critical power, W′, and compound score over time'),
    h('p', {}, `Each dot covers six weeks of ${place} rides with hard enough efforts. Other weeks stay empty, because an easy period says nothing about your limits.`),
    ...TRACKS.map((t, i) => {
      const known = has[i]!, now = known.at(-1), before = known.at(-2), below = h('div', { 'aria-live': 'polite' })
      const change = now && before ? t.value(now)! - t.value(before)! : 0
      return h('article', { class: 'ph-track' }, h('div', { class: 'ph-head' }, h('div', {}, h('h3', {}, t.name), h('p', { class: 'note' }, t.about)),
        now ? h('p', { class: 'ph-now' }, h('b', {}, t.text(t.value(now)!)), h('span', {}, `six weeks to ${day(now.to, true)}`), before && h('span', {}, `${change >= 0 ? '+' : '−'}${t.text(Math.abs(change))} from ${day(before.to, true)}`)) : h('p', { class: 'ph-now' }, h('b', {}, 'None yet'))),
        known.length > 1 ? chart(t, points, width, first, last, p => below.replaceChildren(detail(t, p)), t.id === 'cp' ? shown : []) : now ? detail(t, now) : note(t.id === 'score' ? 'This needs a hard 5 minutes within 5% of your best of the past year, and your weight.' : 'No six weeks have three qualifying efforts that agree with each other.'), t.id === 'cp' && known.length > 1 && shown.length > 1 && h('ul', { class: 'key' }, h('li', {}, h('i', { class: 'late-dot' }), 'Critical power from your efforts'), h('li', {}, h('i', { class: 'ph-key' }), 'FTP estimate of Intervals.icu')), below)
    }),
    h('details', { class: 'fp-method' }, h('summary', {}, 'How this differs from the estimates of Intervals.icu'),
      h('p', {}, 'Intervals.icu estimates FTP from a single hard effort of about 3 minutes or more. It picks the closest curve from a set made from many riders, and reads your FTP from that curve. Its running number goes up after a stronger effort and slowly goes down when you train less. This gives a number for almost every rider, but it rests on one effort and on how other riders’ power falls with time. ', h('a', { href: 'https://forum.intervals.icu/t/how-accurate-is-eftp/1639', target: '_blank', rel: 'noopener noreferrer' }, 'Explanation by its developer')),
      h('p', {}, 'It estimates W′ from the effort in your power curve with the most work above that FTP, so its W′ depends on its FTP estimate. Develo uses only your own three efforts, so it has a value less often. The two critical power numbers can differ, because FTP and critical power are not the same thing.')),
    h('details', { class: 'fp-method' }, h('summary', {}, 'Which efforts qualify, and how to get a new value'),
      h('p', {}, 'Critical power and W′ need efforts of 3, 7, and 12 minutes on three separate days within six weeks. Each has to be within 5% of your best for that length in the year before. The three also have to agree: without any one of them, critical power may change by at most 10%, and W′ by at most half.'),
      h('p', {}, 'To get a new value, ride 3, 7, and 12 minutes as hard as you can on three different days within six weeks, after a good warm-up and when you feel rested. The compound score needs only the hard 5 minutes.'),
      h('p', {}, `The bars show the values without one of the rides. Select a dot to see the rides behind it. The history goes back ${HISTORY_YEARS} years at most, keeps indoor and outdoor rides apart, and starts again with a new power meter.`)))
}
