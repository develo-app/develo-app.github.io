// The line below a climb: the question whether to load the real land, and then where the climb is, with a name to use for it.
import { suggestedName, type Where } from '../calc/land.ts'
import type { Climb } from '../calc/climbs.ts'
import { h } from './dom.ts'
import { countStep } from './count.ts'
import { distance } from './format.ts'
import { landAllowed, language, whereFor } from './land.ts'
import { setMaps, settings } from './settings.ts'
import { away } from './links.ts'

export const mapCredits = () => ['Map: ', away('https://www.openstreetmap.org/copyright', '© OpenStreetMap contributors'), ', ', away('https://www.openmaptiles.org/', '© OpenMapTiles'), ', ', away('https://openfreemap.org', 'OpenFreeMap'), '. Elevation: ', away('https://github.com/tilezen/joerd/blob/master/docs/attribution.md', 'Terrain Tiles by Mapzen, USGS, and others'), '.']
/** A name with the original one behind it. */
const both = (text: string, local?: string) => local ? `${text} (${local})` : text
export function whereText(w: Where): string {
  const off = (t: { text: string; away: number }) => t.away < 1500 ? `near ${t.text}` : `about ${distance(t.away, 0)} from ${t.text}`, towns = [...(w.town ? [{ text: both(w.town, w.local?.town), away: w.away }] : []), ...w.larger.map(t => ({ text: both(t.text, t.local), away: t.away }))]
  // The nearest place comes first, and then the larger ones that more people know.
  const near = towns.length ? [off(towns[0]!), ...towns.slice(1, 3).map((t, i) => i || towns[0]!.away >= 1500 ? `${distance(t.away, 0)} from ${t.text}` : off(t))].reduce((a, v, i, all) => a + (i ? i === all.length - 1 ? ' and ' : ', ' : '') + v, '') : '', top = w.pass ? `, up to ${both(w.pass, w.local?.pass)}` : ''
  return w.road ? `On ${both(w.road, w.local?.road)}${near ? `, ${near}` : ''}${top}.` : near || w.pass ? `${near ? near[0]!.toUpperCase() + near.slice(1) : 'The road goes'}${top}.` : ''
}
/** Where a climb is, short enough for the list. */
export function placeText(w: Where): string {
  const what = w.pass ? both(w.pass, w.local?.pass) : both(w.road, w.local?.road), l = w.larger[0], t = w.town && (w.away < 1500 || !l) ? { text: both(w.town, w.local?.town), away: w.away } : l && { text: both(l.text, l.local), away: l.away }, near = t ? t.away < 1500 ? `near ${t.text}` : `${distance(t.away, 0)} from ${t.text}` : ''
  const text = [what, near].filter(Boolean).join(', '); return text && text[0]!.toUpperCase() + text.slice(1)
}
let watch: IntersectionObserver | undefined; const waiting = new WeakMap<Element, () => void>()
/** The place of a climb in the list, looked up when its card comes on the screen. Null when the rider has not turned on real terrain. */
export function placeLine(c: Climb): HTMLElement | null {
  if (!landAllowed() || (c.detail?.road.length ?? 0) < 20) return null
  const el = h('span', { class: 'climbs-place' }, ' '); waiting.set(el, () => void whereFor(c).then(w => { const text = placeText(w); if (text) el.textContent = text; else el.remove() }, () => el.remove()))
  watch ??= new IntersectionObserver(all => { for (const v of all) if (v.isIntersecting) { watch!.unobserve(v.target); waiting.get(v.target)?.(); waiting.delete(v.target) } }, { rootMargin: '200px' }); watch.observe(el); return el
}
/** Who made the map. It stands below the picture. */
export const landCredits = () => landAllowed() ? [h('p', { class: 'note land-credits' }, ...mapCredits())] : []
export function landLine(c: Climb, named: boolean, rename: (name: string) => void, render: () => void): HTMLElement {
  const box = h('div', { class: 'climbs-land' }), answer = (yes: boolean) => { setMaps(yes); if (yes) countStep('real terrain on'); if (yes) render(); else draw() }
  function draw() {
    if (landAllowed()) {
      const text = h('p', {}, h('span', { class: 'note' }, 'Looking up where this is')); box.replaceChildren(text)
      void whereFor(c).then(w => { const said = whereText(w), name = suggestedName(w, language()); if (said) text.replaceChildren(h('b', {}, said), ...(name && !named ? [' ', h('button', { type: 'button', class: 'more', click: () => rename(name) }, `Name it “${name}”`)] : [])) }, () => { text.remove() })
    } else if (settings().maps === false) box.replaceChildren(h('p', { class: 'note' }, 'The hills in this picture are drawn, not real. ', h('button', { type: 'button', class: 'more', id: 'land-yes', click: () => answer(true) }, 'Show the real terrain')))
    else box.replaceChildren(h('div', { class: 'land-ask', role: 'group', 'aria-label': 'Real terrain' }, h('div', {}, h('p', {}, h('b', {}, 'Would you like to see this climb on the real terrain?'), ' The map shows the hills, towns, peaks, water, and roads around it.'),
      h('p', { class: 'note' }, 'Develo then loads maps from OpenFreeMap and Amazon Web Services. They can see your IP address and the area around each outdoor climb you open or see in the list, a few miles across. They do not get your rides, times, or name.')),
      h('div', { class: 'plan-row' }, h('button', { type: 'button', class: 'button', id: 'land-yes', click: () => answer(true) }, 'Show the real terrain'), h('button', { type: 'button', class: 'more', id: 'land-no', click: () => answer(false) }, 'Not now'))))
  }
  draw(); return box
}
