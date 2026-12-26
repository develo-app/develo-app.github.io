// Pictures to share. The rider sees the finished picture first and chooses what is on it. It is made in the browser and goes nowhere by itself.
import { countStep, type Step } from './count.ts'
import { h } from './dom.ts'
import { SHARE_LINK, socialLinks } from './share.ts'

export const SHAPES = { square: ['Square', 1080, 1080], post: ['Instagram post', 1080, 1350], tall: ['Story', 1080, 1920], wide: ['Wide', 1200, 630] } as const
export type Shape = keyof typeof SHAPES
export const INK = { page: '#12142b', white: '#ffffff', soft: '#c9cdea', gold: '#fac849', blue: '#7390f3', gray: '#6c7190', line: '#ffffff24' }
export type Pen = CanvasRenderingContext2D
/** Sets the letters of Develo. Browsers that cannot widen them in a picture use the usual width. */
export function letters(g: Pen, size: number, weight = 500, wide = false) { g.font = `${weight} ${size}px "Archivo Variable", Archivo, sans-serif`; if ('fontStretch' in g) (g as { fontStretch: string }).fontStretch = wide ? 'expanded' : 'normal' }
/** Text in at most `most` lines. The last line ends with dots when there is more. */
export function lines(g: Pen, text: string, width: number, most: number): string[] {
  const out: string[] = []; let row = ''
  for (const w of text.split(/\s+/).filter(Boolean)) { const next = row ? `${row} ${w}` : w; if (row && g.measureText(next).width > width) { out.push(row); row = w } else row = next }
  if (row) out.push(row); if (out.length > most) { out.length = most; out[most - 1] += '…' }
  return out.map(v => { let t = v; while (t.length > 2 && g.measureText(t).width > width) t = t.replace(/.…?$/, '') + '…'; return t })
}
export function pill(g: Pen, text: string, x: number, y: number, fill: string, ink: string, size = 28) { letters(g, size, 750); const w = g.measureText(text).width + size * .9, t = size * 1.6; g.fillStyle = fill; g.beginPath(); g.roundRect(x, y, w, t, 10); g.fill(); g.fillStyle = ink; g.textBaseline = 'middle'; g.fillText(text, x + size * .45, y + t / 2 + 1); g.textBaseline = 'alphabetic'; return w }
/** The background, the name of the app and its address. Returns the height that is left between them. */
export function sheet(g: Pen, W: number, H: number, madeUp: boolean, small = ''): { top: number; bottom: number; side: number } {
  const side = W > H ? 56 : 64; g.fillStyle = INK.page; g.fillRect(0, 0, W, H); g.fillStyle = INK.white; letters(g, W > H ? 38 : 46, 900, true); g.fillText('develo', side, side + (W > H ? 24 : 34))
  if (madeUp) { letters(g, 24, 700); const w = g.measureText('Made-up rider').width + 24 * .9; pill(g, 'Made-up rider', W - side - w, side - 4, '#ffffff1c', INK.soft, 24) }
  return { top: side + (W > H ? 50 : 76), bottom: H - side - (small ? 28 : 0), side }
}
export function foot(g: Pen, W: number, H: number, small = '') { const side = W > H ? 56 : 64; letters(g, W > H ? 24 : 30, 700); g.fillStyle = INK.white; g.fillText('develo-app.github.io', side, H - side + (small ? -14 : 8)); if (small) { letters(g, 15, 500); g.fillStyle = INK.soft; g.fillText(small, side, H - side + 16) } }

