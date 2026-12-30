// "How fast would you ride it?": famous climbs and the rider's own routes, ridden by a virtual rider with the power from the rider's own rides.
import { climbingOf, climbsOn, courseFrom, DAY, fitRider, guess, MODEL, powerCurve, rangeOf, rideCourse, wholeClimb, type Course, type Ridden } from '../calc/course.ts'
import type { Climb } from '../calc/climbs.ts'
import type { RideSummary } from '../calc/evaluate.ts'
import { timeOver } from '../calc/routes.ts'
import { mostlySame } from '../calc/track.ts'
import { MOST_BYTES, readRoute } from '../files/route.ts'
import { day } from '../words.ts'
import './css/course.css'
import { climbLink } from './climb-links.ts'
import { climbMap } from './climb-map.ts'
import { landCredits, landLine } from './climb-land.ts'
import { player, type Attempt as Played } from './climb-play.ts'
import { climb3d } from './climb3d.ts'
import { addCourse, firstGuess, ownCourses, removeCourse } from './courses.ts'
import { countStep } from './count.ts'
import { h } from './dom.ts'
import { climbPlace, explorer, framed, gradeKey, steepest } from './draw-climb.ts'
import { planTime } from './draw-plan.ts'
import { clock, distance, height, watts } from './format.ts'
import { EXAMPLE, keepNumbers, keptNumbers } from './numbers.ts'
import { numbersForm, riderFrom, typed, type Rider } from './numbers-form.ts'
import { quarters } from './page-climbs.ts'
import type { Replay } from './replay-settings.ts'
import { setRider, units } from './settings.ts'
import { figures, go, hero, note, part, pills, plural, table, type Page } from './shared.ts'
import { fastest, loaded, state, type Loaded, type Road } from './state.ts'
import { riderWeight } from './weight.ts'

interface Item { id: string; name: string; place: string; course: Course; own: boolean }
interface Famous { id: string; name: string; place: string; meters: number; road: [number, number, number][] }
let famous: Item[] | null = null, asked = false
const item = (id: string, name: string, place: string, meters: number, road: readonly [number, number, number][], own: boolean): Item[] => { const course = courseFrom(name, road, meters); return course ? [{ id, name, place, course, own }] : [] }
/** The roads come in a file of their own, which is only read for these pages. */
function loadFamous(then: () => void) { if (asked) return; asked = true; void import('../famous.json').then(m => { famous = (m.default as unknown as Famous[]).flatMap(c => item(c.id, c.name, c.place, c.meters, c.road, false)); then() }, () => { asked = false }) }
/** One of the famous roads, for the welcome page. Null when it could not be read. */
export function famousCourse(id: string, then: (c: Course | null) => void) { const give = () => then(famous?.find(c => c.id === id)?.course ?? null); if (famous) return give(); void import('../famous.json').then(m => { famous ??= (m.default as unknown as Famous[]).flatMap(c => item(c.id, c.name, c.place, c.meters, c.road, false)); give() }, give) }
const mine = () => ownCourses().flatMap(c => item(c.id, c.name, 'Your route', c.meters, c.road, true))

// ---- the rider ----
const weighed = () => riderWeight() ?? loaded().rides.find(r => r.weightKg)?.weightKg ?? keptNumbers()?.kg
/** Whether the times are for the person at the screen: from their own rides, or from the two numbers they entered. */
const forYou = () => state.source.own || !!typed()
const riders = new WeakMap<Loaded, Map<string, Rider>>()
function riderNow(): Rider {
  const two = typed(); if (two) return riderFrom(two)
  const all = loaded(), kg = weighed(), key = String(kg); let m = riders.get(all); if (!m) riders.set(all, m = new Map())
  let r = m.get(key); if (!r) { const fit = fitRider(all.rides, state.source.today, kg ?? 75); m.set(key, r = { fit, body: { kg: kg ?? 75, kit: MODEL.kit, cda: fit.cda }, curve: powerCurve(all.rides, state.source.today, state.source.ftp), known: kg !== undefined }) }
  return r
}
type Effort = 'full' | 'strong' | 'steady'
const EFFORTS: Record<Effort, { share: number; text: string; name: string }> = { full: { share: 1, text: 'As hard as possible', name: 'All out' }, strong: { share: .9, text: 'Strong, 90%', name: 'Strong' }, steady: { share: .75, text: 'Steady, 75%', name: 'Steady' } }
/** One road that mostly goes up is shown as a climb. Anything else is a course with climbs on the way. */
const isClimb = (c: Course) => { const long = c.meters.at(-1)!, rise = c.up.at(-1)! - c.up[0]!; return rise / long > .025 && climbingOf(c) < 1.35 * rise && long < 90_000 }
const long = (secs: number) => secs >= 3600 ? clock(Math.round(secs / 60) * 60).replace(/:00$/, '') : `${Math.round(secs / 60)} min`
/** A guess to the minute, or to ten seconds when it is short. */
export const about = (secs: number) => secs < 1500 ? clock(Math.round(secs / 10) * 10) : secs < 3600 ? `${Math.round(secs / 60)} min` : planTime(Math.round(secs / 60) / 60)

