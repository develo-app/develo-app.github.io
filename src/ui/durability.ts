// How power holds up as work adds up: the amount that counts as late, a picture of 1, 5 and 20 minutes after each amount, and the rides behind it.
import { DURABLE, durabilityLevels, type Durable, type DurableLevel } from '../calc/durability.ts'
import type { RideSummary } from '../calc/evaluate.ts'
import { defaultSetting, profilePool } from '../calc/fitness-profile.ts'
import { dayOf } from '../calc/plan.ts'
import { wrongPower } from '../calc/profile.ts'
import { day } from '../words.ts'
import { h, s } from './dom.ts'
import { watts } from './format.ts'
import { kjText, lateChosen, lateWork, setLateWork, workChoices, workMeaning } from './late-work.ts'
import { meterOf, meterScopeOf } from './settings.ts'
import { go, note, plural, type Kid } from './shared.ts'
import { loaded, state } from './state.ts'

const WORD: Record<Durable, string> = { 60: '1 minute', 300: '5 minutes', 1200: '20 minutes' }, LINE: Record<Durable, string> = { 60: 'one', 300: 'five', 1200: 'twenty' }
/** Fewer rides than this say little about an amount of work, so their dots are open. */
const FEW = 3
const view: { days: 84 | 365; indoor: boolean | null } = { days: 365, indoor: null }

function levelsOf() {
  const { rides } = loaded(), { id, today, meterFound, archive } = state.source, meter = { date: meterOf(id, meterFound), scope: meterScopeOf(id, meterFound, archive?.meterScope) }
  const bad = wrongPower(rides).impossible, of = (indoor: boolean) => { const pool = profilePool(rides, today, indoor, meter); return { indoor, pool, levels: durabilityLevels(pool.rides.filter((r: RideSummary) => !bad.has(r.id) && dayOf(r.date) > dayOf(today) - view.days)) } }
  if (view.indoor !== null) return of(view.indoor)
  // Start with the setting that has more rides long enough for the chosen amount.
  const [a, b] = [of(true), of(false)], count = (v: typeof a) => v.levels.find(l => l.kj === lateWork())?.rides ?? 0
  return count(a) !== count(b) ? count(a) > count(b) ? a : b : defaultSetting(rides, today, 'twelve', meter) ? a : b
}

function picture(levels: DurableLevel[], chosen: number, width: number, pick: (kj: number) => void) {
  const W = Math.min(width, 900), H = 300, wide = W > 520, m = { l: 44, r: wide ? 92 : 16, t: 18, b: 42 }, last = Math.max(1000, levels.at(-1)!.kj), all = levels.flatMap(l => Object.values(l.best).map(b => b!.share)), low = Math.max(0, Math.min(80, 10 * Math.floor(Math.min(...all) / 10)))
  const X = (kj: number) => m.l + kj / last * (W - m.l - m.r), Y = (v: number) => m.t + (100 - v) / (100 - low) * (H - m.t - m.b), step = last > 3000 || !wide ? 1000 : 500
  const ends = DURABLE.flatMap(secs => { const l = levels.findLast(v => v.best[secs]); return l ? [{ secs, x: X(l.kj), y: Y(l.best[secs]!.share) }] : [] }).sort((a, b) => a.y - b.y)
  ends.forEach((e, i) => { if (i && e.y - ends[i - 1]!.y < 16) e.y = ends[i - 1]!.y + 16 })
  return s('svg', { viewBox: `0 0 ${W} ${H}`, width: W, height: H, class: 'durable-picture', role: 'img', 'aria-label': `Power after more and more work, as a share of the best at any time. The table below has every value.` },
    s('rect', { x: X(chosen) - 9, width: 18, y: m.t - 8, height: H - m.t - m.b + 8, rx: 6, class: 'durable-chosen' }),
    ...Array.from({ length: (100 - low) / 10 + 1 }, (_, i) => low + 10 * i).flatMap(v => [s('line', { x1: m.l, x2: W - m.r, y1: Y(v), y2: Y(v), class: 'durable-grid' }), s('text', { x: m.l - 8, y: Y(v) + 4, 'text-anchor': 'end' }, `${v}%`)]),
    ...Array.from({ length: Math.floor(last / step) + 1 }, (_, i) => i * step).map(v => s('text', { x: X(v), y: H - 22, 'text-anchor': 'middle' }, v ? v.toLocaleString('en-US') : 'Start')), s('text', { x: (m.l + W - m.r) / 2, y: H - 4, 'text-anchor': 'middle' }, 'Work already done in the ride, in kJ'),
    ...DURABLE.map(secs => { const p = levels.filter(l => l.best[secs]); return s('g', { class: `durable-${LINE[secs]}` }, s('polyline', { points: p.map(l => `${X(l.kj).toFixed(1)},${Y(l.best[secs]!.share).toFixed(1)}`).join(' ') }), ...p.map(l => s('circle', { cx: X(l.kj), cy: Y(l.best[secs]!.share), r: 4.5, class: l.rides < FEW ? 'few' : '' }))) }),
    ...(wide ? ends.map(e => s('text', { x: e.x + 10, y: e.y + 4, class: 'durable-name' }, WORD[e.secs])) : []),
    // One wide target for each amount, which also shows its values.
    ...levels.slice(1).map(l => s('rect', { x: X(l.kj) - Math.max(9, (X(250) - X(0)) / 2), width: Math.max(18, X(250) - X(0)), y: 0, height: H - 20, class: 'durable-hit', click: () => pick(l.kj) },
      s('title', {}, `After ${kjText(l.kj)}: ${DURABLE.flatMap(x => l.best[x] ? [`${WORD[x]} ${watts(l.best[x]!.watts)} (${Math.round(l.best[x]!.share)}%)`] : []).join(', ')}. ${plural(l.rides, 'ride')}.`))))
}

