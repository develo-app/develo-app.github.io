// The 3-D view of a climb: one slow turn at the start, playing the attempts up the road, turning it by hand, labels, and the numbers at a place.
// The drawing library is loaded when the view comes near the screen, so other pages stay light.
import { sameRoad } from '../calc/climbs.ts'
import type { Climb } from '../calc/climbs.ts'
import { button, dash, ICONS, label as named, mini, percent, type ViewOptions } from './climb-dash.ts'
import { slide as slideTo } from './climb-play.ts'
import type { Attempt, Player } from './climb-play.ts'
import { along, aside, buildRoad, clamp, eyeOf, fit, hidden, mix, mixOrbit, mixVec, overview, pick, placeOn, poseOf, project, sway, track, trackPose } from './climb3d-road.ts'
import type { Frame, Orbit, Pose, Road3, Track, Vec } from './climb3d-road.ts'
import type { Stage } from './climb3d-scene.ts'
import { areaAround, beyond, type Name } from '../calc/land.ts'
import { behindLand, liftOver, openView, realRelief, type RealRelief } from './climb-terrain.ts'
import { awayTag, landAllowed, landFor, nameTag, paintMap, whereFor } from './land.ts'
import { h } from './dom.ts'
import { shade } from './draw-climb.ts'
import { contourGap, height as heightOf, inUnits, measure as unitsNow } from './format.ts'
import { dark } from './settings.ts'
import './css/climb3d.css'

export type Climb3d = HTMLElement & {
  /** Moves the marker to a share of the climb. Cheap enough to call on every move of the pointer. Never calls onseek. */
  seek(share: number): void
  /** Called when the place changes in this view: by a click or drag on the road, the slider, or Play. */
  onseek?: (share: number) => void
  tools: HTMLElement[]
  unavailable?: () => void
  /** Where everything is in the last drawn picture. For measuring movement in tests. */
  state(): { mode: string; playing: boolean; place: number; marks: number[]; clear: number; turn: number; pose: Pose | null; feet: [number, number][] }
  /** Sets the size of the picture. The slow turn goes on and the camera keeps its direction. */
  resize(width: number, height: number, large: boolean): void
  dispose(): void
}
type Mode = 'still' | 'tour' | 'follow'
interface Saved { climb: Climb; left: number; mode: Mode; touring: boolean; flown: number; orbit: Orbit | null }

const FOV = 12
/** The two shapes of picture that the viewing angle is chosen for, so it stays the same when the size changes. */
const FRAMES = [{ width: 1300, height: 520, top: 20, right: 40, bottom: 26, left: 40, weight: 0.5, flag: 42 }, { width: 390, height: 290, top: 18, right: 16, bottom: 34, left: 16, weight: 0.5, flag: 38 }]
/** The first turn, in degrees and seconds: never faster than 10 degrees a second. And how far the camera turns while the climb is played. */
const TURN = { degrees: 14, secs: 2.4 }, DRIFT = 14
/** What was going on in each view, so a page that is built again carries on and the first turn plays only once for a climb. */
const saved: Saved[] = [], live = new Set<Climb3d>()
let watcher: MutationObserver | null = null

