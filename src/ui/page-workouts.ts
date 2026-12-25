// Workouts: every kind at the top, and one kind at a time below, with the latest against any other session.
import { fromAccount } from './own.ts'
import { intervalRide } from '../calc/interval-tags.ts'
import { intervalHistory } from './interval-history.ts'
import { groupBy } from '../calc/stats.ts'
import type { RideSummary } from '../calc/evaluate.ts'
import { fade, workoutPower } from '../calc/workouts.ts'
import type { Workout } from '../calc/workouts.ts'
import { day, month } from '../words.ts'
import { h } from './dom.ts'
import { intervals, sessions, shape, type Line } from './draw-work.ts'
import { bpm, daysBetween, watts } from './format.ts'
import type { Page } from './shared.ts'
import { figures, go, hero, note, part, place } from './shared.ts'
import { loaded, state } from './state.ts'

export const kindName = (k: string) => /^\d+\/\d+$/.test(k) ? k.replace('/', ' seconds on, ') + ' off' : /^\d+(?:\.\d+)? min$/.test(k) ? `${k.replace(' min', '-minute')} intervals` : k

export const evenness = (w: Workout) => { const f = fade(w), n = w.blocks.map(b => b.reps); if (Math.max(...n) > 1 && n.at(-1)! < n[0]!) return `finished ${n.at(-1)} repeats in the last set, against ${n[0]} in the first`; return Math.abs(f) < 1 ? 'held even to the end' : f > 0 ? `dropped ${f.toFixed(0)}% from first to last` : `rose ${(-f).toFixed(0)}% from first to last` }

export const blocks = (r: RideSummary) => r.facts!.workout!.blocks.map(b => b.w)

const set = (r: RideSummary) => r.facts!.workout!, power = (r: RideSummary) => Math.round(workoutPower(set(r))), unitOf = (k: string) => ['30/15', '30/30', '40/20', '20/40', '4 x 6 s', '3 x 30 s'].includes(k) ? 'set' : 'interval'
const beats = (r: RideSummary) => set(r).blocks.map(b => b.hr), highest = (r: RideSummary) => { const v = beats(r).filter(Number.isFinite); return v.length ? Math.max(...v) : NaN }

export function workoutPart(r: RideSummary, w: Workout, earlier: RideSummary[], width: number) {
  const like = earlier.filter(v => v.facts!.workout?.kind === w.kind && !v.race && !v.commute), last = like.find(v => v.indoor === r.indoor) ?? like[0], change = last ? Math.round(workoutPower(w) - workoutPower(set(last))) : 0
  return part(w.label, h('p', {}, `You averaged ${watts(workoutPower(w))} and ${evenness(w)}. `, last ? `That is ${change === 0 ? 'the same as' : `${Math.abs(change)} W ${change > 0 ? 'more' : 'less'} than`} ${last.indoor === r.indoor ? `last time ${place(last)}` : `last time, which was ${place(last)}`}, on ${day(last.date, true)}.` : 'This is the first one like it in your rides.'),
    intervals([...(last ? [{ name: `Last time, ${day(last.date, true)}`, end: 'Last time', css: 'earlier' as const, y: blocks(last), hr: beats(last) }] : []), { name: 'This ride', end: last && 'This ride', css: 'easy', y: blocks(r), hr: beats(r) }], width, unitOf(w.kind)))
}

/** `same` holds the sessions in the setting of the latest one, and `best` is the strongest of those: indoors and outdoors are ranked apart. */
interface Kind { kind: string; all: RideSummary[]; same: RideSummary[]; latest: RideSummary; best: RideSummary }
const gap = (n: number, unit = '') => n === 0 ? 'Same' : `${n > 0 ? '+' : '−'}${Math.abs(n)}${unit}`

/** Watts between two sessions, rounded once. */
const apart = (a: RideSummary, b: RideSummary) => Math.round(workoutPower(set(a)) - workoutPower(set(b)))

/** What is open is kept in the address, so going back from a ride returns to the same comparison. */
const decode = (s: string) => { try { return decodeURIComponent(s) } catch { return s } }
const opened = () => { const [, , kind = '', id = ''] = location.hash.split('/'); return { kind: decode(kind), id: decode(id) } }
const keep = (kind: string, id = '') => history.replaceState(null, '', go(['workouts', encodeURIComponent(kind), ...(id ? [encodeURIComponent(id)] : [])].join('/')))