/** The rider's own fastest time on this road, when they have been there. */
interface Real { secs: number; ride: RideSummary; climb?: Climb; road?: Road }
function realTime(i: Item, whole: Climb | null): Real | null {
  if (!state.source.own) return null
  if (whole) { const road = loaded().roads.find(r => !r.indoor && mostlySame(r.climb, whole)); if (road) { const t = fastest(road); return { secs: t.climb.secs, ride: t.ride, climb: t.climb, road } } }
  const { lat, lng, meters } = i.course, all = loaded().rides.flatMap(ride => { const secs = timeOver(ride, lat, lng, meters.at(-1)!); return secs ? [{ secs, ride }] : [] }); return all.reduce<Real | null>((a, b) => !a || b.secs < a.secs ? b : a, null)
}

let problem = ''
async function take(files: FileList | null, render: () => void) {
  const f = files?.[0]; if (!f) return; problem = ''
  try {
    if (f.size > MOST_BYTES) throw new Error('This file is too large.')
    const r = readRoute(await f.text()); if (!r) throw new Error('This file holds no route. Choose a GPX or TCX file.')
    if (r.points.filter(p => Number.isFinite(p[2])).length < r.points.length / 2) throw new Error('This route has no elevations, so its climbs are not known. Export it again with elevations.')
    const course = courseFrom(r.name || f.name.replace(/\.\w+$/, ''), r.points); if (!course) throw new Error('This route is too short or too long to work out.')
    const made = addCourse(course); if (!made) throw new Error('This browser could not save the route.'); countStep('own course'); location.hash = `#/any-climb/${made.id}`
  } catch (e) { problem = e instanceof Error ? e.message : 'This file could not be read.'; render() }
}
const loader = (render: () => void) => { const input = h('input', { type: 'file', accept: '.gpx,.tcx', hidden: true, id: 'course-file', change: () => { const f = input.files; void take(f, render).then(() => { input.value = '' }) } }); return [h('button', { type: 'button', class: 'button', click: () => input.click() }, 'Load a route file'), input] }

export function coursesPage(render: () => void): Page {
  loadFamous(render); const r = riderNow(), own = mine(), cards = (all: Item[]) => h('div', { class: 'climbs-grid' }, ...all.map(i => card(i, r)))
  const small = !typed() && !loaded().rides.some(v => v.facts)
  return { title: 'Any climb', hero: hero('ink', h('a', { class: 'back', href: go('climbs') }, 'Climbs'), h('h1', {}, 'How fast would you ride it?'), h('p', { class: 'lead' }, state.source.own ? 'Pick a famous climb or load any route. A virtual you rides it, with the power from your own rides.' : typed() ? 'Pick a famous climb or load any route. A virtual you rides it, with the FTP and weight you entered.' : 'Pick a famous climb. This made-up rider rides it with the power from their own rides. Enter your FTP and weight, and it is you.'), numbersPart(render)),
    body: [small && note('There are no rides with power yet, so there is nothing to work the times out from.'), h('div', { class: 'course-load' }, ...loader(render), h('span', { class: 'note' }, 'GPX or TCX, such as a race course or a tour you plan. It stays in this browser.'), problem && h('p', { role: 'alert' }, problem)),
      own.length > 0 && part('Your routes', cards(own)), part('Famous climbs', famous ? cards(famous) : note('Opening the climbs.')), note('Times are for riding as hard as you can, alone, without wind. Roads: © OpenStreetMap contributors, under the Open Database License. Elevations: Terrain Tiles on AWS.')] }
}
/** The two numbers, for a visitor whose rides are not here. The page is drawn again when a number stands still, so a slider is not taken from the hand. */
function numbersPart(render: () => void) {
  if (state.source.own) return null
  let wait = 0; const had = typed(), form = numbersForm(had ?? EXAMPLE, n => { keepNumbers(n); clearTimeout(wait); wait = window.setTimeout(() => {
    if (!form.isConnected) return; const on = document.activeElement, id = on?.closest('.numbers-field')?.querySelector('input')?.id, slides = on instanceof HTMLInputElement && on.type === 'range'
    if (id) focused = { id, slides }; render(); refocus()
  }, 450) }); return h('div', { class: 'numbers-part' }, form)
}
let focused: { id: string; slides: boolean } | null = null
function refocus() { if (!focused) return; const box = document.getElementById(focused.id); (focused.slides ? box?.closest('.numbers-field')?.querySelector<HTMLElement>('input[type=range]') : box)?.focus({ preventScroll: true }); focused = null }