interface Label { el: HTMLElement; stem: HTMLElement; share: number; rank: number; w: number; h: number; long: number; side: number; on: boolean; must: boolean; clearAt: number; /** A place away from the road. */ spot?: Vec }
/** `play` is the clock. Without one, the view starts its own. */
export function climb3d(climbs: Attempt[], title: string, width: number, play: Player, options: ViewOptions): Climb3d | null {
  const first = climbs[0], road = first && buildRoad(options.road)
  if (!first || !road) return null
  const r: Road3 = road, c = options.road, d = c.detail!, up = d.meters, length = c.meters, still = matchMedia('(prefers-reduced-motion: reduce)')
  // The page is built again when the window changes its width. The old view is still there then, so it hands over where it is, and playing goes on.
  for (const v of live) (v as unknown as { keep: () => void }).keep()
  const was = saved.find(v => sameRoad(v.climb, c)), back = was && performance.now() - was.left < 1500 ? was : null
  const { duo, finish } = play

  // The page ----------------------------------------------------------------------------------------------------
  const canvas = h('canvas', { 'aria-hidden': 'true' }), layer = h('div', { class: 'climb3d-labels', 'aria-hidden': 'true' }), wait = h('p', { class: 'climb3d-wait' }, 'Loading the 3-D view')
  const stageBox = h('div', { class: 'climb3d-stage', tabindex: 0, role: 'group', 'aria-label': `${title} in 3D. Arrow keys turn the road, plus and minus zoom, and Home resets the view.` }, canvas, layer, wait)
  const ui = dash(climbs, play, () => press(), v => byHand(v), options), { marks, corner } = ui
  const { replay } = options
  const ride = button('', () => trail()), reset = mini('Reset view', ICONS.reset, () => goHome())
  const terrain = button('Terrain', () => {
    replay.terrain = !replay.terrain; stage?.relief(replay.terrain); describe(); options.save(); if (real) { relabel(); refit() } sort = true; wake()
  })
  const lines = button('Contours', () => { if (replay.contours) delete replay.contours; else replay.contours = true; drawLines(); describe(); options.save(); sort = true; wake() }), gap = contourGap(Math.max(...up) - Math.min(...up)), drawLines = () => stage?.contours(replay.contours ? gap * r.scale * r.tall : 0)
  const measures = unitsNow(), rung = inUnits([50, 100, 200, 250, 500, 1000], [20, 50, 100, 200, 250, 500]).find(q => (Math.max(...up) - Math.min(...up)) * measures.high / q <= 9) ?? inUnits(2000, 1000)
  const note = h('span', { class: 'replay-caption' })
  let real: RealRelief | null = null, names: Name[] = [], far: ReturnType<typeof beyond> = [], state = '', lifted = 0
  function describe() {
    terrain.setAttribute('aria-pressed', String(replay.terrain)); lines.setAttribute('aria-pressed', String(!!replay.contours && replay.terrain)); lines.disabled = terrain.disabled || !replay.terrain
    note.textContent = [!replay.terrain ? 'Road only' : real ? 'Real terrain' : state || 'Illustrative terrain', ...(replay.contours && replay.terrain ? [`Contours every ${heightOf(gap)}`] : []), r.tall === 1 ? 'True scale' : `Heights × ${r.tall}`].join(' · ')
  }
  describe()
  const zoom = h('div', { class: 'replay-zoom' },
    mini('Zoom in', 'M2 8h12M8 2v12', () => move(0, 0, .82)),
    mini('Zoom out', 'M2 8h12', () => move(0, 0, 1.22)), reset)
  const el = h('div', { class: `climb3d${duo ? ' duo' : ''}` }, h('div', { class: 'climb3d-top' }, stageBox, corner, zoom, note), ui.transport) as unknown as Climb3d
  el.tools = [terrain, lines, ride]
  ride.title = 'Follow the climb with the camera'
  ride.disabled = terrain.disabled = lines.disabled = true

  // Labels ------------------------------------------------------------------------------------------------------
  let labels: Label[] = [], large = width >= 600, unit = 1, built = ''
  const whole = length / measures.per, level = (share: number) => along(up, share)
  function relabel() {
    const room = clamp(W / 190, 3, 6); unit = [0.1, 0.25, 0.5, 1, 2, 5].find(u => whole / u <= room) ?? 10
    const now = `${large} ${unit} ${W > 570} ${W > 490} ${!!real && replay.terrain} ${options.foot !== undefined}`; if (now === built) return; built = now; labels = []; layer.replaceChildren(...[...marks].reverse())
    const label = (css: string, share: number, rank: number, must: boolean, ...kids: (Node | string)[]) => { const stem = h('i', {}), box = h('div', { class: `climb3d-label ${css}` }, h('span', {}, ...kids), stem); layer.append(box); labels.push({ el: box, stem, share, rank, w: 0, h: 0, long: 12, side: 0, on: false, must, clearAt: 0 }) }
    label('top', 1, 3, true, h('i', { class: 'climb3d-dots' }), h('b', {}, options.section ? 'End' : 'Top'), W > 570 ? options.foot === undefined ? ` ${heightOf(up.at(-1)! - up[0]!)} up` : ` ${heightOf(options.foot + up.at(-1)! - up[0]!)} · ${heightOf(up.at(-1)! - up[0]!)} up` : '')
    if (W > 490) label('start', 0, 4.5, true, h('b', {}, 'Start'), options.foot !== undefined && W > 570 ? ` ${heightOf(options.foot)}` : '')
    if (real && replay.terrain) {
      for (const t of far) { const [x, z] = r.spot(...t.edge), stem = h('i', {}), box = h('div', { class: 'climb3d-label land away' }, awayTag(t).firstElementChild!, stem); layer.append(box); labels.push({ el: box, stem, share: 0, rank: 5.2, w: 0, h: 0, long: 12, side: 0, on: false, must: true, clearAt: 0, spot: [x, real.ground(x, z), z] }) }
      const most: Record<string, number> = W > 570 ? { town: 6, peak: 5, water: 4, road: 5 } : { town: 3, peak: 2, water: 1, road: 1 }, ranks = { town: 5.5, peak: 6, water: 8, road: 12 }
      for (const n of names) if (most[n.kind]!-- > 0) {
        const [x, z] = r.spot(...n.at), stem = h('i', {}), box = h('div', { class: `climb3d-label land ${n.kind}` }, nameTag(n).firstElementChild!, stem); layer.append(box)
        labels.push({ el: box, stem, share: 0, rank: ranks[n.kind] + n.rank / 10, w: 0, h: 0, long: 12, side: 0, on: false, must: false, clearAt: 0, spot: [x, real.ground(x, z), z] })
      }
    }
    const worst = r.grades.indexOf(Math.max(...r.grades)), share = (worst + 0.5) / r.grades.length
    if (W > 570) label('steep', share, 5, true, h('i', { class: `swatch ${shade(r.grades[worst]!)}` }), 'Steepest ', h('b', {}, percent(r.grades[worst]!)))
    if (W > 570) {
      // The grade of each block of color, and of even parts of the long ones.
      for (const b of r.blocks) { const parts = Math.max(1, Math.round((b.to - b.from) * whole / unit)); for (let k = 0; k < parts; k++) { const from = mix(b.from, b.to, k / parts), to = mix(b.from, b.to, (k + 1) / parts), grade = 100 * (level(to) - level(from)) / ((to - from) * length); label('grade', (from + to) / 2, 10 + (k % 2 ? 1 : 0), false, h('i', { class: `swatch ${shade(grade)}` }), percent(grade)) } }
      for (let q = unit; q < whole - unit * 0.3; q += unit) label('mile', q / whole, 20 + Math.round(q / unit) % 2, false, `${+q.toFixed(2)} ${measures.far}`)
    }
    stage?.spacing(unit * measures.per); measure()
  }
  const pointOf = (l: Label): Vec => l.spot ?? placeOn(r, l.share)
  /** Turns the camera high enough to see most of the road over the hills in front of it. */
  function outlook(f: Frame): Orbit {
    return real && replay.terrain ? openView(r, real.ground, best!, FOV, f) : fit(r, best!.turn, best!.tilt, FOV, f)
  }
  function refit() {
    if (!frameNow || !best) return; home = outlook(frameNow); stage?.sunFrom(home.turn)
    if (mode === 'tour') aimStart(); else if (mode === 'still' && !moved) goHome()
  }
  /** Loads the real land and puts it in place of the drawn hills. */
  async function bring() {
    if (!options.real || real || !landAllowed()) return; state = 'Loading the real terrain'; describe()
    try {
      const k = await landFor(areaAround(d.road, .42, Math.min(1100, 62 / r.scale)), c); if (gone || !stage) return
      real = realRelief(r, k); stage.land(real, paintMap(k, W < 600 ? 1024 : 2048)); options.foot = k.foot
      const { area } = k.grid, edge = (p: readonly [number, number]) => Math.max(Math.abs((p[0] - area.south) / (area.north - area.south) * 2 - 1), Math.abs((p[1] - area.west) / (area.east - area.west) * 2 - 1)); names = k.names.filter(n => edge(n.at) < .84)
      state = ''; relabel(); refit(); ui.update()
      // The larger towns come from other tiles, and the land does not wait for them.
      void whereFor(options.road).then(w => { if (gone) return; far = beyond(w, area); built = ''; relabel(); sort = true; wake() }, () => undefined)
    } catch { state = 'Illustrative terrain · The real one could not be loaded' }
    if (!gone) { describe(); sort = true; wake() }
  }
  const measure = () => { for (const l of labels) { l.w = l.el.offsetWidth; l.h = (l.el.firstElementChild as HTMLElement).offsetHeight } }

  // State -------------------------------------------------------------------------------------------------------
  let stage: Stage | null = null, loading = false, gone = false, seen = false, W = Math.max(1, width), H = 1, frame = 0, last = 0, drawing = false, done = 0, tall = width < 600 ? 290 : 520
  const fresh = !was && !still.matches && !play.playing && !play.chosen
  let mode: Mode = fresh ? 'tour' : play.playing && back?.mode === 'tour' ? 'still' : back?.mode ?? 'still', touring = !fresh && (back?.touring ?? false), flown = back?.flown ?? 0
  // Cameras: `home` is the overview, `from` where the first turn begins, `orbit` where the camera is, and `goal` where a hand has pulled it.
  let best: Orbit | null = null, home: Orbit | null = null, from: Orbit | null = null, orbit: Orbit | null = null, goal: Orbit | null = null, moved = !!back?.orbit, shown: Pose | null = null, path: Track | null = null, frameNow: Frame | null = null
  let calm: { from: Orbit; t: number; secs: number } | null = null, drift: { from: Orbit; to: Orbit; start: number } | null = null, active = false, veil = 0, quiet = mode === 'tour', sort = true, idle = 0, clear = quiet ? 0 : 1, feetAt: [number, number][] = [], drawn: number[] = []
  const wake = () => { if (!drawing && !frame && !play.running && stage && seen && !gone) { last = 0; frame = requestAnimationFrame(tick) } }
  function controls() { ui.update(); named(ride, mode === 'follow' ? 'Overview' : 'Follow', 'follow'); ride.setAttribute('aria-pressed', String(mode === 'follow')) }
  const screen = { change() { if (play.chosen && mode === 'tour') settle(); controls(); wake() }, draw(now: number) { cancelAnimationFrame(frame); tick(now) }, secs: () => mode === 'follow' ? play.following : undefined }
  /** The place was chosen in this view. The marker goes there at once. */
  function byHand(share: number) { if (mode === 'tour') settle(); play.hand(share) }
  /** Ends the first turn. The camera eases into the overview from where it is. */
  function settle() { mode = 'still'; touring = false; goHome() }
  function press() {
    if (!stage || veil) return
    if (play.playing) { play.pause(); return }
    if (mode === 'tour') { mode = 'still'; touring = false; moved = false; goal = home && copy(home) }
    calm = null; quiet = false; clear = 1; layer.classList.remove('quiet'); play.play(); sway2(); controls(); wake()
  }
  /** While it plays, the camera drifts slowly to one side, or back to the overview. It stands still in a view that was turned by hand. */
  function sway2() {
    drift = null; if (mode !== 'still' || moved || still.matches || !home || !frameNow) return
    orbit ??= copy(home); const off = Math.abs(orbit.turn - home.turn) * 180 / Math.PI; if (off > 30) return
    drift = { from: copy(orbit), to: off > 3 ? copy(home) : aside(r, home, DRIFT, FOV, frameNow), start: play.time }
  }
  /** Fades the picture out, changes it, and fades it in again, so the camera never rushes from one scene to another. */
  function dissolve(change: () => void) {
    if (veil) return; stageBox.classList.add('away')
    veil = window.setTimeout(() => { veil = 0; if (gone) return; change(); controls(); wake(); requestAnimationFrame(() => stageBox.classList.remove('away')) }, still.matches ? 0 : 280)
  }
  /** The camera goes up the road with the marker, or back to the overview. */
  function trail() {
    if (!stage || veil) return
    dissolve(() => { calm = drift = null; moved = false; quiet = false; clear = 1; layer.classList.remove('quiet'); sort = true; orbit = goal = home && copy(home); if (mode === 'follow') { mode = 'still'; return } path ??= makePath(); mode = 'follow'; if (!play.playing) press() })
  }
  function goHome() {
    if (mode === 'follow') { trail(); return } if (mode === 'tour') { settle(); return } if (!home) return
    moved = false; drift = null; orbit ??= copy(home); goal = copy(home); while (goal.turn - orbit.turn > Math.PI) orbit.turn += 2 * Math.PI; while (goal.turn - orbit.turn < -Math.PI) orbit.turn -= 2 * Math.PI
    const around = Math.abs(goal.turn - orbit.turn) * 180 / Math.PI; calm = still.matches ? null : { from: copy(orbit), t: 0, secs: clamp(around * Math.PI / 2 / 18, 0.9, 3) }; controls(); wake()
  }
  /** Hands the camera over to the person, from wherever it is now. The attempts go on up the road. */
  function take() {
    if (mode === 'follow' && shown) { const a = shown, dx = a.at[0] - a.to[0], dy = a.at[1] - a.to[1], dz = a.at[2] - a.to[2], q = Math.hypot(dx, dy, dz); orbit = { turn: Math.atan2(dz, dx), tilt: Math.asin(dy / q), far: q * Math.tan(a.fov * Math.PI / 360) / Math.tan(FOV * Math.PI / 360), to: [...a.to] }; mode = 'still'; goal = null; sort = true }
    if (mode === 'tour') { mode = 'still'; touring = false; goal = null }
    if (calm || drift) { calm = drift = null; goal = null } if (!goal) goal = orbit ? copy(orbit) : home && copy(home); controls()
  }
  const move = (turn: number, tilt: number, zoom: number, dx = 0, dy = 0) => {
    if (veil) return; take(); if (!goal) return; moved = true
    goal.turn += turn; goal.tilt = clamp(goal.tilt + tilt, 0.05, 1.5); goal.far = clamp(goal.far * zoom, 26, (home?.far ?? 400) * 1.8)
    if (dx || dy) { const e = eyeOf(poseOf(goal, FOV), W / H), k = 2 * goal.far * e.tan / H; goal.to = [0, 1, 2].map(i => goal!.to[i]! - e.r[i]! * dx * k + e.u[i]! * dy * k) as Vec; goal.to = [clamp(goal.to[0], -70, 70), clamp(goal.to[1], 0, r.box.hi[1] + 5), clamp(goal.to[2], -70, 70)] }
    if (still.matches) orbit = copy(goal); wake()
  }
  const makePath = () => track(r, Array.from({ length: 900 }, (_, i) => play.behindAt(finish * i / 899)), play.following)
  const aimStart = () => { if (home && frameNow) from = aside(r, home, TURN.degrees, FOV, frameNow) }

  // Drawing -----------------------------------------------------------------------------------------------------
  function tick(now: number) {
    frame = 0; if (now === done && play.running) return; done = now; if (!stage || gone || !seen || !home) return
    drawing = true; try { step(now) } finally { drawing = false }
  }
  function step(now: number) {
    if (!stage || !home) return
    const dt = last ? Math.min(0.1, (now - last) / 1000) : 1 / 60; last = now; let busy = false
    let aim: Pose
    if (mode === 'tour' && from) {
      if (touring) { flown = Math.min(1, flown + dt / TURN.secs); busy = true }
      orbit = mixOrbit(from, home, sway(flown)); aim = poseOf(orbit, FOV); if (flown >= 1) { mode = 'still'; touring = false; goal = copy(home); controls() }
    } else if (mode === 'follow') aim = trackPose(path ??= makePath(), play.time / finish)
    else {
      if (drift) { orbit = mixOrbit(drift.from, drift.to, sway((play.time - drift.start) / Math.max(1, finish - drift.start))); goal = copy(orbit); if (!play.playing) drift = null }
      goal ??= copy(home); orbit ??= copy(goal)
      if (calm) { calm.t += dt / calm.secs; orbit = mixOrbit(calm.from, goal, sway(calm.t)); busy = true; if (calm.t >= 1) { calm = null; orbit = copy(goal) } }
      else {
        const off = Math.abs(goal.turn - orbit.turn) + Math.abs(goal.tilt - orbit.tilt) + Math.abs(Math.log(goal.far / orbit.far)) + Math.hypot(...goal.to.map((v, i) => v - orbit!.to[i]!)) / 100
        if (off > 2e-4) { orbit = mixOrbit(orbit, goal, still.matches ? 1 : 1 - Math.exp(-dt * 13)); busy = true } else orbit = copy(goal)
      }
      aim = poseOf(orbit, FOV)
    }
    if (real && replay.terrain) {
      const need = liftOver(real.ground, aim.at, aim.to) - aim.at[1]; lifted += (need - lifted) * (!shown || still.matches ? 1 : 1 - Math.exp(-dt * 5)); if (Math.abs(need - lifted) > .02) busy = true
      aim = { ...aim, at: [aim.at[0], Math.max(aim.at[1] + lifted, real.ground(aim.at[0], aim.at[2]) + 1), aim.at[2]] }
    }
    const stirred = !shown || Math.hypot(...aim.at.map((v, i) => v - shown!.at[i]!), ...aim.to.map((v, i) => v - shown!.to[i]!)) > 1e-3
    if (quiet && mode === 'still' && !busy) { quiet = false; sort = true; layer.classList.remove('quiet') }
    const want = quiet ? 0 : 1; if (clear !== want) { clear = still.matches ? want : clamp(clear + (want ? dt / 0.3 : -1), 0, 1); busy = true }

    // The road behind the markers is drawn as a line along its middle: white as far as both have come, then in the color of the one ahead, which shows the gap.
    shown = aim; const e = eyeOf(aim, W / H), close = mode === 'follow', wide = close ? 7 : large ? 4.5 : 3.6, edge = 1.4
    drawn = marks.map((_, i) => play.belongs(i)); const behind = Math.min(...drawn), ahead = drawn.indexOf(Math.max(...drawn)); stage.line(0, 0, behind, duo ? -1 : 0, wide, edge, clear); if (duo) stage.line(1, behind, drawn[ahead]!, ahead, wide, edge, clear)
    stage.draw(aim)
    // The other labels are chosen when the camera has come to rest, and only move along with the road until then.
    if (stirred) { idle = 0; sort = true } else idle += dt
    if (sort && !quiet && !(play.playing && mode !== 'follow' && idle < 0.12)) { if (mode === 'follow' || idle > 0.12) { sort = choose(e); idle = 0 } busy = true }
    point(e); if (hold(e, dt)) busy = true
    // While it plays, the clock asks for every picture.
    if (!play.running) { if (busy) frame = requestAnimationFrame(tick); else last = 0 }
  }
  const onScreen = (e: ReturnType<typeof eyeOf>, p: Vec) => { const q = project(e, p); return [(q[0] + 1) / 2 * W, (1 - q[1]) / 2 * H, q[2]] as const }
  const shownAs = (l: Label, v: boolean) => { if (l.on !== v) { l.on = v; l.el.classList.toggle('on', v) } }
  type Box = [left: number, top: number, right: number, bottom: number]
  let beads: Box[] = []
  /** Puts the markers on the middle of the road, in the same frame as the picture. They only ever move along the road. */
  function point(e: ReturnType<typeof eyeOf>) {
    beads = []; feetAt = []
    marks.forEach((m, i) => {
      const a = onScreen(e, placeOn(r, drawn[i]!)), show = clear > 0 && a[2] > 1; feetAt.push([a[0], a[1]]); m.style.opacity = show ? String(clear) : '0'; m.style.transform = `translate3d(${a[0].toFixed(2)}px, ${a[1].toFixed(2)}px, 0)`
      if (show) beads.push([a[0] - 13, a[1] - 13, a[0] + 13, a[1] + 13])
    })
  }
  /** Decides which of the other labels show, the most important ones first. True when a label has to fade out before it can change sides. */
  function choose(e: ReturnType<typeof eyeOf>): boolean {
    if (mode === 'follow') { for (const l of labels) shownAs(l, false); return false }
    const taken: Box[] = [[0, 0, corner.offsetWidth + 17, corner.offsetHeight + 18], [W - 51, 0, W, W < 580 ? 120 : 148], [0, H - 36, note.offsetWidth + 16, H]], free = (a: Box) => taken.every(b => a[0] > b[2] + 8 || a[2] < b[0] - 8 || a[1] > b[3] + 5 || a[3] < b[1] - 5); let again = false
    for (const l of [...labels].sort((a, b) => a.rank - b.rank)) {
      const p = pointOf(l), q = onScreen(e, p), over = real && replay.terrain ? real.ground : null
      if (!(q[2] > 1 && q[0] > -10 && q[0] < W + 10 && q[1] > 14 && q[1] < H + 4) || (!l.must && (over ? behindLand(over, e.pose.at, [p[0], p[1] + .4, p[2]]) : hidden(r, e.pose.at, p)))) { shownAs(l, false); continue }
      const inset = clamp(q[0], l.w / 2 + 2, W - l.w / 2 - (q[1] < 190 ? 64 : 2)) - q[0], lengths = l.spot ? [10, 20, 34] : l.rank === 3 ? [30, 22, 14] : l.must ? [22, 40, 58, 78] : [22, 40, 58]
      // A label that is up already keeps its side while there is room.
      const sides: [side: number, long: number][] = [...(l.on ? [[l.side, l.long] as [number, number]] : []), ...lengths.map((v): [number, number] => [inset, v]), ...(l.spot ? [[l.w / 2 + 9, 2], [-l.w / 2 - 9, 2], [l.w / 2 + 9, -18], [-l.w / 2 - 9, -18]] as [number, number][] : [])]
      const box = ([side, long]: [number, number]): Box => [q[0] + side - l.w / 2, q[1] - long - l.h, q[0] + side + l.w / 2, q[1] - long]
      const found = sides.find(v => { const b = box(v); return b[1] > 1 && b[0] >= 0 && b[2] <= W && free(b) })
      if (!found) { shownAs(l, false); continue }
      taken.push(box(found)); if (l.on && Math.hypot(found[0] - l.side, found[1] - l.long) > 3) { shownAs(l, false); again = true; continue }
      ;[l.side, l.long] = found; shownAs(l, true)
    }
    return again
  }
  /** Keeps the chosen labels at their places on the road. One fades while a marker passes, and comes back a while later, so it doesn't blink in hairpins. */
  function hold(e: ReturnType<typeof eyeOf>, dt: number): boolean {
    let waiting = false
    for (const l of labels) {
      if (!l.on) continue
      const q = onScreen(e, pointOf(l)), x = q[0] + l.side, y = q[1] - l.long - l.h
      if (beads.some(b => x - l.w / 2 < b[2] && x + l.w / 2 > b[0] && y < b[3] && y + l.h > b[1])) l.clearAt = 1.6; else if (l.clearAt > 0) { l.clearAt -= dt; waiting = true }
      l.el.classList.toggle('aside', l.clearAt > 0); l.el.style.visibility = q[2] > 1 ? '' : 'hidden'
      l.el.style.transform = `translate3d(${(x - l.w / 2).toFixed(2)}px, ${y.toFixed(2)}px, 0)`; l.stem.style.height = `${Math.max(0, l.long).toFixed(1)}px`; l.stem.style.left = `${clamp(l.w / 2 - l.side, 6, l.w - 6).toFixed(1)}px`
    }
    return waiting
  }

  // Loading, size, and colors -----------------------------------------------------------------------------------
  function colors() {
    const css = getComputedStyle(el), v = (name: string) => css.getPropertyValue(name).trim() || '#888'
    stage?.look({ dark: dark.matches, page: v('--page'), bands: r.blocks.map(b => v(`--${b.css}`)), lines: climbs.map(a => a.css === 'gold' ? v('--gold') : a.css === 'easy' ? dark.matches ? v('--easy') : v('--road-line') : '#fff') }); wake()
  }
  function resize() {
    const w = stageBox.clientWidth, t = stageBox.clientHeight; if (!stage || !w || !t || (w === W && t === H && home)) return
    W = w; H = t; stage.size(w, t, Math.min(2, Math.max(1, devicePixelRatio))); relabel()
    const narrow = w < 600, before = home; frameNow = { width: w, height: t, top: narrow ? 36 : 22, right: narrow ? 52 : 83, bottom: narrow ? 47 : 48, left: narrow ? 22 : 58, weight: 1, flag: 42 }
    best ??= overview(r, FOV, FRAMES); home = outlook(frameNow); calm = drift = null; if (mode === 'tour') aimStart(); stage.sunFrom(home.turn)
    // A view that was turned by hand keeps its direction and how close it is.
    if (moved && before && goal) { const k = home.far / before.far; goal = { ...goal, far: goal.far * k }; orbit = orbit && { ...orbit, far: orbit.far * k } } else if (mode !== 'tour') orbit = goal = null
    if (play.playing && mode === 'still') sway2()
    sort = true; wake()
  }
  const say = (text: string, again = false) => { wait.replaceChildren(text, ...(again ? [h('button', { type: 'button', class: 'climb3d-button', click: () => { stage?.dispose(); stage = null; loading = false; stageBox.querySelector('canvas')!.replaceWith(h('canvas', { 'aria-hidden': 'true' })); void load() } }, 'Show it again')] : [])); wait.hidden = false; layer.hidden = true }
  async function load() {
    if (loading || gone) return; loading = true
    const scene = await import('./climb3d-scene.ts').catch(() => null); if (gone) return
    const target = stageBox.querySelector('canvas')!
    try {
      if (!scene) throw new Error('not loaded')
      stage = scene.createStage(target, r, { rung: rung / measures.high * r.scale * r.tall }, climbs.length)
      stage.relief(replay.terrain); drawLines(); ride.disabled = terrain.disabled = false; describe(); void bring()
    } catch { if (el.unavailable) { el.unavailable(); return } el.classList.add('none'); el.replaceChildren(h('p', { class: 'note' }, scene ? 'This browser can’t draw the 3-D view. The profile and the view from above have the same road.' : 'The 3-D view could not be loaded. The profile and the view from above have the same road.')); dispose(false); return }
    target.addEventListener('webglcontextlost', e => { e.preventDefault(); if (!gone) { cancelAnimationFrame(frame); frame = 0; say('The 3-D view was stopped by the browser.', true) } })
    target.addEventListener('webglcontextrestored', () => { wait.hidden = true; layer.hidden = false; colors(); if (home) stage?.sunFrom(home.turn); wake() })
    H = 0; resize(); stage.spacing(unit * measures.per); colors(); if (home && back?.orbit && !goal) { goal = { ...copy(back.orbit), far: back.orbit.far * home.far }; orbit = copy(goal) }
    wait.hidden = true; layer.hidden = false; layer.classList.toggle('quiet', quiet); el.classList.add('ready'); controls(); begin(); wake(); void document.fonts?.ready.then(() => { if (!gone) { measure(); sort = true; wake() } })
  }
  let enough = false
  /** Starts the first turn when the view is on the screen. It counts as seen from then on. */
  function begin() { if (stage && enough && mode === 'tour' && !touring && !flown) { touring = true; remember(); controls(); wake() } }
  const near = new IntersectionObserver(list => { if (list.some(v => v.isIntersecting)) { near.disconnect(); void load() } }, { rootMargin: '400px' })
  const on = new IntersectionObserver(list => { const v = list.at(-1)!; seen = v.isIntersecting; play.hold(!seen); enough = v.intersectionRatio > 0.45; if (seen) { begin(); wake() } else { cancelAnimationFrame(frame); frame = 0 } }, { threshold: [0, 0.46] })
  const sized = new ResizeObserver(() => resize()); near.observe(stageBox); on.observe(stageBox); sized.observe(stageBox)

  // Hands and keys ----------------------------------------------------------------------------------------------
  // Pointing at the road changes nothing. A click chooses a place, and so does dragging a marker along the road.
  const fingers = new Map<number, [number, number]>(); let pulled = 0, pan = false, held = -1, grip: [number, number] = [0, 0]
  const here = (e: PointerEvent): [number, number] => { const b = stageBox.getBoundingClientRect(); return [e.clientX - b.left, e.clientY - b.top] }
  const click = (x: number, y: number) => { if (!shown || quiet || veil) return; const v = pick(r, eyeOf(shown, W / H), x / W * 2 - 1, 1 - y / H * 2, 70 / W, 70 / H); if (v === null) return; if (play.playing) play.go(v); else byHand(v) }
  const onMarker = (x: number, y: number) => { if (quiet || play.playing || mode !== 'still') return -1; let found = -1, least = 24; feetAt.forEach((p, i) => { const q = Math.hypot(p[0] - x, p[1] - y); if (q < least) { least = q; found = i; grip = [p[0] - x, p[1] - y] } }); return found }
  /** Moves the held marker to the nearest place on the road. It looks close to where it is now first, so it never leaps to another hairpin. */
  const slide = (x: number, y: number) => {
    if (!shown) return; const e = eyeOf(shown, W / H), now = play.belongs(held), away = (v: number) => { const p = onScreen(e, placeOn(r, v)); return Math.hypot(p[0] - x - grip[0], p[1] - y - grip[1]) }
    play.drag(held, slideTo(now, away))
  }
  const wakeUp = (v: boolean) => { active = v; stageBox.classList.toggle('active', v) }
  stageBox.addEventListener('pointerdown', e => { if (!stage || (e.target as Element).closest('button')) return; const p = here(e); wakeUp(true); fingers.set(e.pointerId, p); pulled = 0; pan = e.shiftKey || e.button === 2; held = fingers.size === 1 ? onMarker(...p) : -1; stageBox.setPointerCapture(e.pointerId) })
  stageBox.addEventListener('pointermove', e => {
    const p = here(e), old = fingers.get(e.pointerId); if (!old) return
    const dx = p[0] - old[0], dy = p[1] - old[1]; pulled += Math.hypot(dx, dy)
    if (fingers.size === 2) { const other = [...fingers].find(v => v[0] !== e.pointerId)![1], a = Math.hypot(old[0] - other[0], old[1] - other[1]), b = Math.hypot(p[0] - other[0], p[1] - other[1]); fingers.set(e.pointerId, p); move(0, 0, clamp(a / Math.max(b, 1), 0.8, 1.25), dx / 2, dy / 2); return }
    fingers.set(e.pointerId, p); if (held < 0 && pulled < 5) return
    stageBox.classList.add('held'); if (held >= 0) slide(...p); else if (pan) move(0, 0, 1, dx, dy); else move(dx * 0.0062, dy * 0.005, 1)
  })
  const letGo = (e: PointerEvent) => { if (fingers.delete(e.pointerId) && pulled < 5 && e.type === 'pointerup') click(...here(e)); if (!fingers.size) stageBox.classList.remove('held') }
  stageBox.addEventListener('pointerup', letGo); stageBox.addEventListener('pointercancel', letGo); stageBox.addEventListener('contextmenu', e => e.preventDefault())
  stageBox.addEventListener('pointerleave', e => { if (e.pointerType === 'mouse' && !fingers.size) wakeUp(false) })
  stageBox.addEventListener('wheel', e => {
    if (!active || !stage) return; e.preventDefault(); const zoom = Math.exp(clamp(e.deltaY * (e.deltaMode ? 18 : 1), -120, 120) * (e.ctrlKey ? 0.01 : 0.0016)); move(0, 0, zoom)
    // The road under the pointer stays under it while zooming in.
    if (zoom < 1 && goal && shown && goal.far > 13) { const b = stageBox.getBoundingClientRect(), v = pick(r, eyeOf(shown, W / H), (e.clientX - b.left) / W * 2 - 1, 1 - (e.clientY - b.top) / H * 2, 1 / W, 1 / H); if (v !== null) goal.to = mixVec(goal.to, placeOn(r, v), 1 - zoom) }
  }, { passive: false })
  stageBox.addEventListener('keydown', e => {
    if (e.target !== stageBox) return
    const k: Record<string, () => void> = { ArrowLeft: () => move(0.14, 0, 1), ArrowRight: () => move(-0.14, 0, 1), ArrowUp: () => move(0, 0.1, 1), ArrowDown: () => move(0, -0.1, 1), '+': () => move(0, 0, 0.86), '=': () => move(0, 0, 0.86), '-': () => move(0, 0, 1.16), Home: goHome, ' ': press, Escape: () => { wakeUp(false); if (mode !== 'still') goHome() } }
    if (k[e.key] && stage) { e.preventDefault(); k[e.key]!() }
  })
  // Anything the person does ends a slow turn. Only a pointer that really moved counts as the person's hand.
  const doing = (e: Event) => {
    if (e.type === 'pointerdown' && active && !stageBox.contains(e.target as Node)) wakeUp(false)
    if (mode === 'tour' && touring && !(e.target as Element | null)?.closest?.('.climb3d-button')) settle()
  }
  const HANDS = ['pointerdown', 'wheel', 'touchmove', 'keydown']; for (const n of HANDS) document.addEventListener(n, doing, { capture: true, passive: true })
  dark.addEventListener('change', colors)

  // Cleaning up -------------------------------------------------------------------------------------------------
  function remember() {
    const i = saved.findIndex(v => sameRoad(v.climb, c)); if (i >= 0) saved.splice(i, 1)
    if (mode === 'tour' && !touring && !flown) return   // Not seen yet.
    if (saved.length >= 32) saved.shift()
    saved.push({ climb: c, left: performance.now(), mode, touring, flown, orbit: moved && goal && home ? { ...goal, far: goal.far / home.far } : null })
  }
  function dispose(keep = true) {
    if (gone) return; gone = true; live.delete(el); if (!live.size) { watcher?.disconnect(); watcher = null }
    if (keep) remember()
    play.leave(screen); clearTimeout(veil)
    cancelAnimationFrame(frame); near.disconnect(); on.disconnect(); sized.disconnect(); for (const n of HANDS) document.removeEventListener(n, doing, { capture: true }); dark.removeEventListener('change', colors); stage?.dispose(); stage = null
  }
  // The page is rebuilt often, so a view that has left it is cleaned up without being asked.
  let placed = false
  const check = () => { if (el.isConnected) placed = true; else if (placed) dispose() }
  ;(el as unknown as { check: () => void }).check = check; (el as unknown as { keep: () => void }).keep = remember; live.add(el)
  watcher ??= (() => { const w = new MutationObserver(() => { for (const v of live) (v as unknown as { check: () => void }).check() }); w.observe(document.body, { childList: true, subtree: true }); return w })()

  play.tell ??= v => el.onseek?.(v); el.seek = share => play.seek(share)
  el.state = () => ({ mode, playing: play.playing || touring, place: play.place, marks: drawn, clear, turn: shown ? Math.atan2(shown.at[2] - shown.to[2], shown.at[0] - shown.to[0]) : NaN, pose: shown, feet: feetAt }); el.dispose = () => dispose()
  el.resize = (_width, height, big) => {
    const turned = big !== large; large = big; tall = height; stageBox.style.height = `${Math.round(tall)}px`; el.classList.toggle('large', large)
    if (turned) H = 0
    controls(); resize()
  }
  el.resize(width, tall, large); play.show(screen)
  return el
}
const copy = (o: Orbit): Orbit => ({ ...o, to: [...o.to] })