/** The plain answer: the best at any time and the best after the chosen work, side by side on one scale of watts. */
function freshAndLate(fresh: DurableLevel, now: DurableLevel, work: number) {
  const x = DURABLE.filter(d => fresh.best[d] && now.best[d]), all = x.flatMap(d => [fresh.best[d]!.watts, now.best[d]!.watts]), top = Math.max(...all), low = Math.min(...all), room = Math.max(10, .12 * (top - low)), at = (w: number) => 100 * (w - low + room) / (top - low + 2 * room)
  return h('div', { class: 'fresh-late' }, h('ul', { class: 'key' }, h('li', {}, h('i', { class: 'fresh-dot' }), 'At any time in a ride'), h('li', {}, h('i', { class: 'late-dot' }), `After ${kjText(work)}`)),
    ...x.map(d => { const a = fresh.best[d]!, b = now.best[d]!, drop = Math.round(100 - b.share); return h('div', { class: 'fresh-row' }, h('b', {}, `Best ${WORD[d]}`),
      h('span', { class: 'fresh-track', 'aria-hidden': 'true' }, h('i', { class: 'fresh-line', style: `left:${at(b.watts)}%;width:${at(a.watts) - at(b.watts)}%` }), h('i', { class: 'fresh-dot', style: `left:${at(a.watts)}%` }), h('i', { class: 'late-dot', style: `left:${at(b.watts)}%` })),
      h('span', { class: 'fresh-watts' }, `${watts(a.watts)} → ${watts(b.watts)}`), h('strong', {}, drop > 0 ? `${drop}% lower` : 'No drop')) }))
}

