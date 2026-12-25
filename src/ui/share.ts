// Sharing Develo: the share menu of the phone, or a small dialog with the link. Only the address of Develo is shared, never anything about the rider.
import { COUNTER, SITE } from '../connect/services.ts'
import { countStep } from './count.ts'
import { h, s } from './dom.ts'
import { away } from './links.ts'

export const HEADLINE = 'Track your cycling fitness, plan your training, and replay your climbs in 3D'
export const SHARE_LINK = COUNTER ? `${SITE}?ref=share` : SITE, SHARE_TEXT = 'Develo is a free web app for cyclists. It shows whether your fitness is improving, plans your training week, and replays your climbs in 3D.'
export const shareIcon = () => s('svg', { viewBox: '0 0 16 16', width: 16, height: 16, 'aria-hidden': 'true', class: 'share-icon' }, s('path', { d: 'M8 10V1.8M4.8 4.6 8 1.4l3.2 3.2M3 8v6h10V8' }))
export function share(): void {
  const data = { title: 'Develo', text: SHARE_TEXT, url: SHARE_LINK }
  // On a computer the menu of the system is often sparse, so the dialog with the link is used there.
  if (typeof navigator.share === 'function' && matchMedia('(pointer: coarse)').matches) { countStep('shared'); void navigator.share(data).catch(() => undefined); return }
  const link = h('input', { id: 'share-link', type: 'text', readonly: true, value: SHARE_LINK, 'aria-label': 'Link to Develo', click: () => link.select() }), said = h('p', { class: 'note', role: 'status' }), q = encodeURIComponent, count = () => countStep('shared')
  const copy = h('button', { type: 'button', class: 'button', id: 'share-copy', click: async () => { link.select(); try { await navigator.clipboard.writeText(SHARE_LINK); said.textContent = 'The link is copied.'; count() } catch { said.textContent = 'Press Ctrl or Command and C to copy the link.' } } }, 'Copy link')
  const to = ([['Email', `mailto:?subject=${q('Develo, a free app for cyclists')}&body=${q(`${SHARE_TEXT}\n\n${SHARE_LINK}`)}`], ['Reddit', `https://www.reddit.com/submit?url=${q(SHARE_LINK)}&title=${q(`Develo: ${HEADLINE}`)}`], ['Facebook', `https://www.facebook.com/sharer/sharer.php?u=${q(SHARE_LINK)}`], ['WhatsApp', `https://wa.me/?text=${q(`${SHARE_TEXT} ${SHARE_LINK}`)}`], ['X', `https://x.com/intent/post?text=${q(SHARE_TEXT)}&url=${q(SHARE_LINK)}`]] as const).map(([name, href]) => { const a = away(href, name); a.addEventListener('click', count); return a })
  const box = h('dialog', { class: 'share-box', 'aria-labelledby': 'share-title', close: () => box.remove(), click: (e: Event) => { if (e.target === box) box.close() } }, h('div', {}, h('h2', { id: 'share-title' }, 'Share Develo'), h('p', {}, 'Do you know a cyclist who would like Develo? This shares only the link, and nothing about your rides.'), h('div', { class: 'share-row' }, link, copy), said, h('p', { class: 'share-to' }, ...to), h('button', { type: 'button', class: 'more', click: () => box.close() }, 'Close')))
  document.body.append(box); box.showModal(); copy.focus()
}
export const shareButton = (css = 'more') => h('button', { type: 'button', class: `${css} share-button`, click: share }, shareIcon(), 'Share')
