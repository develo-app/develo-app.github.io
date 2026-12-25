// The film about Develo. It comes from this website, and nothing is loaded before the visitor plays it.
import { h } from './dom.ts'
import chapters from './video-chapters.json' with { type: 'json' }
import { go, hero, type Page } from './shared.ts'
import { countStep } from './count.ts'
import { newsForm } from './news.ts'
import { shareButton } from './share.ts'
import { startTour } from './tour.ts'
import './css/video.css'

export const VIDEO_MINUTES = Math.round(chapters.seconds / 60)
const clock = (secs: number) => `${Math.floor(secs / 60)}:${String(Math.floor(secs % 60)).padStart(2, '0')}`
export function videoPage(): Page {
  const film = h('video', { class: 'film', controls: true, preload: 'none', playsinline: true, poster: './video/poster.jpg', width: 1920, height: 1080 },
    h('source', { src: './video/develo.mp4', type: 'video/mp4' }), h('track', { kind: 'captions', src: './video/develo.vtt', srclang: 'en', label: 'English' }), 'This browser cannot play the video.') as HTMLVideoElement
  film.addEventListener('play', () => countStep('video played'), { once: true })
  const play = (at: number) => { film.currentTime = at; void film.play().catch(() => undefined); film.scrollIntoView({ block: 'center' }) }
  const parts = h('ol', { class: 'film-parts' }, ...chapters.parts.map(c => h('li', {}, h('button', { type: 'button', click: () => play(c.at) }, h('b', {}, clock(c.at)), h('span', {}, c.name)))))
  return { title: 'Help', hero: hero('ink', h('h1', {}, 'Help'), h('p', { class: 'lead' }, `This ${VIDEO_MINUTES}-minute video shows what Develo does and how to use it.`)),
    body: [film, h('section', {}, h('h2', {}, 'Parts of the video'), parts), newsForm(), h('section', {}, h('h2', {}, 'More help'), h('dl', { class: 'film-help' },
      h('dt', {}, h('button', { type: 'button', class: 'more', click: startTour }, 'Take the tour')), h('dd', {}, 'About a minute through the main pages, one part at a time.'),
      h('dt', {}, 'Question marks'), h('dd', {}, 'Many headings have a “?” next to them. Select it for an explanation.'),
      h('dt', {}, 'Rules of the plan'), h('dd', {}, 'On ', h('a', { href: go('plan') }, 'Plan'), ', open “How the plan works” under Plan settings.'),
      h('dt', {}, 'Riders to try'), h('dd', {}, h('a', { href: go('welcome') }, 'Choose a made-up rider'), ' to look around without your own rides.'),
      h('dt', {}, shareButton()), h('dd', {}, 'Send the link to someone who would like Develo. To share a picture, use Share on a climb or on ', h('a', { href: go('better') }, 'Fitness progress'), '.'),
      h('dt', {}, 'Your data'), h('dd', {}, 'The ', h('a', { href: './privacy.html' }, 'privacy page'), ' explains what is kept and has an address for questions.')))] }
}