export interface Choices { shape: Shape; title: string; on: Record<string, boolean>; pick: string }
export interface Plan {
  name: string; file: string; step: Step; about: string; /** What stands in the field for the title at first. Without it there is no field. */ title?: string; picks?: { label: string; all: [id: string, text: string][] }; /** What can be shown. `off` ones start hidden. */ options: { id: string; text: string; on: boolean; note?: string }[]
  draw(canvas: HTMLCanvasElement, c: Choices): Promise<void>; /** The text of a new post. It names no place, time or power. */ post: string; /** Runs when a choice changes, before the picture is drawn. It may give another title. */ changed?: (c: Choices, touched: boolean) => Promise<string | undefined>
}
export function pictureDialog(p: Plan): void {
  const c: Choices = { shape: 'square', title: p.title ?? '', on: Object.fromEntries(p.options.map(o => [o.id, o.on])), pick: p.picks?.all[0]?.[0] ?? '' }; let turn = 0, touched = false, ready: File | null = null, timer: ReturnType<typeof setTimeout> | undefined
  const canvas = h('canvas', { class: 'picture-canvas', role: 'img', 'aria-label': `Preview: ${p.name}` }), said = h('p', { class: 'note', role: 'status' }), title = h('input', { id: 'picture-title', type: 'text', maxlength: 60, value: c.title, input: () => { c.title = title.value; touched = true; clearTimeout(timer); timer = setTimeout(() => void redraw(), 200) } })
  async function redraw(changed = false) {
    const mine = ++turn; if (changed) { const t = await p.changed?.(c, touched); if (mine !== turn) return; if (t !== undefined) c.title = title.value = t }
    const [, w, t] = SHAPES[c.shape], fresh = document.createElement('canvas'); fresh.width = w; fresh.height = t
    try { await document.fonts.load('900 40px "Archivo Variable"'); await p.draw(fresh, { ...c, on: { ...c.on } }) } catch { if (mine === turn) said.textContent = 'The picture could not be drawn.'; return }
    if (mine !== turn || !box.isConnected) return
    ready = null; canvas.width = w; canvas.height = t; canvas.dataset.shape = c.shape; canvas.getContext('2d')!.drawImage(fresh, 0, 0); for (const b of [send, save, copy]) b.disabled = false; if (said.textContent !== '') said.textContent = ''
    // Made now, since phones open their share menu only right after a tap.
    const made = await file().catch(() => null); if (mine === turn) ready = made
  }
  const blob = () => new Promise<Blob>((ok, no) => canvas.toBlob(b => b ? ok(b) : no(new Error('no picture')), 'image/png')), file = async () => new File([await blob()], p.file, { type: 'image/png' }), did = (text: string) => { said.textContent = text; countStep(p.step) }
  const can = (() => { try { return navigator.canShare?.({ files: [new File([''], 'x.png', { type: 'image/png' })] }) === true } catch { return false } })()
  const send = h('button', { type: 'button', class: 'button', disabled: true, hidden: !can, click: async () => { try { await navigator.share({ files: [ready ?? await file()], text: SHARE_LINK }); did('') } catch (e) { if ((e as Error).name !== 'AbortError') said.textContent = 'The share menu did not open. Save the picture instead.' } } }, 'Share')
  const save = h('button', { type: 'button', class: can ? 'more' : 'button', disabled: true, click: async () => { const url = URL.createObjectURL(await blob()); h('a', { href: url, download: p.file }).click(); setTimeout(() => URL.revokeObjectURL(url), 2000); did('The picture is in your downloads.') } }, 'Save picture')
  // The promise goes into the item, because Safari allows a copy only right after the click.
  const copy = h('button', { type: 'button', class: 'more', disabled: true, hidden: typeof ClipboardItem === 'undefined' || !navigator.clipboard?.write, click: async () => { try { await navigator.clipboard.write([new ClipboardItem({ 'image/png': blob() })]); did('The picture is copied.') } catch { said.textContent = 'This browser did not allow copying. Save the picture instead.' } } }, 'Copy picture')
  const shape = h('fieldset', { class: 'picture-shapes' }, h('legend', {}, 'Shape'), ...(Object.keys(SHAPES) as Shape[]).map(k => h('label', {}, h('input', { type: 'radio', name: 'picture-shape', value: k, checked: k === c.shape, change: () => { c.shape = k; void redraw() } }), SHAPES[k][0])))
  const pick = p.picks && h('select', { id: 'picture-pick', change: () => { c.pick = pick!.value; void redraw(true) } }, ...p.picks.all.map(([id, text]) => h('option', { value: id }, text)))
  const box = h('dialog', { class: 'picture-box', 'aria-labelledby': 'picture-name', close: () => { turn++; clearTimeout(timer); box.remove() }, click: (e: Event) => { if (e.target === box) box.close() } }, h('div', { class: 'picture-in' }, h('div', { class: 'picture-show' }, canvas),
    h('div', { class: 'picture-side' }, h('h2', { id: 'picture-name' }, p.name), h('p', { class: 'note' }, p.about), ...(p.title !== undefined ? [h('label', { class: 'picture-field' }, 'Title', title)] : []), ...(pick ? [h('label', { class: 'picture-field' }, p.picks!.label, pick)] : []), shape,
      p.options.length > 0 && h('fieldset', { class: 'picture-options' }, h('legend', {}, 'Show'), ...p.options.map(o => h('label', {}, h('input', { type: 'checkbox', checked: o.on, id: `picture-${o.id}`, change: (e: Event) => { c.on[o.id] = (e.target as HTMLInputElement).checked; void redraw(true) } }), h('span', {}, o.text, o.note && h('small', {}, o.note))))),
      h('div', { class: 'picture-do' }, send, save, copy, h('button', { type: 'button', class: 'more', click: () => box.close() }, 'Close')), said,
      h('div', { class: 'picture-post' }, h('h3', {}, 'Post it'), h('p', { class: 'note' }, `Save or copy the picture first, then add it to the new post. For Instagram, ${can ? 'choose Share, or ' : ''}save the picture and add it in the app.`), h('p', { class: 'share-to' }, ...socialLinks({ text: p.post, title: p.post, subject: p.name.replace('Share', 'Develo:') }, () => countStep(p.step)))))))
  document.body.append(box); box.showModal(); void redraw()
}
