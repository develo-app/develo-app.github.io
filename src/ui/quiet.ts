// Draws a page again without getting in the rider's way: only after a few still seconds, never while something is open or being
// typed, and with the same part of the page and the same button in place afterwards.
const STILL = 4000, AGAIN = 1500

let used = -Infinity
for (const e of ['pointerdown', 'pointermove', 'keydown', 'wheel', 'touchmove', 'scroll', 'input']) addEventListener(e, () => { used = performance.now() }, { passive: true, capture: true })

function isQuiet(root: HTMLElement) {
  if (performance.now() - used < STILL) return false
  if (root.querySelector('dialog[open], details[open], [aria-expanded=true]')) return false
  const on = document.activeElement; if (on instanceof HTMLInputElement || on instanceof HTMLSelectElement || on instanceof HTMLTextAreaElement) return false
  return !String(getSelection() ?? '')
}

const nameOf = (el: Element) => [el.tagName, el.id, el.getAttribute('href'), el.getAttribute('aria-label'), el.textContent].join('|')
/** Draws at once and puts the focus and the first heading in view back where they were. */
function inPlace(root: HTMLElement, draw: () => void) {
  const on = document.activeElement, focused = on && on !== document.body && root.contains(on) ? nameOf(on) : null
  const headings = () => [...root.querySelectorAll('main h1, main h2, main h3')], seen = scrollY > 0 ? headings().find(e => e.getBoundingClientRect().bottom > 0) : undefined, text = seen?.textContent, top = seen?.getBoundingClientRect().top ?? 0
  const left = used; draw()
  const same = seen && headings().find(e => e.textContent === text); if (same) scrollBy({ top: same.getBoundingClientRect().top - top, behavior: 'instant' })
  if (focused) [...root.querySelectorAll<HTMLElement>('a, button, [tabindex]')].find(e => nameOf(e) === focused)?.focus({ preventScroll: true })
  // The scrolling just now was not the rider's.
  requestAnimationFrame(() => { used = left })
}

let timer: ReturnType<typeof setTimeout> | undefined
/** Draws when the page is quiet. `wanted` is asked again just before, because the rider can have gone to another page. */
export function whenQuiet(root: HTMLElement, wanted: () => boolean, draw: () => void) {
  if (timer) return
  const look = () => { timer = undefined; if (!wanted()) return; if (isQuiet(root)) inPlace(root, draw); else timer = setTimeout(look, AGAIN) }
  timer = setTimeout(look, 0)
}
