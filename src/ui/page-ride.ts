// One ride: what stood out, the ride from start to finish, and how it compares with earlier rides.
import { modelEfforts } from '../calc/power-estimates.ts'
import { afterWork, DURABLE, WORK_STEP } from '../calc/durability.ts'
import type { RideSummary } from '../calc/evaluate.ts'
import { beforeRide } from '../calc/ride-review.ts'
import { median } from '../calc/stats.ts'
import { canCount, day, whyNot } from '../words.ts'
import { climbLink } from './climb-links.ts'
import { h } from './dom.ts'
import { gradeKey, profile } from './draw-climb.ts'
import type { Curve } from './draw-power.ts'
import { curve, powerCurve } from './draw-power.ts'
import { rideLead } from './ride-lead.ts'
import { roadFacts, routePart } from './routes.ts'
import { rideReview } from './ride-review.ts'
import { rideMap } from './ride-map.ts'
import { rideWeek } from './ride-week.ts'
import type { RideControl, Stretch } from './draw-ride.ts'
import { amongChart, blockStretches, INTENSITY, rideChart, zoneChart, zoneShares } from './draw-ride.ts'
import { KIND, kindOf } from './draw.ts'
import { bpm, clock, daysBetween, distance, height, hours, rode, watts } from './format.ts'
import { sourceLine } from './own.ts'
import { isMinor, isTimed, shareOf, timesOf, visited } from './page-rides.ts'
import { workoutPart } from './page-workouts.ts'
import type { Kid, Page } from './shared.ts'
import { figures, go, hero, note, part, place, plural, table } from './shared.ts'
import { fastestOf, loaded, markRace, roadOf, state } from './state.ts'

const short = (secs: number) => secs < 60 ? `${secs} seconds` : `${secs / 60} min`
const listed = (x: string[]) => x.length < 2 ? x.join('') : `${x.slice(0, -1).join(', ')}${x.length > 2 ? ',' : ''} and ${x.at(-1)}`