/** The part of the page above the history: what late means, and how power changes with work. */
export function durabilityPart(width: number, render: () => void): Kid[] {
  const { indoor, pool, levels } = levelsOf(), work = lateWork(), use = (kj: number | undefined) => { setLateWork(kj); render(); document.getElementById('late-work')?.focus({ preventScroll: true }) }
  const count = (kj: number) => levels.find(l => l.kj === kj)?.rides ?? 0, now = levels.find(l => l.kj === work), fresh = levels[0]
  const amount = h('select', { id: 'late-work', change: () => use(Number(amount.value)) }, ...workChoices(levels.at(-1)?.kj ?? 0).map(v => h('option', { value: v, selected: v === work }, `${kjText(v)} · ${plural(count(v), 'ride')}`)))
  const time = h('select', { 'aria-label': 'Period', change: () => { view.days = Number(time.value) as 84 | 365; render() } }, h('option', { value: 365, selected: view.days === 365 }, 'Last 12 months'), h('option', { value: 84, selected: view.days === 84 }, 'Last 12 weeks'))
  const where = h('select', { 'aria-label': 'Ride setting', change: () => { view.indoor = where.value === 'in'; render() } }, h('option', { value: 'in', selected: indoor }, 'Indoor rides'), h('option', { value: 'out', selected: !indoor }, 'Outdoor rides'))
  const five = now?.best[300], drop = five ? Math.round(100 - five.share) : 0, cell = (l: DurableLevel, x: Durable) => { const b = l.best[x]; return h('td', {}, ...(b ? [h('a', { href: go(`ride/${encodeURIComponent(b.ride.id)}/profile/${l.kj ? `work-${l.kj}-${x}` : x}`), title: `${day(b.ride.date, true)}, ${b.ride.name}` }, h('b', {}, watts(b.watts))), l.kj > 0 && h('small', {}, `${Math.round(b.share)}%`)] : [])) }
  // Every 500 kJ keeps the table short. The chosen amount is always in it.
  const shown = levels.filter(l => l.kj % 500 === 0 || l.kj === work)
  return [h('section', { class: 'durable' }, h('h2', {}, 'What counts as late'),
    h('div', { class: 'durable-choice' }, h('label', { class: 'training-field' }, 'Late in a ride means after', amount), lateChosen() && h('button', { type: 'button', class: 'more', id: 'late-suggested', click: () => use(undefined) }, 'Use the suggested amount')),
    h('p', {}, `${workMeaning(work)} Your choice applies to every page.${lateChosen() ? '' : ' This amount is suggested from your FTP and from how much work your rides usually reach.'}`)),
    h('section', { class: 'durable' }, h('div', { class: 'durable-heading' }, h('h2', {}, `Best power at any time and after ${kjText(work)}`), h('div', { class: 'durable-controls' }, time, where)),
      ...(levels.length < 2 || !fresh ? [note(`No ${indoor ? 'indoor' : 'outdoor'} rides in this period have power after 250 kJ of work. Try another period or setting.`)] : [
        five ? h('p', {}, h('b', {}, `After ${kjText(work)}, your best 5 minutes was ${watts(five.watts)}. `), drop > 0 ? `That is ${drop}% below your best 5 minutes at any time, ${watts(fresh.best[300]!.watts)}.` : 'That is also your best 5 minutes at any time.', five.hard >= 60 ? ` You had already spent ${Math.round(five.hard / 60)} minutes above your FTP on that ride.` : '')
          : h('p', {}, `No ${indoor ? 'indoor' : 'outdoor'} ride in this period has 5 minutes after ${kjText(work)} of work.`),
        now && fresh && Object.keys(now.best).length > 0 && freshAndLate(fresh, now, work),
        h('h3', {}, 'Power as the work adds up'), picture(levels, work, width, use),
        h('ul', { class: 'key' }, ...DURABLE.map(x => h('li', {}, h('i', { class: `durable-key ${LINE[x]}` }), `Best ${WORD[x]}`)), h('li', {}, h('i', { class: 'durable-key few' }), `Fewer than ${FEW} rides`)),
        h('p', { class: 'note' }, 'Each dot is your strongest effort that started after that much work, compared with your strongest at any time. Select an amount in the chart to use it.'),
        h('div', { class: 'durable-table' }, h('table', {}, h('thead', {}, h('tr', {}, h('th', {}, 'After'), ...DURABLE.map(x => h('th', {}, WORD[x])), h('th', {}, 'Rides'))),
          h('tbody', {}, ...shown.map(l => h('tr', { class: l.kj === work ? 'on' : '' }, h('th', { scope: 'row' }, l.kj ? kjText(l.kj) : 'Any time'), ...DURABLE.map(x => cell(l, x)), h('td', {}, String(l.rides))))))),
        pool.reset && h('p', { class: 'note' }, `Rides from before your power meter change on ${day(pool.reset, true)} are left out.`)]),
      h('details', { class: 'better-method' }, h('summary', {}, 'How to read this'),
        h('p', {}, 'A drop can mean that you were tired, or that you did not try a hard effort that late in a ride. To find out, ride a hard 5 or 20 minutes near the end of a long ride.'),
        h('p', {}, 'The same amount of work is more tiring when you rode it hard. In 14 professional cyclists, five 8-minute efforts above critical power lowered short-effort power even though they were less total work than a long easy ride. Compare rides with a similar kind of effort before the late one. ', h('a', { href: 'https://doi.org/10.1002/ejsc.12077', target: '_blank', rel: 'noopener noreferrer' }, 'Read the study')),
        h('p', {}, 'Field studies with professionals often look at power after 1,000 to 3,000 kJ. Most of the 21 studies in a recent review were with professional or young elite cyclists, so there is no standard amount for other riders. Choose one that matches your events. ', h('a', { href: 'https://doi.org/10.1007/s00421-025-05885-0', target: '_blank', rel: 'noopener noreferrer' }, 'Read the review'))))]
}
