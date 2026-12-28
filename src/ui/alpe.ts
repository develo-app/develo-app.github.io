// The opening of the welcome page: the real road up Alpe d'Huez on its mountain, and a dot that rides it with the visitor's two numbers.
// The picture was drawn once with the code of the posters and comes with the page, so nothing is loaded from a map service here.
import { guess, rangeOf, secsAt, shareAt, type Course, type Ridden } from '../calc/course.ts'
import ALPE from './alpe.webp'
import ROAD from './alpe.json' with { type: 'json' }
import { countStep } from './count.ts'
import { h, s } from './dom.ts'
import { clock, distance, watts } from './format.ts'
import { keptNumbers, keepNumbers, EXAMPLE, type Numbers } from './numbers.ts'
import { numbersForm, riderFrom, weightText, type Rider } from './numbers-form.ts'
import { about, famousCourse } from './page-course.ts'
import { go } from './shared.ts'
import { sources } from './state.ts'

const TALL = 470, SHOWN = 18_000
/** A place on the picture, for a share of the road from 0 to 1. The points are even steps along it. */
function spot(share: number): [number, number] { const at = Math.min(1, Math.max(0, share)) * (ROAD.length - 1), i = Math.min(ROAD.length - 2, Math.floor(at)), f = at - i, a = ROAD[i]!, b = ROAD[i + 1]!; return [a[0]! + (b[0]! - a[0]!) * f, a[1]! + (b[1]! - a[1]!) * f] }
/** The gradient over the 200 meters around a place. */
const gradeAt = (c: Course, share: number) => { const all = c.meters.at(-1)!, at = (m: number) => { const i = c.meters.findIndex(v => v >= m); return i < 0 ? c.meters.length - 1 : i }, a = at(share * all - 100), b = Math.min(c.meters.length - 1, Math.max(a + 1, at(share * all + 100))), i = Math.min(a, b - 1); return (c.up[b]! - c.up[i]!) / (c.meters[b]! - c.meters[i]!) }

type What = 'watts' | 'bike'
/** A kilogram or two pounds, whichever goes with the weight on screen. */
const lighter = () => weightText(1).endsWith('lb') ? 2 * .45359237 : 1
const WHAT: Record<What, { name: () => string; change: (n: Numbers) => Rider }> = {
  watts: { name: () => `${watts(10)} more`, change: n => riderFrom({ ...n, watts: n.watts + 10 }) },
  bike: { name: () => `Bike ${weightText(lighter())} lighter`, change: n => { const r = riderFrom(n); return { ...r, body: { ...r.body, kit: r.body.kit - lighter() } } } },
}

