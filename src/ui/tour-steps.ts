// The steps of the tour, which rider gets which step, and when the tour is offered. The card itself is in tour.ts.
import { climbLink } from './climb-links.ts'
import type { Road } from './state.ts'

/** What the steps depend on. `connect` is whether an intervals.icu account can be connected. */
export interface Visitor { own: boolean; power: boolean; road: Road | null; connect: boolean }
export interface Step {
  key: string
  /** The page the step is on, as in the address. */
  page: string
  /** The address that opens it. */
  to: string
  title: string; text: string
  /** What is outlined, from the largest choice to the smallest. The first that fits above the card is used. A choice can be several parts. */
  at: string[]
}

/** The climb whose replay is shown: the biggest one with a route to draw and two attempts to compare, as far as there is one. */
export function roadFor(roads: readonly Road[]): Road | null {
  const worth = (r: Road) => (r.times.some(t => (t.climb.detail?.path.length ?? 0) > 1) ? 2 : 0) + (r.times.length > 1 ? 1 : 0)
  return roads.reduce<Road | null>((a, r) => !a || worth(r) > worth(a) || worth(r) === worth(a) && r.climb.gain > a.climb.gain ? r : a, null)
}

/** Steps about power are left out for a rider without power, and the climb for a rider without climbs. */
export function stepsFor({ own, power, road, connect }: Visitor): Step[] {
  const steps: (Step | false | null)[] = [
    { key: 'today', page: 'now', to: '#/now', title: 'Today', at: ['.now-next > *', '.now-next > :first-child', '.now-next h1'],
      text: 'The Now page starts with the ride suggested for today. On a rest day it also shows the next workout.' },
    { key: 'week', page: 'now', to: '#/now', title: 'The next seven days', at: ['.today-week'],
      text: 'Each column is one day, and the bars show how hard the ride is. Select a day to see it above.' },
    power && { key: 'fitness', page: 'now', to: '#/now', title: 'Fitness', at: ['.now-fitness', '.now-fitness > .now-value'],
      text: `This part shows whether ${own ? 'your' : 'the rider’s'} fitness has changed. It compares power at the same heart rate with earlier weeks.` },
    power && { key: 'measures', page: 'better', to: '#/better', title: 'Fitness progress', at: ['.better-tiles', '.better-tiles > :first-child'],
      text: 'Each tile is one measure of fitness and opens the rides behind it. Select a “?” on any page if something is not clear to you.' },
    { key: 'plan', page: 'plan', to: '#/plan', title: 'Plan', at: ['.plan-cell:first-child'],
      text: 'Select a day to see the workout or save it for Zwift. You can also mark a day as a race, short on time, or sick.' },
    { key: 'settings', page: 'plan', to: '#/plan', title: 'Plan settings', at: ['.set-rows', '.set-rows > :nth-child(3)'],
      text: 'Choose your training goal, how your longer intervals build up, and the weekly hours you want to reach. Your usual week and target watts are here too.' },
    road && { key: 'climb', page: 'climb', to: climbLink(road), title: 'Climbs', at: ['.climbs-picture', '.climb3d-top, .replay-transport', '.replay-transport'],
      text: 'The Climbs page lists every climb in the rides, and this is one of them. Select Play to follow two attempts up the road.' },
    own ? { key: 'rides', page: 'your-rides', to: '#/your-rides', title: 'Your rides', at: ['.own-ways > *', '.own-files'],
        text: `New rides are added here, from ride files${connect ? ' or from intervals.icu' : ''}. Your FTP and units, and this tour, are under Settings.` }
      : { key: 'rides', page: 'your-rides', to: '#/your-rides', title: 'Your own rides', at: ['.own-ways > *', '.own-files'],
        text: `Open ride files${connect ? ' or connect intervals.icu' : ''} here to see your own rides on every page. They stay in this browser.` },
  ]
  // A climb with one attempt has nothing to compare it with.
  return steps.filter(v => !!v).map(v => v.key === 'climb' && road!.times.length < 2 ? { ...v, text: 'The Climbs page lists every climb in the rides, and this is one of them. Select Play to follow the ride up the road.' } : v)
}

/** The step to show on a page: the one that was on screen, or else the nearest on that page. Null when the page has none. */
export function stepOn(steps: readonly Step[], page: string, now: string): Step | null {
  const at = placeOf(now), here = steps.filter(v => v.page === page)
  return here.find(v => v.key === now) ?? here.reduce<Step | null>((a, v) => !a || Math.abs(placeOf(v.key) - at) < Math.abs(placeOf(a.key) - at) ? v : a, null)
}
const ORDER = ['today', 'week', 'fitness', 'measures', 'plan', 'settings', 'climb', 'rides'], placeOf = (key: string) => ORDER.indexOf(key)
/** The step after or before one that may itself have been left out. */
export function stepBeside(steps: readonly Step[], now: string, by: 1 | -1): Step | null {
  const at = placeOf(now); return (by > 0 ? steps.find(v => placeOf(v.key) > at) : steps.findLast(v => placeOf(v.key) < at)) ?? null
}

/** Pages that show the rides of a rider. The offer waits until one of them is open. */
const RIDER_PAGES = ['now', 'rides', 'workouts', 'climbs', 'plan', 'better']
export type TourMark = 'open' | 'done' | null
/** `known` is true when this browser already held rides or settings when Develo opened. That rider needs no offer. An offer that was
 *  shown and not answered comes back, and an answered one does not. */
export const offers = (mark: TourMark, known: boolean, page: string) => RIDER_PAGES.includes(page) && (mark === 'open' || mark === null && !known)
