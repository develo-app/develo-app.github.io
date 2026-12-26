// The film about Develo and short clips of single features. They come from this website, and none is loaded before the visitor plays it.
import { h } from './dom.ts'
import { CLIPS, type Clip } from './clips.ts'
import { mapCredits } from './climb-land.ts'
import chapters from './video-chapters.json' with { type: 'json' }
import { go, hero, type Page } from './shared.ts'
import { countStep } from './count.ts'
import { newsForm } from './news.ts'
import { shareButton } from './share.ts'
import { startTour } from './tour.ts'
import './css/video.css'

export const VIDEO_MINUTES = Math.round(chapters.seconds / 60)
const clock = (secs: number) => `${Math.floor(secs / 60)}:${String(Math.floor(secs % 60)).padStart(2, '0')}`
/** A still picture that turns into a looping film when it is selected. Only one film plays at a time. */
function clip(c: Clip): HTMLElement {
  const [width, height] = c.shape, still = h('button', { type: 'button', class: 'clip-still', 'aria-label': `Play the clip: ${c.name}`, click: () => {
    const film = h('video', { controls: true, loop: true, playsinline: true, poster: `./clips/${c.file}.jpg`, width, height, src: `./clips/${c.file}.mp4`, 'aria-label': c.name }) as HTMLVideoElement
    film.muted = true; film.addEventListener('play', () => { for (const v of document.querySelectorAll<HTMLVideoElement>('.film, .clip video')) if (v !== film) v.pause() })
    still.replaceWith(film); film.focus({ preventScroll: true }); void film.play().catch(() => undefined)
  } }, h('img', { src: `./clips/${c.file}.jpg`, alt: '', loading: 'lazy', width, height }), h('span', { class: 'clip-play', 'aria-hidden': 'true' }))
  return h('article', { class: 'clip' }, still, h('h4', {}, c.name), h('p', {}, c.text))
}
export function videoPage(): Page {
  const film = h('video', { class: 'film', controls: true, preload: 'none', playsinline: true, poster: './video/poster.jpg', width: 1920, height: 1080 },
    h('source', { src: './video/develo.mp4', type: 'video/mp4' }), h('track', { kind: 'captions', src: './video/develo.vtt', srclang: 'en', label: 'English' }), 'This browser cannot play the video.') as HTMLVideoElement
  film.addEventListener('play', () => countStep('video played'), { once: true }); film.addEventListener('play', () => { for (const v of document.querySelectorAll<HTMLVideoElement>('.clip video')) v.pause() })
  const play = (at: number) => { film.currentTime = at; void film.play().catch(() => undefined); film.scrollIntoView({ block: 'center' }) }
  const parts = h('ol', { class: 'film-parts' }, ...chapters.parts.map(c => h('li', {}, h('button', { type: 'button', click: () => play(c.at) }, h('b', {}, clock(c.at)), h('span', {}, c.name)))))
  return { title: 'Help', hero: hero('ink', h('h1', {}, 'Help'), h('p', { class: 'lead' }, `This ${VIDEO_MINUTES}-minute video shows what Develo does and how to use it. The short clips below it each show one feature.`)),
    body: [film, h('section', {}, h('h2', {}, 'Parts of the video'), parts),
      h('section', { class: 'clips' }, h('h2', {}, 'Short clips'), h('p', {}, 'Each one shows a single feature, without sound. The rides are made up, on real roads.'),
        ...CLIPS.map(g => h('div', { class: `clip-group${g.tall ? ' tall' : ''}` }, h('div', { class: 'clip-top' }, h('h3', {}, g.name), ...g.links.map(([page, text]) => h('a', { href: go(page) }, text))), h('div', { class: 'clip-row' }, ...g.clips.map(clip)))),
        h('p', { class: 'note' }, ...mapCredits(), ' Land on the posters: ', h('a', { href: 'https://mapterhorn.com/attribution', target: '_blank', rel: 'noopener noreferrer' }, 'Mapterhorn'), '.')), newsForm(), h('section', {}, h('h2', {}, 'More help'), h('dl', { class: 'film-help' },
      h('dt', {}, h('button', { type: 'button', class: 'more', click: startTour }, 'Take the tour')), h('dd', {}, 'About a minute through the main pages, one part at a time.'),
      h('dt', {}, 'Question marks'), h('dd', {}, 'Many headings have a “?” next to them. Select it for an explanation.'),
      h('dt', {}, 'Rules of the plan'), h('dd', {}, 'On ', h('a', { href: go('plan') }, 'Plan'), ', open “How the plan works” under Plan settings.'),
      h('dt', {}, 'Riders to try'), h('dd', {}, h('a', { href: go('welcome') }, 'Choose a made-up rider'), ' to look around without your own rides.'),
      h('dt', {}, shareButton()), h('dd', {}, 'Send the link to someone who would like Develo. To share a picture, use Share on a climb or on ', h('a', { href: go('better') }, 'Fitness progress'), '.'),
      h('dt', {}, 'Your data'), h('dd', {}, 'The ', h('a', { href: './privacy.html' }, 'privacy page'), ' explains what is kept and has an address for questions.')))] }
}
