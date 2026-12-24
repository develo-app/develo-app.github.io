// The first page a visitor sees: what Develo does, two pictures of a made-up rider, and the choice of a rider to look around with.
import { canConnect } from '../connect/connect.ts'
import { day } from '../words.ts'
import { climbLink } from './climb-links.ts'
import { h } from './dom.ts'
import { map, profile } from './draw-climb.ts'
import { trend } from './draw-now.ts'
import { clock, distance } from './format.ts'
import { clearest, headline } from './now-summary.ts'
import { figures, go, hero, type Page } from './shared.ts'
import { choose, fastest, loaded, pickRider, sources, state, type Source } from './state.ts'

/** Milliseconds of reading rides before the page gets a turn. */
const TURN = 24

export function welcomePage(width: number): Page {
  const riders = sources.filter(s => !s.own), shown = riders[0]!, wide = width > 860, side = wide ? Math.round((width - 48) * 0.41) : width
  const fitness = picture('Fitness over time', ['Progress', 'better/easy'], shown), climb = picture('Climb times', ['Climbs', 'climbs'], shown)
  const choices = h('section', { class: 'welcome-riders' }, h('h2', { tabindex: -1 }, 'Made-up riders'), h('p', {}, 'Choose one and look around. Every page then shows that rider’s rides.'),
    h('div', {}, ...riders.map(s => h('a', { href: go('now'), click: () => pickRider(s) }, h('b', {}, s.label), h('span', {}, s.about), h('span', { class: 'welcome-open' }, 'Open')))))
  const toChoices = () => { choices.scrollIntoView({ block: 'start' }); choices.querySelector('h2')!.focus({ preventScroll: true }) }

  const draw = () => {
    const { result, roads } = loaded(shown), c = result && clearest(result)
    if (result && c) fitness.fill(headline(result), 'More power at the same heart rate usually means better fitness.', trend(result, c, wide ? width - 48 - side : width))
    const road = roads.filter(r => r.times.length > 1).sort((a, b) => b.climb.gain - a.climb.gain)[0]
    if (!road) return climb.box.remove()
    const best = fastest(road), path = road.climb.detail!.path
    climb.fill(road.name, `The best time is from ${day(best.ride.date, true)}.`,
      h('div', { class: 'welcome-road' }, figures([clock(best.climb.secs), 'best time'], [String(road.times.length), 'attempts'], [distance(road.climb.meters), 'long']), map(path, 74)),
      h('a', { href: climbLink(road), class: 'welcome-profile', 'aria-label': `Open ${road.name}` }, profile(road.climb, side, 176, true)))
  }
  // The words are on screen first. The rides are read in short turns, so a tap in the meantime is answered at once.
  const read = () => {
    if (!fitness.box.isConnected) return
    for (const until = performance.now() + TURN; performance.now() < until;) if (!shown.more?.()) return draw()
    setTimeout(read)
  }
  setTimeout(read)

  return { hero: hero('welcome-hero', h('h1', {}, 'Cycling fitness from everyday rides'),
      h('p', { class: 'lead' }, 'Develo uses the power and heart rate in your rides to show how your fitness is changing. It also compares your times on climbs and plans your workouts for the week.'),
      h('button', { type: 'button', class: 'button welcome-jump', click: toChoices }, 'Choose a made-up rider')),
    body: [h('div', { class: 'welcome-pictures' }, fitness.box, climb.box),
      h('div', { class: 'welcome-start' }, choices, ownRides())] }
}

/** A picture's place on the page, held open until the picture is ready. */
function picture(title: string, [more, page]: [string, string], shown: Source) {
  const inside = h('div', { class: 'welcome-wait' }, h('p', { class: 'note' }, 'Reading the made-up rides'))
  // On the development page the rider on screen can be a different one.
  const box = h('section', { class: 'now-review', click: () => { if (state.source !== shown) choose(shown) } }, h('div', { class: 'now-head' }, h('h2', {}, title), h('div', { class: 'now-links' }, h('a', { href: go(page) }, more))), inside)
  return { box, fill: (value: string, text: string, ...kids: (Node | null)[]) => inside.replaceChildren(h('h3', { class: 'now-value' }, value), h('p', {}, text), ...kids.filter(k => k !== null)) }
}

function ownRides() {
  return h('section', { class: 'welcome-own' }, h('h2', {}, 'Your own rides'),
    h('div', { class: 'welcome-ways' }, h('a', { class: 'button', href: go('your-rides') }, 'Open ride files'), canConnect() && h('a', { class: 'button quiet', href: go('your-rides') }, 'Connect intervals.icu')),
    h('dl', {}, h('dt', {}, 'Power meter'), h('dd', {}, 'Needed for almost everything, on the road or on a trainer.'),
      h('dt', {}, 'Heart rate'), h('dd', {}, 'Needed for the fitness comparison.'),
      h('dt', {}, 'Privacy'), h('dd', {}, 'Rides stay in your browser. ', h('a', { href: './privacy.html' }, 'Privacy page'))))
}
