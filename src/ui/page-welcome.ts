// The first page a visitor sees: their time up Alpe d'Huez, how their own rides get here, two pictures of a made-up rider, and the choice of a rider to look around with.
import { alpeHero } from './alpe.ts'
import { away } from './links.ts'
import { newsForm } from './news.ts'
import { take } from './page-own.ts'
import { isFrom, ways } from './ways.ts'
import { HEADLINE } from './share.ts'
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

/** `from` comes with a link such as #/welcome/zwift, and opens the steps for that place. */
export function welcomePage(width: number, from = ''): Page {
  const riders = sources.filter(s => !s.own), shown = riders[0]!, wide = width > 860, side = wide ? Math.round((width - 48) * 0.41) : width
  const fitness = picture('Fitness over time', ['Progress', 'better/easy'], shown), climb = picture('Climb times', ['Climbs', 'climbs'], shown)
  const choices = h('section', { class: 'welcome-riders' }, h('h2', { tabindex: -1 }, 'Made-up riders'), h('p', {}, 'Choose one to look around before your own rides are here. Every page then shows that rider’s rides. ', h('a', { href: go('video') }, `Or watch the video (${VIDEO_MINUTES} min)`)),
    h('div', {}, ...riders.map(s => h('a', { href: go('now'), click: () => pickRider(s) }, h('b', {}, s.label), h('span', {}, s.about), h('span', { class: 'welcome-open' }, 'Open')))))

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

  const read = (files: File[]) => { take(files); location.hash = '#/your-rides' }
  return { title: HEADLINE, hero: hero('welcome-hero', ...alpeHero()),
    body: [h('section', { class: 'welcome-own' }, h('h2', {}, 'With your own rides'), h('p', { class: 'lead' }, 'A climb time from two numbers is a start. Your rides show whether you are getting fitter, which workouts fit your week, and how every time up a climb went.'),
      h('div', { class: 'welcome-start' }, h('div', {}, h('h3', {}, 'Where are your rides now?'), ways(from && isFrom(from) ? from : undefined, read)),
        h('dl', {}, h('dt', {}, 'Power meter'), h('dd', {}, 'Needed for almost everything, on the road or on a trainer.'),
          h('dt', {}, 'Heart rate'), h('dd', {}, 'Needed for the fitness comparison.'),
          h('dt', {}, 'Past rides'), h('dd', {}, 'About five months of them for a first fitness answer. Climbs, workouts, and best power work from the first rides.'),
          h('dt', {}, 'Privacy'), h('dd', {}, 'Rides stay in your browser. ', h('a', { href: './privacy.html' }, 'Privacy page')),
          h('dt', {}, 'Price'), h('dd', {}, 'Free, with no ads. ', away('https://github.com/develo-app/develo-app.github.io', 'The code is open.'))))),
      h('div', { class: 'welcome-pictures' }, fitness.box, climb.box), choices, newsForm()] }
}

/** A picture's place on the page, held open until the picture is ready. */
function picture(title: string, [more, page]: [string, string], shown: Source) {
  const inside = h('div', { class: 'welcome-wait' })
  // On the development page the rider on screen can be a different one.
  const box = h('section', { class: 'now-review', click: () => { if (state.source !== shown) choose(shown) } }, h('div', { class: 'now-head' }, h('h2', {}, title), h('div', { class: 'now-links' }, h('a', { href: go(page) }, more))), inside)
  return { box, wait: () => inside.replaceChildren(note('Reading the made-up rides')), fill: (value: string, text: string, ...kids: (Node | null)[]) => inside.replaceChildren(h('h3', { class: 'now-value' }, value), h('p', {}, text), ...kids.filter(k => k !== null)) }
}
