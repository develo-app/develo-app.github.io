// Posters of climbs. The studio is large, so it loads only when this page opens.
import { key, resolveRoad } from './climb-links.ts'
import { connectButton } from './connect-button.ts'
import './css/poster.css'
import { h } from './dom.ts'
import { hillsOf } from './poster/hills.ts'
import { canPoster, firstFor } from './poster/ride.ts'
import { postersAllowed, setPosters } from './settings.ts'
import { go, hero, type Page } from './shared.ts'
import { fastest, loaded, state, type Loaded, type Road } from './state.ts'

export const posterLink = (r: Road, t = fastest(r)) => go(`poster/${encodeURIComponent(r.id)}/${encodeURIComponent(key(t))}`)
let shut: (() => void) | undefined
/** The short hills take a moment to find, so they are kept as long as the rides are the same. */
const found = new WeakMap<Loaded, Road[]>(), hills = () => { const all = loaded(); let v = found.get(all); if (!v) found.set(all, v = hillsOf(all.rides)); return v }
if (typeof window !== 'undefined') window.addEventListener('hashchange', () => { if (!location.hash.startsWith('#/poster')) { shut?.(); shut = undefined } })

/** Without a climb in the address, the one with the most climbing is taken, and without a ride the fastest. */
export function posterPage(id = '', ride = ''): Page {
  const back = h('a', { class: 'back', href: go('climbs') }, 'All climbs'), title = h('h1', {}, 'A poster of your climb')
  const { roads } = loaded(), short = state.source.own ? hills() : [], able = state.source.own ? [...roads.filter(canPoster).sort((a, b) => b.climb.gain - a.climb.gain), ...short] : [], asked = id ? resolveRoad(able, id) ?? resolveRoad(roads, id) : undefined, road = asked && able.includes(asked) ? asked : id && asked ? undefined : firstFor(able)
  if (!road) {
    const text = !state.source.own ? 'Posters show real climbs, and this rider and their climbs are made up. With your own rides, Develo makes one from any climb you rode.' : asked ? 'This climb is in a virtual world, so there is no real land to draw. Alpe du Zwift works, because it copies the road up Alpe d’Huez.' : 'There is no climb for a poster yet. It takes a climb you rode outdoors, or Alpe du Zwift.'
    return { title: 'Poster', hero: hero('ink', back, title, h('p', { class: 'lead' }, text)), body: [h('p', {}, !state.source.own ? connectButton() || h('a', { class: 'button', href: go('your-rides') }, 'Use your own rides') : able.length > 0 && h('a', { class: 'button', href: posterLink(able[0]!) }, `Make one of ${able[0]!.name}`))] }
  }
  const time = road.times.find(t => key(t) === ride) ?? fastest(road), box = h('div', { class: 'poster-box' })
  const start = () => { box.replaceChildren(h('p', { class: 'poster-said', role: 'status' }, 'Opening the poster')); import('./poster/studio.ts').then(m => { if (!box.isConnected) return; shut = m.leave; m.studio(box, able, new Set(short), road, time, (r, t) => { const to = posterLink(r, t); if (location.hash !== to) history.replaceState(history.state, '', to) }) }, () => { box.replaceChildren(h('p', { role: 'alert' }, 'The poster could not be opened. Reload the page and try again.')) }) }
  if (postersAllowed()) queueMicrotask(start)
  else box.append(h('div', { class: 'land-ask', role: 'group', 'aria-label': 'Map services' }, h('div', {}, h('p', {}, h('b', {}, 'Develo needs maps of the land around your climb.')),
    h('p', { class: 'note' }, 'They come from the U.S. Geological Survey, Mapterhorn, and OpenFreeMap. These services can see your IP address and the area around each climb you make a poster of or see in the list. They do not get your rides, times, power, or name. The poster is made in your browser.')),
    h('div', { class: 'plan-row' }, h('button', { type: 'button', class: 'button', id: 'poster-yes', click: () => { setPosters(true); start() } }, 'Make the poster'))))
  return { title: 'Poster', hero: hero('ink poster-hero', back, title), body: [box] }
}
