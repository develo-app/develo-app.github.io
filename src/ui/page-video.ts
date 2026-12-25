// The film about Develo. It comes from this website, and nothing is loaded before the visitor plays it.
import { h } from './dom.ts'
import chapters from './video-chapters.json' with { type: 'json' }
import { go, hero, type Page } from './shared.ts'
import './css/video.css'

export const VIDEO_MINUTES = Math.round(chapters.seconds / 60)
const clock = (secs: number) => `${Math.floor(secs / 60)}:${String(Math.floor(secs % 60)).padStart(2, '0')}`
export function videoPage(): Page {
  const film = h('video', { class: 'film', controls: true, preload: 'none', playsinline: true, poster: './video/poster.jpg', width: 1920, height: 1080 },
    h('source', { src: './video/develo.mp4', type: 'video/mp4' }), h('track', { kind: 'captions', src: './video/develo.vtt', srclang: 'en', label: 'English' }), 'This browser cannot play the video.') as HTMLVideoElement
  const play = (at: number) => { film.currentTime = at; void film.play().catch(() => undefined); film.scrollIntoView({ block: 'center' }) }
  const parts = h('ol', { class: 'film-parts' }, ...chapters.parts.map(c => h('li', {}, h('button', { type: 'button', click: () => play(c.at) }, h('b', {}, clock(c.at)), h('span', {}, c.name)))))
  return { title: 'Video', hero: hero('ink', h('h1', {}, 'What Develo does'), h('p', { class: 'lead' }, `A ${VIDEO_MINUTES}-minute video of the main pages, with a made-up rider.`)),
    body: [film, h('section', {}, h('h2', {}, 'Parts of the video'), parts), h('div', { class: 'own-buttons' }, h('a', { class: 'button', href: go('welcome') }, 'Choose a made-up rider'), h('a', { class: 'button quiet', href: go('your-rides') }, 'Use your own rides'))] }
}