export function alpeHero(): (HTMLElement | null)[] {
  const own = sources[0]!.own, kept = keptNumbers(); let n = kept ?? EXAMPLE, mine = !!kept, against: What | null = null, c: Course | null = null, me: Ridden | null = null, other: Ridden | null = null
  // ---- the picture ----
  const line = ROAD.map(([x, y]) => `${x},${y}`).join(' '), done = s('polyline', { points: line, class: 'alpe-done', pathLength: 1 }), dot = s('circle', { r: 6.5, class: 'alpe-you' }), ghost = s('circle', { r: 5, class: 'alpe-other' }), tag = h('div', { class: 'alpe-tag' }, h('b', {}), h('span', {}))
  const picture = h('div', { class: 'alpe', 'aria-hidden': 'true' }, h('div', { class: 'alpe-land' }, h('img', { src: ALPE, alt: '', width: 2000, height: 940, decoding: 'async' }), s('svg', { viewBox: `0 0 1000 ${TALL}` }, s('polyline', { points: line, class: 'alpe-road' }), done, ghost, dot), tag))
  let at = 0, last = 0, frame = 0, playing = false
  const whole = () => Math.max(me?.time ?? 1, other?.time ?? 0)
  function place() {
    if (!c || !me) return; const secs = at * whole(), share = shareAt(c, me, secs), [x, y] = spot(share); dot.setAttribute('cx', String(x)); dot.setAttribute('cy', String(y)); done.setAttribute('stroke-dasharray', `${share} 1`)
    ghost.style.display = other ? '' : 'none'; if (other) { const [a, b] = spot(shareAt(c, other, secs)); ghost.setAttribute('cx', String(a)); ghost.setAttribute('cy', String(b)) }
    tag.classList.toggle('far', x > 780); tag.style.left = `${x / 10}%`; tag.style.top = `${100 * y / TALL}%`; tag.children[0]!.textContent = share < 1 ? clock(secs) : clock(me.time); tag.children[1]!.textContent = other ? `${clock(Math.max(0, secsAt(me, share) - secsAt(other, share)))} behind` : share < 1 ? `${Math.max(0, 100 * gradeAt(c, share)).toFixed(0)}% gradient` : 'At the top'
  }
  const still = () => matchMedia('(prefers-reduced-motion: reduce)').matches
  const step = (now: number) => { if (!playing) return; if (seen && !picture.isConnected) { playing = false; return } seen ||= picture.isConnected; at = Math.min(1, at + Math.min(100, now - last) / SHOWN); last = now; place(); if (at < 1) frame = requestAnimationFrame(step); else { playing = false; label() } }
  let seen = false
  function play(from = at) { at = from >= 1 ? 0 : from; playing = true; last = performance.now(); cancelAnimationFrame(frame); frame = requestAnimationFrame(step); label() }
  const pause = () => { playing = false; cancelAnimationFrame(frame); label() }
  const control = h('button', { type: 'button', class: 'alpe-play', click: () => playing ? pause() : play() }), label = () => { control.textContent = playing ? 'Pause' : at >= 1 ? 'Ride it again' : 'Play' }

  // ---- the answer ----
  const who = h('span', {}), time = h('b', {}, '…'), range = h('span', {}), result = h('div', { class: 'alpe-time' }, who, time, range), whats = h('div', { class: 'alpe-whats', role: 'group', 'aria-label': 'What would change the time' })
  const said = h('p', { class: 'hide', role: 'status' }); let quiet = 0
  function work() {
    if (!c) return
    const ride = (r: Rider) => guess(c!, r.curve, r.body), r = riderFrom(n); me = ride(r); const [lo, hi] = rangeOf(me.time, r.fit), times = { watts: ride(WHAT.watts.change(n)), bike: ride(WHAT.bike.change(n)) }; other = against && times[against]
    who.textContent = `${mine ? 'You' : 'For example'}, at ${watts(n.watts)} and ${weightText(n.kg)}`; time.textContent = about(me.time); range.textContent = `Likely ${about(lo)} to ${about(hi)}, as hard as you can, alone, without wind`
    whats.replaceChildren(...(Object.keys(WHAT) as What[]).map(k => h('button', { type: 'button', 'aria-pressed': String(against === k), click: () => { against = against === k ? null : k; work(); whats.querySelectorAll('button')[k === 'watts' ? 0 : 1]!.focus({ preventScroll: true }); if (!still()) play(0) } }, h('span', {}, WHAT[k].name()), h('b', {}, `${clock(Math.round((me!.time - times[k].time) / 5) * 5)} faster`))))
    if (still()) at = 1; place()
    // Read out once the number stands still, not at every step of a slider.
    clearTimeout(quiet); if (mine) quiet = window.setTimeout(() => { said.textContent = `${who.textContent}: ${time.textContent}` }, 900)
  }
  let counted = false
  const form = numbersForm(n, v => { n = v; mine = true; if (!own) keepNumbers(n); if (!counted) { counted = true; countStep('own numbers') } work(); if (!still() && !playing && at >= 1) play(0) })
  famousCourse('alpe-dhuez', found => { c = found; if (!c) { time.textContent = 'Unknown'; return } work(); label(); if (still()) return
    // On a phone the picture is below the numbers, so the ride waits until it can be seen.
    const look = new IntersectionObserver(all => { if (all.some(e => e.isIntersecting)) { look.disconnect(); if (!playing) play(0) } }, { threshold: .35 }); look.observe(picture) })

  const onward = (path: string, css: string, text: string) => h('a', { class: css, href: go(path), click: () => { if (!own) keepNumbers(n) } }, text)
  return [picture, h('div', { class: 'alpe-ask' }, h('h1', {}, 'How fast would you ride Alpe d’Huez?'),
    h('p', { class: 'lead' }, 'Develo is a free web app for cyclists. It answers questions like this one with the power from your rides. Start with your FTP and weight.'), form, result, whats, said,
    h('div', { class: 'welcome-jump' }, onward('any-climb/alpe-dhuez', 'button', 'Ride it in 3D'), onward('any-climb', 'button quiet', 'See 16 more climbs')),
    h('p', { class: 'welcome-how' }, 'FTP is about 95% of your best 20 minutes. Both numbers stay in this browser.')),
    h('div', { class: 'alpe-foot' }, control, h('span', {}, `${distance(13800)} at 8.1%. Land: Mapterhorn. Road: © OpenStreetMap contributors.`))]
}