export function workoutsPage(width: number): Page {
  const all = loaded().rides.filter(intervalRide), done = all.filter(r => r.facts?.workout)
  const log = all.some(r => r.intervalTag) ? intervalHistory(all) : null
  if (!all.length) return { hero: hero('green', h('h1', {}, 'Workouts'), h('p', { class: 'lead' }, 'No interval workouts have been found yet.')), body: [
    part('Workouts that can be found', h('p', {}, `Develo looks for repeated efforts in your power data${fromAccount() ? ' and includes rides you tag as intervals on intervals.icu' : ''}.`), h('div', { class: 'workouts-examples' }, ...EXAMPLES.map(([name, b]) => h('div', {}, shape(b), name))))] }
  const latest = all[0]!
  const lead = latest.facts?.workout
    ? `Your latest workout was ${set(latest).label} at ${watts(power(latest))} on ${day(latest.date, true)}.`
    : `You tagged your latest workout on ${day(latest.date, true)} as ${latest.intervalTag}.`
  const heading = hero('green', h('h1', {}, 'Workouts'), h('p', { class: 'lead workouts-lead' }, lead),
    figures([String(all.length), all.length === 1 ? 'workout' : 'workouts'],
      [String(all.filter(r => daysBetween(r.date, state.source.today) < 91).length), 'in the last 3 months'],
      [String(done.length), 'with measured repeats']))
  if (!done.length) return { hero: heading, body: [log] }
  const kinds: Kind[] = [...groupBy(done, r => set(r).kind)].map(([kind, all]) => ({ kind, all, same: all.filter(r => r.indoor === all[0]!.indoor) })).map(k => ({ ...k, latest: k.all[0]!, best: k.same.reduce((a, r) => workoutPower(set(r)) > workoutPower(set(a)) ? r : a) }))
  let now = kinds.find(k => k.kind === opened().kind) ?? kinds.find(k => k.all.length > 1) ?? kinds[0]!, seen = 6

  const tiles = kinds.map(k => h('button', { type: 'button', class: 'workouts-tile', 'aria-pressed': String(k === now), click: () => { now = k; seen = 6; keep(k.kind); tiles.forEach((t, i) => t.setAttribute('aria-pressed', String(kinds[i] === now))); update(); bringUp() } },
    shape(set(k.latest).blocks), h('span', { class: 'workouts-name' }, kindName(k.kind)), h('b', {}, watts(power(k.latest))),
    h('span', {}, k.all.length === 1 ? `Done once, ${place(k.latest)}` : k.same.length === 1 ? `First one ${place(k.latest)}` : k.latest === k.best && !level(k) ? `Your strongest of ${k.same.length} ${place(k.latest)}` : apart(k.best, k.latest) === 0 ? `Level with your strongest of ${k.same.length} ${place(k.latest)}` : `${apart(k.best, k.latest)} W below your strongest of ${k.same.length} ${place(k.latest)}`), h('span', { class: 'workouts-when' }, day(k.latest.date, true))))

  const area = h('div', { class: 'workouts-area' })
  // On a phone the kinds fill the screen, so choosing one brings its pictures into view.
  const bringUp = () => { if (area.getBoundingClientRect().top > innerHeight * 0.6) area.scrollIntoView({ behavior: 'smooth', block: 'start' }) }
  const update = () => {
    const key = (document.activeElement as HTMLElement | SVGElement | null)?.dataset.key
    area.replaceChildren(panel(now, width, seen, id => { keep(now.kind, id); update() }, () => { seen += 20; update() }))
    if (key) area.querySelector<HTMLElement>(`[data-key="${CSS.escape(key)}"]`)?.focus({ preventScroll: true })
  }
  update()
  return { hero: heading, body: [log,
    log && h('h2', {}, 'Compare measured efforts'),
    h('div', { class: 'workouts-tiles', role: 'group', 'aria-label': 'Kinds of workouts, with the latest of each' }, ...tiles), area,
    note('Compare efforts with similar pacing and recovery. A change in power can reflect how hard you rode that day.')] }
}

