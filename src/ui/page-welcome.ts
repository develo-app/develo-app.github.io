// The first page a visitor sees: what Develo does, two pictures of a made-up rider, and the choice of a rider to look around with.
import { canConnect } from '../connect/connect.ts'
import { day } from '../words.ts'
import { h } from './dom.ts'
import { map, profile } from './draw-climb.ts'
import { trend } from './draw-now.ts'
import { clock, distance } from './format.ts'
import { readDemo } from './demo-read.ts'
import { clearest, headline } from './now-summary.ts'
import { figures, go, hero, note, type Page } from './shared.ts'
import { VIDEO_MINUTES } from './page-video.ts'
import { choose, loaded, pickRider, sources, state, type Source } from './state.ts'
import { climbOf, climbPicture, fitnessPicture, resultOf, shippedFor, type ClimbPicture, type FitnessPicture, type RoadPicture, type Shipped } from './welcome-data.ts'

export function welcomePage(width: number): Page {
  const riders = sources.filter(s => !s.own), shown = riders[0]!, wide = width > 860, side = wide ? Math.round((width - 48) * 0.41) : width
  const fitness = picture('Fitness over time', ['Progress', 'better/easy'], shown), climb = picture('Climb times', ['Climbs', 'climbs'], shown)
  const choices = h('section', { class: 'welcome-riders' }, h('h2', { tabindex: -1 }, 'Made-up riders'), h('p', {}, 'Choose one and look around. Every page then shows that rider’s rides.'),
    h('div', {}, ...riders.map(s => h('a', { href: go('now'), click: () => pickRider(s) }, h('b', {}, s.label), h('span', {}, s.about), h('span', { class: 'welcome-open' }, 'Open')))))
  const toChoices = () => { choices.scrollIntoView({ block: 'start' }); choices.querySelector('h2')!.focus({ preventScroll: true }) }

  const drawFitness = (f: FitnessPicture) => { const r = resultOf(f); fitness.fill(headline(r), 'More power at the same heart rate usually means better fitness.', trend(r, clearest(r), wide ? width - 48 - side : width)) }
  const drawClimb = (road: RoadPicture, c: Omit<ClimbPicture, 'road'>) => climb.fill(road.name, `The best time is from ${day(c.date, true)}.`,
    h('div', { class: 'welcome-road' }, figures([clock(c.secs), 'best time'], [String(c.times), 'attempts'], [distance(road.meters), 'long']), map(road.path, 74)),
    h('a', { href: c.link, class: 'welcome-profile', 'aria-label': `Open ${road.name}` }, profile(climbOf(road), side, 176, true)))
  // The numbers for the pictures come with the page. Without them, as with a clock set years ahead, the rides are read first.
  void import('./welcome.json').then(m => shippedFor(m.default as unknown as Shipped, shown.today), () => null).then(async got => {
    if (got) { drawFitness(got.fitness); drawClimb(got.road, got.climb) } else { fitness.wait(); climb.wait() }
    // The rides themselves are read while the visitor looks around, so that the next page opens at once.
    if (!fitness.box.isConnected) return
    await readDemo(shown); if (got || !fitness.box.isConnected) return
    const { result } = loaded(shown), c = climbPicture(loaded(shown))
    if (result) drawFitness(fitnessPicture(result))
    if (c) drawClimb(c.road, c.climb); else climb.box.remove()
  })

  return { hero: hero('welcome-hero', h('h1', {}, 'Cycling fitness from everyday rides'),
      h('p', { class: 'lead' }, 'Develo uses the power and heart rate in your rides to show how your fitness is changing. It also compares your times on climbs and plans your workouts for the week.'),
      h('div', { class: 'welcome-jump' }, h('button', { type: 'button', class: 'button', click: toChoices }, 'Choose a made-up rider'), h('a', { class: 'button quiet', href: go('your-rides') }, 'Use your own rides'), h('a', { class: 'button quiet', href: go('video') }, `Watch the video (${VIDEO_MINUTES} min)`))),
    body: [h('div', { class: 'welcome-pictures' }, fitness.box, climb.box),
      h('div', { class: 'welcome-start' }, choices, ownRides())] }
}

/** A picture's place on the page, held open until the picture is ready. */
function picture(title: string, [more, page]: [string, string], shown: Source) {
  const inside = h('div', { class: 'welcome-wait' })
  // On the development page the rider on screen can be a different one.
  const box = h('section', { class: 'now-review', click: () => { if (state.source !== shown) choose(shown) } }, h('div', { class: 'now-head' }, h('h2', {}, title), h('div', { class: 'now-links' }, h('a', { href: go(page) }, more))), inside)
  return { box, wait: () => inside.replaceChildren(note('Reading the made-up rides')), fill: (value: string, text: string, ...kids: (Node | null)[]) => inside.replaceChildren(h('h3', { class: 'now-value' }, value), h('p', {}, text), ...kids.filter(k => k !== null)) }
}

function ownRides() {
  return h('section', { class: 'welcome-own' }, h('h2', {}, 'Your own rides'),
    h('div', { class: 'welcome-ways' }, h('a', { class: 'button', href: go('your-rides') }, 'Open ride files'), canConnect() && h('a', { class: 'button quiet', href: go('your-rides') }, 'Connect intervals.icu')),
    h('dl', {}, h('dt', {}, 'Power meter'), h('dd', {}, 'Needed for almost everything, on the road or on a trainer.'),
      h('dt', {}, 'Heart rate'), h('dd', {}, 'Needed for the fitness comparison.'),
      h('dt', {}, 'Privacy'), h('dd', {}, 'Rides stay in your browser. ', h('a', { href: './privacy.html' }, 'Privacy page'))))
}