/** Links to the parts of the page. The address is left alone, since it names the ride. */
function jumps(parts: [string, HTMLElement][]): HTMLElement {
  let quiet = 0; const mark = (i: number) => buttons.forEach((b, k) => { if (k === i) b.setAttribute('aria-current', 'true'); else b.removeAttribute('aria-current') })
  const buttons: HTMLElement[] = parts.map(([name, el], k) => h('button', { type: 'button', click: () => { quiet = performance.now() + 1200; mark(k); el.scrollIntoView({ behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' }); const t = el.querySelector('h2')!; t.tabIndex = -1; t.focus({ preventScroll: true }) } }, name))
  const seen = new Set<Element>(), watch = new IntersectionObserver(list => { for (const e of list) if (e.isIntersecting) seen.add(e.target); else seen.delete(e.target); if (performance.now() > quiet) mark(parts.findIndex(p => seen.has(p[1]))) }, { rootMargin: '-80px 0px -55% 0px' })
  parts.forEach(([, el]) => { el.classList.add('ride-part'); watch.observe(el) })
  return h('div', { class: 'ride-jumps', role: 'group', 'aria-label': 'Parts of this page' }, ...buttons)
}

/** A file does not say whether a ride was a race, and a race counts as a hard day in the plan. */
function raceMark(r: RideSummary, redraw: () => void) {
  const wrong = h('span', { role: 'alert' }), input = h('input', { type: 'checkbox', id: 'ride-race', checked: r.race, change: () => {
    if (markRace(r.id, input.checked)) { redraw(); document.getElementById('ride-race')?.focus({ preventScroll: true }) } else { input.checked = r.race; wrong.textContent = 'This browser could not save the change.' }
  } })
  return h('p', { class: 'ride-race' }, h('label', {}, input, 'This was a race'), wrong)
}

export function ridePage(id: string, width: number, redraw: () => void, profileEffort?: string): Page {
  const { rides, result } = loaded(), index = rides.findIndex(v => v.id === id), r = rides[index], back = h('a', { class: 'back ride-back', href: go(profileEffort !== undefined ? 'better/profile' : 'rides') }, profileEffort !== undefined ? 'Fitness profile' : 'All rides')
  if (!r) return { hero: hero('ink', back, h('h1', {}, 'Ride not found'), h('p', { class: 'lead' }, 'It may belong to a different rider.')), body: [] }
  visited(id)
  // Newest rides come first in the list.
  const later = rides.slice(0, index).findLast(v => !isMinor(v)), before = rides.slice(index + 1).find(v => !isMinor(v)), f = r.facts, kind = kindOf(r), color = { race: 'red', workout: 'green', easy: 'blue' }[kind]
  const step = (v: RideSummary | undefined, name: string, css: string) => v ? h('a', { href: go(`ride/${v.id}`), class: css, 'aria-label': `${name}: ${v.name}, ${day(v.date, true)}` }, name) : null
  const links = h('div', { class: 'ride-top' }, back, r.date < state.source.today && h('a', { class: 'history-link', href: go('replay/' + r.date) }, 'Replay this morning'), h('nav', { class: 'ride-steps', 'aria-label': 'Other rides' }, step(before, 'Previous ride', 'prev'), step(later, 'Next ride', 'next'))), title = h('div', {}, h('h1', { class: r.name.length > 34 ? 'ride-long' : '' }, r.name), h('p', { class: 'ride-lead' }, [KIND[kind], place(r), new Date(`${r.date}T00:00:00Z`).toLocaleDateString('en-US', { weekday: 'long', month: 'long', day: 'numeric', year: 'numeric', timeZone: 'UTC' })].join(', ')), state.source.own && sourceLine(id) && h('p', { class: 'ride-lead' }, sourceLine(id)), raceMark(r, redraw)), band = (...f: [string, string][]) => hero(color, links, h('div', { class: 'ride-band-row' }, title, figures(...f)))
  const ends = h('nav', { class: 'ride-ends', 'aria-label': 'Previous and next ride' }, ...[[before, 'Previous ride', 'prev'], [later, 'Next ride', 'next']].map(([v, name, css]) => v ? h('a', { href: go(`ride/${(v as RideSummary).id}`), class: css as string }, h('span', {}, name as string), h('b', {}, (v as RideSummary).name), h('span', {}, `${day((v as RideSummary).date, true)}, ${hours((v as RideSummary).minutes)}`)) : h('span')))
  if (kind === 'workout' && r.intervalTag) {
    title.append(h('p', { class: 'ride-lead' }, `Intervals.icu tag · ${r.intervalTag}. `,
      f?.workout ? `Power shows ${f.workout.label}.` : f ? 'Develo could not identify a repeat pattern in the power data.' : 'No power data to check the repeats.'))
  }
  if (r.notRidden) title.append(h('p', { class: 'ride-lead' }, `Intervals.icu linked this ride to the planned workout “${r.notRidden}”. The recording does not show that workout, so its name and tags are not used here.`))
  const ride = f ?? r.basics
  if (!ride) return { hero: band([hours(r.minutes), 'time']), body: [note('Only the time of this ride is known.'), rideWeek(r, rides), ends] }

  const earlier = rides.filter(v => v.facts && beforeRide(v, r)), near = earlier.filter(v => v.indoor === r.indoor && daysBetween(v.date, r.date) <= 90), workout = r.race || r.commute ? null : f?.workout ?? null
  // Blue against gold, so the two lines stay apart for every kind of ride. The earlier best is also dashed.
  const mine: Curve = { name: 'Best of this ride', css: 'easy', points: (f?.efforts ?? []).map(e => ({ secs: e.secs, watts: e.watts, note: r.name })) }, best = curve(`Best in the 90 days before, ${place(r)}`, 'gold', near), beat = mine.points.filter(p => (best.points.find(q => q.secs === p.secs)?.watts ?? Infinity) < p.watts)
  const timed = isTimed(r), climbs = r.climbs.map(c => { const road = roadOf(c); return { c, road, times: road && timed ? timesOf(road).map(t => t.climb.secs) : [] } }), known = climbs.filter(k => k.road).sort((a, b) => b.c.gain - a.c.gain)
  // Resolve the link against this recording, never against times or watts from the URL.
  const duration = Number(profileEffort)
  const model = [180, 420, 720].includes(duration) ? modelEfforts(r).find(e => e.secs === duration) : undefined
  // A link can name the length of the effort too. Without one it is 5 minutes.
  const [kj, length] = profileEffort?.startsWith('work-') ? profileEffort.slice(5).split('-').map(Number) : [], work = kj ?? 0, span = DURABLE.find(s => s === length) ?? 300
  const after = work > 0 && work % WORK_STEP === 0 ? afterWork(r, span)[work / WORK_STEP] : undefined
  const stretches: Stretch[] = [...(workout ? blockStretches(workout.blocks, workout.blocks.some(b => b.reps > 1)) : []), ...climbs.map(({ c, road }): Stretch => ({ kind: 'climb', name: road?.name ?? `${height(c.gain)} climb`, start: c.start, secs: c.secs, watts: c.watts, hr: c.hr, gain: c.gain, grade: 100 * c.gain / c.meters })),
    ...(f?.efforts ?? []).filter(e => e.secs === duration || [60, 300, 1200].includes(e.secs) && e.secs < ride.secs * 0.8).map((e): Stretch => ({ kind: 'best', name: `Best ${short(e.secs)}`, start: e.start, secs: e.secs, watts: e.watts, hr: NaN }))]

  if (model) stretches.push({ ...model, kind: 'best', name: `Best ${short(model.secs)}`, hr: NaN })
  if (after) stretches.push({ ...after, kind: 'best', workKj: work, hr: NaN, name: `${short(span)} after ${work.toLocaleString('en-US')} kJ` })
  const linked = stretches.find(k => k.kind === 'best' && (after ? k.workKj === work : k.secs === duration))
  // Attempts are listed newest first, and laps of this ride count too.
  const lead = rideLead(r, rides, timed ? known.map(k => { const all = timesOf(k.road!), at = all.findIndex(t => t.climb === k.c); return { name: k.road!.name, secs: k.c.secs, earlier: all.slice(at + 1).map(t => t.climb.secs) } }) : [], timed ? roadFacts(r, rides) : null)
  const noun = `${r.indoor ? 'indoor' : 'outdoor'} ${{ race: 'race', workout: 'workout', easy: 'ride' }[kind]}`, alike = earlier.filter(v => kindOf(v) === kind && v.indoor === r.indoor && !isMinor(v) && daysBetween(v.date, r.date) <= 365)
  const zoned = alike.filter(v => v.ftp > 0)
  const usual = r.ftp > 0 && zoned.length >= 5 ? (all => all[0]!.map((_, i) => median(all.map(z => z[i]!))))(zoned.map(v => zoneShares(v.facts!, v.ftp))) : null
  const card = ({ c, road, times }: typeof known[number]) => {
    const fast = Math.min(...times), won = c.secs <= fast
    const attempt = road!.times.find(t => t.climb === c), other = fastestOf(timesOf(road!).filter(t => t !== attempt))
    return h('a', { class: 'climb', href: climbLink(road!, attempt, other) }, profile(c, 320, 96), h('span', { class: 'name' }, h('b', {}, road!.name), [distance(c.meters), ...(road!.named ? [height(c.gain)] : []), `${(100 * c.gain / c.meters).toFixed(1)}%`].join(', ')), timed && figures([clock(c.secs), 'time'], [watts(c.watts), 'average']), timed && h('span', { class: `rank${won && times.length > 1 ? ' best' : ''}` }, times.length === 1 ? 'The only time on this climb' : won ? `Fastest of ${times.length}` : `${clock(c.secs - fast)} off your best of ${clock(fast)}`))
  }
  const against = result?.comparisons[0]!, row = against?.rides.find(v => v.id === id)

  const control: RideControl = {}, side = rideReview(r, rides, stretches, control)
  const rail = side && width >= 930 ? Math.max(320, Math.round(width * .29)) : 0
  const chartWidth = rail ? width - rail - 32 : width
  const map = timed ? rideMap(r, chartWidth, control) : null
  const chart = rideChart(ride.trace, ride.secs, chartWidth, [], { review: control, stretches, untimed: !timed, whole: f ? { watts: f.watts, hr: f.hr } : undefined, ftp: r.ftp > 0 ? r.ftp : undefined })
  if (linked) control.select?.(linked)
  const layout = h('div', { class: 'ride-review', style: rail ? `grid-template-columns:minmax(0,1fr) ${rail}px` : undefined },
    h('div', {}, map, chart, ride.trace.feet.some(v => Number.isFinite(v)) && h('p', { class: 'note' }, `${f ? 'Drag across the chart to zoom in on a part of the ride. ' : ''}The filled shape is the elevation.${climbs.length ? ' Climbs are colored by how steep they are on average, and everything between them is green, downhill included.' : ''}${map ? ' The dot on the map is the place under the cursor, also while the replay runs.' : ''}${f && !ride.trace.sharp ? ' A light band behind the power line reaches from the lowest to the highest 5 seconds around each point.' : ''}`), climbs.length > 0 && gradeKey()), side)
  layout.addEventListener('keydown', e => {
    if (e.key !== 'Escape' || !(e.target instanceof HTMLButtonElement) || !e.target.matches('.ride-parts button, .review-row, .ride-unzoom')) return
    e.preventDefault()
    const button = e.target
    control.select?.()
    if (!button.isConnected) chart.querySelector<HTMLElement>('.ride-parts button, .ride-trace')?.focus({ preventScroll: true })
  })
  const titleRow = h('div', { class: 'review-heading' }, h('h2', {}, 'Ride review'),
    f && h('span', {}, [r.ftp > 0 && `Normalized power at ${Math.round(100 * f.np / r.ftp)}% of your FTP, ${watts(r.ftp)} at the time`,
      `${Math.round(f.kj).toLocaleString('en-US')} kJ of work`].filter(Boolean).join(' · ')))
  const parts: [string, HTMLElement][] = [['Ride review', h('section', {}, titleRow, layout)]]
  const next = rideWeek(r, rides)
  if (next) parts.push(['Your week', next])
  if (workout) parts.push(['Intervals', workoutPart(r, workout, earlier, width)])
  const land = f?.terrain ?? []
  const route = timed && routePart(r, width); if (route) parts.push(['This route', route])
  if (known.length || land.length > 1) parts.push([known.length ? `Climbs, ${known.length}` : 'Terrain', part(known.length ? 'Climbs' : 'Terrain', h('div', { class: 'ride-climbs' }, known.length > 0 && h('div', {}, h('div', { class: 'grid' }, ...known.slice(0, 6).sort((a, b) => a.c.start - b.c.start).map(card)), known.length > 6 ? h('details', { class: 'ride-rest' }, h('summary', {}, `${plural(known.length - 6, 'smaller climb')}`), h('div', { class: 'grid' }, ...known.slice(6).sort((a, b) => a.c.start - b.c.start).map(card))) : null),
    land.length > 1 && h('div', { class: 'ride-terrain' }, table(['', 'Time', 'Power', 'Heart rate'], land.map(t => [{ climb: 'Climbs', flat: 'Flat', descent: 'Descents' }[t.kind], clock(t.secs), watts(t.watts), Number.isFinite(t.hr) ? bpm(t.hr) : 'Not known'])))))])
  const pair = !!f && width >= 1000 && r.ftp > 0, half = pair ? (width - 48) / 2 : width
  if (f && r.ftp > 0) parts.push(['Power zones', part('Power zones', h('ul', { class: 'key' }, h('li', {}, h('i', { class: 'dot easy' }), 'This ride'), usual && h('li', {}, h('i', { class: 'ride-tickmark' }), `Middle of your ${plural(zoned.length, noun)} in the year before`)), zoneChart(zoneShares(f, r.ftp), usual, f.secs, r.ftp, half), note(`The zones are shares of ${Math.round(r.ftp)} W, your FTP before this ride. Every second counts toward one zone, so short surges and rests are included.`))])
  if (f) parts.push(['Best power', part('Best power', h('p', {}, !near.length ? 'There are no earlier rides from the 90 days before to compare with.' : beat.length ? `You beat your best from the 90 days before for ${listed(beat.map(p => short(p.secs)))}.` : 'You did not beat your best from the 90 days before.'), h('div', { class: 'ride-best' }, powerCurve(best.points.length ? [best, mine] : [mine], half)))])
  // The same measure as on the rides page, so a ride sits at the same place in both pictures.
  const close = alike.filter(v => shareOf(v) > 0), own = shareOf(r)
  if (f && own > 0 && close.length >= 3) parts.push(['Similar rides', part(`Earlier ${noun}s`, h('p', {}, `The intensity was ${Math.round(100 * own)}% of your FTP, higher than in ${close.filter(v => shareOf(v) < own).length} of your ${plural(close.length, noun)} from the year before. This ride was longer than ${close.filter(v => v.facts!.secs < f.secs).length} of them.`), amongChart(close.map(v => ({ minutes: v.facts!.secs / 60, share: shareOf(v), href: go(`ride/${v.id}`), title: v.name, note: `${day(v.date, true)}, ${hours(v.facts!.secs / 60)}. ${Math.round(100 * shareOf(v))}% of FTP, ${watts(v.facts!.np)}.` })), { minutes: f.secs / 60, share: own }, width), note(`${INTENSITY} Hard stretches count for more in normalized power. Select a dot to open that ride.`))])
  const intro = (!!lead || !f) && h('div', { class: 'ride-first' },
    lead && h('p', { class: 'ride-lead-line' }, lead.lead), !!lead?.rest.length && h('p', {}, lead.rest.join(' ')),
    !f && h('p', {}, `There is no power data for this ride.${timed ? '' : ' It was not saved every second, so times along the way and on climbs are left out.'}`))
  const body: Kid[] = [intro, parts.length > 1 && jumps(parts), ...(pair ? parts.flatMap(([name, el], i) => name === 'Power zones' ? [h('div', { class: 'ride-pair' }, el, parts[i + 1]![1])] : name === 'Best power' ? [] : [el]) : parts.map(p => p[1])),
    f && row && against && h('p', { class: 'note' }, row.counted ? `The steady parts of this ride averaged ${watts(r.watts)} at ${bpm(r.hr)} and are part of the past-year comparison of steady-ride power. ` : canCount(row, against) ? `This ride can count in the past-year comparison of steady-ride power from the update on ${canCount(row, against)}. ` : `This ride is not in the past-year comparison of steady-ride power. Reason: ${whyNot(row, against).replace(/^./, c => c.toLowerCase())}. `, h('a', { href: go('better') }, 'See the comparison')), ends]
  return { hero: band([timed && Math.abs(ride.secs / 60 - r.minutes) < 1.5 ? clock(ride.secs) : hours(r.minutes), 'time'], [rode(ride.miles), 'distance'], ...(f ? [[watts(f.np), 'normalized power'], [watts(f.watts), 'average power']] as [string, string][] : []), [bpm(ride.hr), 'heart rate']), body }
}