function panel(k: Kind, width: number, seen: number, pick: (id: string) => void, more: () => void) {
  const { latest, best, all, same } = k, both = all.some(r => r.indoor !== latest.indoor), where = place(latest), w = set(latest), unit = unitOf(k.kind), two = width > 860, left = two ? Math.round(width * 0.58) : width, right = two ? width - left - 44 : width
  const line = (r: RideSummary, name: string, css: Line['css'], end?: string): Line => ({ name, css, end, y: blocks(r), hr: beats(r) })
  if (all.length === 1) return part(kindName(k.kind), h('p', {}, `You have done this once, on `, rideLink(latest), `. You averaged ${watts(power(latest))} and ${evenness(w)}. The next one like it can be compared with this one.`),
    h('h3', {}, `Each ${unit}`), intervals([line(latest, day(latest.date, true), 'easy')], width, unit))
  const last = same[1] ?? null, usual = latest !== best ? best : last ?? all[1]!, other = all.find(r => r.id === opened().id && r !== latest) ?? usual, called = other === best ? 'Strongest' : other === last ? 'Last time' : new Date(other.date).toLocaleDateString('en-US', { month: 'short', year: 'numeric', timeZone: 'UTC' }), full = `${other === best ? 'Strongest, ' : other === last ? 'Last time, ' : ''}${day(other.date, true)}${both ? `, ${place(other)}` : ''}`, o = set(other)
  const quick = (r: RideSummary, text: string) => h('button', { type: 'button', 'data-key': `quick-${text}`, 'aria-pressed': String(r === other), click: () => pick(r.id) }, text), dw = apart(latest, other), dh = Math.round(highest(latest) - highest(other))
  const fact = (name: string, a: string, b: string, c: string) => h('tr', {}, h('th', { scope: 'row' }, name), h('td', {}, a), h('td', {}, b), h('td', {}, c)), ends = (v: Workout) => { const f = -fade(v); return `${f < -0.5 ? '−' : f >= 0.5 ? '+' : ''}${Math.abs(f).toFixed(0)}%` }
  const beat = (r: RideSummary) => Number.isFinite(highest(r)) ? bpm(highest(r)) : 'Not recorded'
  const compared = h('div', {}, h('h3', {}, 'Latest and compared session'), h('table', { class: 'workouts-facts' }, h('thead', {}, h('tr', {}, h('td', {}), h('th', { scope: 'col', class: 'latest' }, 'Latest', rideLink(latest)), h('th', { scope: 'col', class: 'other' }, other === best ? 'Strongest' : other === last ? 'Last time' : 'Compared', rideLink(other)), h('th', { scope: 'col' }, 'Difference'))),
    h('tbody', {}, both && fact('Setting', place(latest), place(other), ''), fact('Average power', watts(power(latest)), watts(power(other)), gap(dw, ' W')), fact('First to last', ends(w), ends(o), ''),
      (Number.isFinite(highest(latest)) || Number.isFinite(highest(other))) && fact('Highest heart rate', beat(latest), beat(other), Number.isFinite(dh) ? gap(dh, ' bpm') : ''), fact(unit === 'set' ? 'Sets' : 'Intervals', String(w.blocks.length), String(o.blocks.length), gap(w.blocks.length - o.blocks.length)))),
    other.indoor !== latest.indoor && note('One was indoors and the other outdoors, so a difference can also come from the power meters, cooling, and the road.'),
    w.blocks.length !== o.blocks.length && note(`These two had a different number of ${unit}s, so their averages cover different amounts of work.`))
  const row = (r: RideSummary) => {
    const inside = [h('span', { class: 'workouts-date' }, day(r.date, true), r === latest && h('span', { class: 'workouts-role latest' }, 'Latest'), r === best && h('span', { class: 'workouts-role' }, both ? `Strongest ${where}` : 'Strongest')), h('b', {}, watts(power(r))), h('span', { class: 'workouts-even' }, `${set(r).label}, ${both ? `${place(r)}, ` : ''}${ends(set(r))} first to last`), h('span', { class: 'workouts-beat' }, Number.isFinite(highest(r)) ? bpm(highest(r)) : '')]
    return h('li', { class: r === latest ? 'latest' : r === other ? 'other' : '' }, r === latest ? h('div', { class: 'workouts-row' }, ...inside) : h('button', { type: 'button', class: 'workouts-row', 'data-key': `row-${r.id}`, 'aria-pressed': String(r === other), title: 'Compare with the latest', click: () => pick(r.id) }, ...inside), h('a', { href: go(`ride/${r.id}`), 'aria-label': `Open the ride on ${day(r.date, true)}` }, 'Open'))
  }
  const rows = all.slice(0, seen); if (!rows.includes(other)) rows.push(other)
  const each = h('div', {}, h('h3', {}, `Each ${unit}`), intervals([...same.filter(r => r !== latest && r !== other).map(r => line(r, 'Others', 'faint')), line(other, full, 'earlier', called), line(latest, `Latest, ${day(latest.date, true)}`, 'easy', 'Latest')], left, unit)),
    time = h('div', {}, h('h3', {}, 'Average power over time'), all.length > 2 && note('Select a dot to compare that session with the latest.'), sessions(all.map(r => ({ id: r.id, date: r.date, watts: workoutPower(set(r)), role: r === latest ? 'latest' : r === other ? 'picked' : 'other', best: r === best, indoor: r.indoor, label: `${day(r.date, true)}, ${place(r)}, ${set(r).label}, ${watts(power(r))}. ${r === latest ? 'Latest' : 'Compare with the latest'}.`, tip: [h('b', {}, watts(power(r))), h('br'), `${day(r.date, true)}, ${set(r).label}${both ? `, ${place(r)}` : ''}`, h('br'), r === latest ? 'Latest' : r === other ? 'Compared now' : 'Select to compare'] })), left, pick)),
    list = h('div', {}, h('h3', {}, 'Sessions'), h('ul', { class: 'workouts-list' }, ...rows.map(row)), all.length > seen && h('button', { type: 'button', class: 'more', 'data-key': 'more', click: more }, `Show more (${all.length - seen})`))
  return h('section', {}, h('h2', {}, kindName(k.kind)), h('p', {}, `Done ${all.length === 2 ? 'twice' : `${all.length} times`} since ${month(all.at(-1)!.date)}. ${latest === best && !level(k) ? same.length === 1 ? `Your latest is the first one ${where}` : `Your latest is your strongest ${where}, ${dw > 0 && other === last ? `${dw} W above last time` : `at ${watts(power(latest))}`}` : apart(best, latest) === 0 ? `Your latest is level with your strongest ${where}` : `Your latest was ${apart(best, latest)} W below your strongest ${where}`}. Your power ${evenness(w)}.`),
    same.length > 2 && h('div', { class: 'pills workouts-pills', role: 'group', 'aria-label': 'Compare the latest with' }, h('span', {}, 'Compare the latest with'), best !== latest && quick(best, 'Strongest'), last && last !== best && quick(last, 'Last time'), latest === best && same.length > 2 && second(k) !== last && quick(second(k), 'Second strongest'), same.length > 3 && quick(same.at(-1)!, 'First')),
    two ? h('div', { class: 'workouts-two', style: `grid-template-columns:${left}px ${right}px` }, h('div', {}, each, time), h('div', {}, compared, list)) : h('div', {}, each, compared, time, list))
}
/** Another session has the same average to the nearest watt. */
const level = (k: Kind) => k.same.some(r => r !== k.best && apart(k.best, r) === 0)
const second = (k: Kind) => k.same.filter(r => r !== k.best).reduce((a, r) => power(r) > power(a) ? r : a)
const rideLink = (r: RideSummary) => h('a', { href: go(`ride/${r.id}`) }, day(r.date, true))
const plain = (n: number, secs: number, rest: number, reps = 1) => Array.from({ length: n }, (_, i) => ({ start: i * (secs + rest), secs, w: 0, hr: 0, reps }))
const EXAMPLES: [string, ReturnType<typeof plain>][] = [['4 x 8 minutes', plain(4, 480, 120)], ['8 x 2 minutes', plain(8, 120, 120)], ['30 seconds on, 15 off', plain(3, 585, 180, 13)]]