function card(i: Item, r: Rider) {
  const g = guess(i.course, r.curve, r.body, 1, r.fit.home), whole = wholeClimb(i.course, g), ok = g.power > 0
  return h('article', { class: 'climbs-card course-card' }, framed(whole), h('div', { class: 'climbs-text' }, h('div', { class: 'climbs-name' }, h('a', { class: 'climbs-link', href: go(`any-climb/${i.id}`) }, i.name), h('span', {}, i.place)),
    h('div', { class: 'course-time' }, h('b', {}, ok ? about(g.time) : 'Unknown'), h('span', {}, state.source.own ? 'for you now' : forYou() ? 'for you' : 'for this rider')),
    h('div', { class: 'climbs-facts' }, ...[[distance(whole.meters), 'long'], [height(whole.gain), 'climbing'], [`${(100 * whole.gain / whole.meters).toFixed(1)}%`, 'average']].map(([v, k]) => h('span', {}, h('b', {}, v!), k!)))))
}

let shown = '', effort: Effort = 'full', rival: 'steady' | 'strong' | 'full' | 'real' | 'none' = 'steady', part3d = -1, at = 0, view: Replay['view'] = 'space', big = false
export function coursePage(id: string, width: number, render: () => void): Page {
  loadFamous(render); const i = [...mine(), ...famous ?? []].find(v => v.id === id), back = h('a', { class: 'back', href: go('any-climb') }, 'Any climb')
  if (!i) return { hero: hero('ink', back, h('h1', {}, famous || id.startsWith('my-') ? 'Route not found' : 'Opening the climb'), famous && h('p', { class: 'lead' }, 'Routes that you load stay in the browser where you loaded them.')), body: [] }
  if (shown !== id) { shown = id; effort = 'full'; rival = 'steady'; part3d = -1; at = 0 }
  const c = i.course, r = riderNow(), one = isClimb(c), ride = (e: Effort) => guess(c, r.curve, r.body, EFFORTS[e].share, r.fit.home), g = ride(effort), hard = effort === 'full' ? g : ride('full'), whole = wholeClimb(c, g), real = realTime(i, one ? whole : null), today = state.source.today
  const meters = c.meters.at(-1)!, climbing = climbingOf(c), top = Math.max(...c.up), [lo, hi] = rangeOf(g.time, r.fit), you = forYou() ? 'you' : 'this rider'
  if (rival === effort) rival = effort === 'steady' ? 'full' : 'steady'; if (rival === 'real' && !real?.climb) rival = 'steady'

  // ---- the answer ----
  const kg = r.body.kg, pounds = units() === 'miles', K = pounds ? .45359237 : 1, wrong = h('span', { role: 'alert' })
  const weight = h('input', { type: 'number', id: 'course-weight', min: Math.round(30 / K), max: Math.round(200 / K), step: 'any', value: Math.round(10 * kg / K) / 10, change: () => { const v = weight.valueAsNumber * K; if (v >= 30 && v <= 200) { setRider(state.source.id, { weight: Math.round(100 * v) / 100 }); render(); document.getElementById('course-weight')?.focus({ preventScroll: true }) } else wrong.textContent = `Enter ${Math.round(30 / K)} to ${Math.round(200 / K)}.` } })
  const said = state.source.own && r.known ? firstGuess(state.source.id, id, today, hard.time) : null
  const answer = h('div', { class: 'course-answer' }, h('div', { class: 'course-big' }, h('span', {}, `${you === 'you' ? 'You' : 'This rider'}, ${EFFORTS[effort].text.charAt(0).toLowerCase()}${EFFORTS[effort].text.slice(1)}`), h('b', {}, about(g.time)), h('span', {}, `Likely between ${about(lo)} and ${about(hi)}`)),
    h('div', { class: 'course-choices' }, pills<Effort>('How hard', effort, Object.entries(EFFORTS).map(([k, v]): [Effort, string] => [k as Effort, v.text]), k => { effort = k; at = 0; render() }),
      h('div', { class: 'course-power' }, h('span', {}, h('b', {}, watts(g.average)), 'average power'), h('span', {}, h('b', {}, `${(g.average / kg).toFixed(1)} W/kg`), 'for the weight'), h('span', {}, h('b', {}, height(climbing / g.time * 3600)), 'climbed an hour')),
      state.source.own && h('label', { class: 'course-weight' }, `Your weight in ${pounds ? 'pounds' : 'kg'}`, weight, wrong), !r.known && h('p', { class: 'note' }, 'Your rides came without your weight. Uphill it matters as much as power, so enter it for a useful time.')))
  // ---- told against what happened ----
  const checks: HTMLElement[] = []
  if (real) {
    const link = real.road ? h('a', { href: climbLink(real.road) }, 'your climb') : h('a', { href: go(`ride/${real.ride.id}`) }, 'your ride'), power = real.climb?.watts, back = power && power > 0 ? atPower(c, power, r) : null
    checks.push(h('p', {}, h('b', {}, `You have been here: ${clock(real.secs)} on ${day(real.ride.date, true)}. `), link, '. ', said && said.on < real.ride.date ? `Before that ride, on ${day(said.on, true)}, Develo guessed ${about(said.secs)}. You were ${Math.abs(Math.round(100 * (real.secs / said.secs - 1)))}% ${real.secs <= said.secs ? 'faster' : 'slower'}. ` : '', back ? `With the ${watts(power!)} you averaged that day, the model says ${clock(back)}, which is ${off(back, real.secs)}.` : ''))
  } else if (said && state.source.own) checks.push(h('p', {}, h('b', {}, `Develo keeps this guess: ${about(said.secs)}, from ${day(said.on, true)}. `), 'After you ride it, your time appears here next to it.'))

  // ---- the ride, on the land ----
  const climbs = one ? [] : climbsOn(c, g); if (part3d < 0 || part3d >= climbs.length) part3d = Math.max(0, climbs.findIndex(v => v.gain === Math.max(...climbs.map(x => x.gain))))
  const road = one ? whole : climbs[part3d], body: Page['body'] = [numbersPart(render), answer, checks.length > 0 && h('div', { class: 'course-check' }, ...checks)]
  const stops: (() => void)[] = []
  if (!one) body.push(courseChart(c, g, climbs, width), climbs.length > 0 && coursePart(`${plural(climbs.length, 'climb')} on the way`, table(['Climb', 'From the start', 'Length', 'Climbing', 'Time', 'Power', 'Reached after'], climbs.map((v, k) => [h('button', { type: 'button', class: 'more', 'aria-pressed': String(k === part3d), click: () => { part3d = k; at = 0; render(); document.querySelector('.course-ride')?.scrollIntoView({ block: 'start' }) } }, `Climb ${k + 1}`), distance(c.meters[v.start]!), distance(v.meters), height(v.gain), clock(v.secs), watts(v.watts), long(g.secs[v.end]!)]))))
  if (road?.detail && road.detail.road.length > 1) {
    const other = (e: Effort) => { const x = ride(e); return one ? wholeClimb(c, x) : climbsOn(c, x)[part3d] }, against = rival === 'real' ? real?.climb : rival === 'none' ? undefined : other(rival as Effort)
    const runs: Played[] = [{ climb: road, name: forYou() ? 'You' : 'Now', css: 'easy' }, ...(against?.detail ? [{ climb: against, name: rival === 'real' ? 'Your best' : EFFORTS[rival as Effort].name, css: 'gold' as const }] : [])]
    const place = climbPlace(at), play = player(runs, at, { id: `${id} ${effort} ${rival} ${part3d} ${kg}`, speed: 1, resume: false }); let own = true
    stops.push(place.listen(v => { if (!own) play.seek(v) })); play.tell = v => { own = true; place.set(v); own = false; at = v }; play.tell(play.place); place.moving = () => play.playing; place.pause = () => play.pause()
    const picture = h('div', { class: 'climbs-picture' }), replay: Replay = { road: id, a: '', b: '', at: null, view, terrain: true, overlay: 'gap', speed: 1, large: big }; let close = () => {}, plain = false
    const options = { road, replay, save: () => {}, pacing: true, real: true }
    const draw = () => {
      close(); const tall = Math.min(560, Math.max(300, Math.round(width * .42))), space = view === 'space' && !plain && climb3d(runs, i.name, width, play, options), above = space ? null : climbMap(runs, play, width, tall, true, options)
      const toggle = pills<Replay['view']>('Picture of the road', space ? 'space' : 'above', [['space', '3D'], ['above', 'Map']], k => { if (k !== view) { view = k; draw() } })
      if (space) { space.resize(width, tall, true); space.unavailable = () => { if (space.isConnected) { plain = true; draw() } }; close = () => space.dispose() } else if (above) close = above.stop
      picture.replaceChildren(landLine(road, true, () => {}, render), h('div', { class: 'climbs-tools' }, plain ? h('span', { class: 'note' }, 'Map view · 3D unavailable') : toggle, ...(space ? space.tools : [])), h('div', { class: 'climbs-space' }, space || above?.el || ''), ...landCredits())
    }
    const ex = explorer(road, runs.map(v => ({ short: v.name, full: v.name, virtual: v.css === 'easy' || rival !== 'real', css: v.css, climb: v.climb })), width, place); stops.push(ex.stop)
    const rivals: [typeof rival, string][] = [...(real?.climb ? [['real', `Your best, ${clock(real.secs)}`] as [typeof rival, string]] : []), ...(['full', 'strong', 'steady'] as const).filter(e => e !== effort).map((e): [typeof rival, string] => [e, `${EFFORTS[e].name}, ${about(ride(e).time)}`]), ['none', 'Nobody']]
    draw(); body.push(h('section', { class: 'course-ride climb-replay' }, h('div', { class: 'course-head' }, h('h2', {}, one ? 'Watch it' : `Climb ${part3d + 1}, up close`), h('label', {}, 'Ride against ', h('select', { change: (e: Event) => { rival = (e.target as HTMLSelectElement).value as typeof rival; render() } }, ...rivals.map(([k, t]) => h('option', { value: k, selected: k === rival }, t))))), picture, h('div', { class: 'climbs-chart' }, ex.el, gradeKey())), quarters({ climb: road }))
    watchGone(picture, () => { close(); stops.forEach(s => s()) })
  }
  body.push(h('div', { class: 'plan-row' }, shareLink(i, g.time), i.own && h('button', { type: 'button', class: 'more', click: () => { removeCourse(id); location.hash = '#/any-climb' } }, 'Remove this route')),
    h('details', { class: 'course-how' }, h('summary', {}, 'How this is worked out, and how far off it can be'), h('p', {}, `The model rides the road in short steps. In each one your power works against gravity, rolling, and air. You push a little more uphill and less downhill, as good riders do. ${typed() ? `The power comes from the FTP of ${watts(typed()!.watts)} you entered` : `The power is the most you have held in the last 90 days for that long, or what your FTP of ${watts(state.source.ftp)} allows`}, and it falls as the ride gets longer.`),
      h('p', {}, r.fit.own ? `Your air resistance comes from your own outdoor rides. On ${plural(r.fit.rides, 'ride')} from the last year, the model was given your real power and had to find the time. Half of the times were within ${(100 * r.fit.error).toFixed(1)}%.` : typed() ? 'Without your rides, a typical air resistance is used. With them, it is fitted to you, and the range is usually narrower.' : 'There are too few outdoor rides with power and GPS to fit your air resistance, so a typical value is used. The range is wider for that reason.', ` The range above also allows ${Math.round(100 * DAY)}% for good and bad days.`),
      h('p', {}, `Thin air costs power: 6.3% for every 1,000 m in a study of eight trained athletes in a pressure chamber (`, h('a', { href: 'https://doi.org/10.1007/s00421-005-0081-9', rel: 'noopener' }, 'Wehrlin and Hallén'), `). The bike, clothes, and bottles count as ${MODEL.kit} kg. Wind, drafting, corners, heat, and stops are left out, and so are hours in the saddle before the climb.`)),
    !i.own && note('Road: © OpenStreetMap contributors, under the Open Database License. Elevations: Terrain Tiles on AWS.'))
  return { hero: hero('ink climbs-band climbs-one', h('p', { class: 'climbs-where' }, back, h('span', {}, i.place)), h('div', { class: 'climbs-head' }, h('div', { class: 'climbs-title' }, h('h1', { class: i.name.length > 32 ? 'climbs-long' : '' }, i.name)), figures([distance(meters), 'long'], [height(climbing), 'climbing'], ...(one ? [[`${(100 * climbing / meters).toFixed(1)}%`, 'average'], [`${Math.round(steepest(whole))}%`, 'steepest']] as [string, string][] : []), [height(top), 'highest point']))), body }
}
const coursePart = (title: string, ...kids: HTMLElement[]) => { const el = part(title, ...kids); el.classList.add('course-climbs'); return el }
const off = (a: number, b: number) => { const v = Math.round(1000 * (a / b - 1)) / 10; return Math.abs(v) < .1 ? 'the same' : `${Math.abs(v)}% ${v > 0 ? 'slower' : 'faster'} than you were` }
/** The time at a known average power. */
function atPower(c: Course, average: number, r: Rider): number { let p = average; for (let i = 0; i < 6; i++) { const x = rideCourse(c, p, r.body, r.fit.home); p *= average / x.average } return rideCourse(c, p, r.body, r.fit.home).time }
/** Ends the pictures when the page has been replaced. */
function watchGone(el: HTMLElement, end: () => void) { let seen = false; const look = new MutationObserver(() => { if (el.isConnected) seen = true; else if (seen) { look.disconnect(); end() } }); look.observe(document.getElementById('app')!, { childList: true }) }

