// What stands around a picture of a climb that plays: buttons, markers, names in the corner, the bar below, and the numbers
// at the place. Shared by the 3-D view and the road from above, so both look and work the same.
import type { Climb } from '../calc/climbs.ts'
import { powerTimeline } from './climb-power.ts'
import { along } from './climb3d-road.ts'
import type { Attempt, Player } from './climb-play.ts'
import { h, s } from './dom.ts'
import { bands, gradesOf } from './draw-climb.ts'
import type { Replay, Overlay } from './replay-settings.ts'
import { bpm, clock, distance, height } from './format.ts'
import './css/climb3d.css'

export const ICONS = { play: 'M4 1.8 L14 8 L4 14.2 Z', pause: 'M3 2h4v12H3zM9 2h4v12H9z', follow: 'M8 1a5 5 0 0 0-5 5c0 3.6 5 9 5 9s5-5.4 5-9a5 5 0 0 0-5-5zm0 7a2 2 0 1 1 0-4 2 2 0 0 1 0 4z', reset: 'M3 8a5 5 0 1 0 1.6-3.7M4.8 1.2v3.4h3.4' }
export const percent = (g: number) => `${(Math.abs(g) < 0.05 ? 0 : g).toFixed(Math.abs(g) < 9.95 ? 1 : 0)}%`
const drawn = (path: string, size: number) => s('svg', { viewBox: '0 0 16 16', width: size, height: size, 'aria-hidden': 'true' }, s('path', { d: path }))
export const button = (name: string, act: () => void, main = false) => h('button', { type: 'button', class: `climb3d-button${main ? ' main' : ''}`, click: act }, name)
export const mini = (name: string, path: string, act: () => void) => { const b = h('button', { type: 'button', class: 'climb3d-mini', 'aria-label': name, title: name, click: act }); b.append(drawn(path, 16)); return b }
/** Gives a wide button a picture and a name, when they changed. */
export const label = (b: HTMLElement, name: string, shape: keyof typeof ICONS) => { if (b.dataset.now !== name) { b.dataset.now = name; b.replaceChildren(drawn(ICONS[shape], 14), name) } }

/** The part of a name before the comma, when that is enough to tell the attempts apart. */
const shortName = (name: string, all: Attempt[]) => { const cut = (v: string) => v.split(',')[0]!; return all.every((a, i) => all.every((b, k) => i === k || cut(a.name) !== cut(b.name))) ? cut(name) : name }

export interface ViewOptions { road: Climb; section?: boolean; pacing?: boolean; replay: Replay; save: () => void; /** The climb is on real land, so a map can show it. */ real?: boolean; /** The foot of the climb above the sea in meters, once the map has told. */ foot?: number }
export const gapLabel = (v: number) => Math.abs(Math.round(v)) < 60 ? `${Math.abs(Math.round(v))} s` : clock(Math.abs(v))

/** Power and heart rate follow each marker. The gap and grade refer to the common distance. */
export function dash(climbs: Attempt[], play: Player, press: () => void, choose: (share: number) => void, options: ViewOptions) {
  const { replay, save } = options, c = options.road, grades = gradesOf(c), all = bands(c), n = all.at(-1)!.to
  const start = button('', press, true), slider = h('input', { type: 'range', min: 0, max: 10000, step: 1, value: 0,
    'aria-label': 'Replay position', input: () => choose(Number(slider.value) / 10000) })
  slider.style.setProperty('--climb3d-track', `linear-gradient(90deg, ${all.map(b => `var(--${b.css}) ${(b.from / n * 100).toFixed(2)}% ${(b.to / n * 100).toFixed(2)}%`).join(', ')})`)
  const speed = h('select', { 'aria-label': 'Replay speed', title: '1× plays a condensed replay. The follow camera moves more slowly.', change: () => { replay.speed = Number(speed.value); play.setSpeed(replay.speed); save() } },
    ...[.5, 1, 2].map(v => h('option', { value: v, selected: v === replay.speed }, v + '×')))
  const far = h('b', { class: 'replay-far' })
  const power = powerTimeline(climbs, play, !options.section && !options.pacing)
  const transport = h('div', {}, h('div', { class: 'replay-transport' }, start, slider, far, speed), power.el)
  const marks = climbs.map((v, i) => h('div', { class: `climb3d-mark ${i ? 'ring' : 'bead'} ${v.css}` }, h('b')))
  const readings = climbs.map(() => h('strong'))
  const modes: [Overlay, string][] = [['gap', play.duo ? 'Time gap' : 'Time'], ['power', 'Power'], ['hr', 'Heart rate'], ['grade', 'Gradient'], ['elevation', 'Elevation']]
  const overlay = h('select', { 'aria-label': 'Replay overlay', change: () => { replay.overlay = overlay.value as Overlay; update(); save() } },
    ...modes.map(([id, name]) => h('option', { value: id, selected: replay.overlay === id }, name)))
  const rows = climbs.map((v, i) => h('p', {}, h('i', { class: `climb3d-dot ${i ? 'ring' : 'bead'} ${v.css}` }),
    h('span', {}, shortName(v.name, climbs)), readings[i]!))
  const grade = h('strong', { class: 'replay-grade' })
  const corner = h('div', { class: 'climb3d-corner' }, overlay, ...rows, grade)
  const put = (el: HTMLElement, text: string) => { if (el.textContent !== text) el.textContent = text }
  const update = () => {
    power.update()
    label(start, play.playing ? 'Pause' : 'Play', play.playing ? 'pause' : 'play')
    const place = play.place, mode = replay.overlay, at = String(Math.round(place * 10000))
    if (slider.value !== at) slider.value = at
    const where = distance(c.meters * place, 2)
    const slope = percent(grades[Math.min(grades.length - 1, Math.floor(place * grades.length))]!)
    put(far, where); slider.setAttribute('aria-valuetext', `${where}, gradient ${slope}`)
    grade.hidden = mode !== 'grade' && mode !== 'elevation'
    if (mode === 'grade') put(grade, slope)
    else if (mode === 'elevation') { const up = along(c.detail!.meters, place) - c.detail!.meters[0]!; put(grade, options.foot === undefined ? `${height(up)} up` : `${height(options.foot + up)}, ${height(up)} up`) }
    const gap = play.duo ? Math.round(play.timeAt(1, place) - play.timeAt(0, place)) : 0
    rows.forEach((row, i) => {
      row.hidden = mode === 'grade' || mode === 'elevation'
      if (row.hidden) return
      const d = climbs[i]!.climb.detail!, diff = i ? -gap : gap
      if (mode === 'gap') put(readings[i]!, !play.duo ? clock(play.timeAt(i, place)) : diff > 0 ? gapLabel(diff) + ' ahead' : diff < 0 ? gapLabel(diff) + ' behind' : 'Level')
      else if (mode === 'power') put(readings[i]!, power.readings[i]!)
      else {
        const value = along(d.hr, play.belongs(i))
        put(readings[i]!, play.time > play.timeAt(i, 1) ? 'Finished' : Number.isFinite(value) ? bpm(value) : 'None')
      }
    })
  }
  return { marks, corner, transport, update }
}
