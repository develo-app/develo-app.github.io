type Child = Node | string | null | undefined | false
type Attrs = Record<string, string | number | boolean | ((e: any) => void) | undefined>
function fill<T extends Element>(el: T, attrs: Attrs, kids: Child[]): T {
  for (const [k, v] of Object.entries(attrs)) {
    if (v === undefined || v === false) continue
    if (typeof v === 'function') el.addEventListener(k, v); else el.setAttribute(k, v === true ? '' : String(v))
  }
  for (const c of kids) if (c) el.append(c)
  return el
}
/** Builds an element. Text is always set as text, so a ride's name can never run as code. */
export const h = <K extends keyof HTMLElementTagNameMap>(tag: K, attrs: Attrs = {}, ...kids: Child[]) => fill(document.createElement(tag), attrs, kids)
/** Stands in for a missing value: the cell stays empty on screen, and screen readers get the reason. */
export const unseen = (why: string) => h('span', { class: 'hide' }, why)
export const s = (tag: string, attrs: Attrs = {}, ...kids: Child[]) => fill(document.createElementNS('http://www.w3.org/2000/svg', tag), attrs, kids)