function shareLink(i: Item, secs: number) {
  if (i.own) return null
  const button = h('button', { type: 'button', class: 'button', click: async () => {
    const url = `https://develo-app.github.io/#/any-climb/${i.id}`, text = forYou() ? `Develo thinks I would ride up ${i.name} in about ${about(secs)}. How fast would you be?` : `How fast would you ride up ${i.name}?`; countStep('course link')
    try { if (navigator.share && matchMedia('(pointer: coarse)').matches) await navigator.share({ text, url }); else { await navigator.clipboard.writeText(`${text} ${url}`); button.textContent = 'Copied. Paste it anywhere.' } } catch { /* the rider closed the window, or the browser does not allow it */ }
  } }, 'Challenge a friend'); return button
}

/** The whole course from the side, with its climbs marked. */
function courseChart(c: Course, g: Ridden, climbs: Climb[], width: number) {
  const n = 240, pick = Array.from({ length: n + 1 }, (_, k) => Math.round(k / n * (c.meters.length - 1))), lo = Math.min(...c.up), hi = Math.max(...c.up), H = width < 560 ? 150 : 200, X = (m: number) => m / c.meters.at(-1)! * width, Y = (v: number) => H - 26 - (v - lo) / Math.max(40, hi - lo) * (H - 60)
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg'), put = (tag: string, attrs: Record<string, string | number>, text = '') => { const el = document.createElementNS('http://www.w3.org/2000/svg', tag); for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, String(v)); if (text) el.textContent = text; svg.append(el) }
  svg.setAttribute('viewBox', `0 0 ${width} ${H}`); svg.setAttribute('class', 'course-chart'); svg.setAttribute('role', 'img'); svg.setAttribute('aria-label', `The course from the side, from ${height(lo)} to ${height(hi)}, with ${plural(climbs.length, 'climb')}.`)
  const area = (from: number, to: number) => { const p = Array.from({ length: 41 }, (_, k) => Math.round(from + (to - from) * k / 40)); return `M${X(c.meters[from]!)},${H - 26} ${p.map(i => `L${X(c.meters[i]!).toFixed(1)},${Y(c.up[i]!).toFixed(1)}`).join(' ')} L${X(c.meters[to]!)},${H - 26}Z` }
  put('path', { d: `M0,${H - 26} ${pick.map(i => `L${X(c.meters[i]!).toFixed(1)},${Y(c.up[i]!).toFixed(1)}`).join(' ')} L${width},${H - 26}Z`, class: 'course-land' })
  climbs.forEach((v, k) => { put('path', { d: area(v.start, v.end), class: 'course-up' }); if (X(v.meters) > 14 || climbs.length < 12) put('text', { x: X((c.meters[v.start]! + c.meters[v.end]!) / 2), y: Math.max(14, Y(c.up[v.end]!) - 8), 'text-anchor': 'middle', class: 'course-number' }, String(k + 1)) })
  for (let k = 0; k <= 4; k++) { const at = k / 4 * c.meters.at(-1)!, i = c.meters.findIndex(m => m >= at - 1); put('text', { x: k === 0 ? 0 : k === 4 ? width : X(at), y: H - 8, 'text-anchor': k === 0 ? 'start' : k === 4 ? 'end' : 'middle' }, k ? `${distance(at, 0)}, ${long(g.secs[i]!)}` : 'Start') }
  return h('div', { class: 'course-profile' }, svg)
}
