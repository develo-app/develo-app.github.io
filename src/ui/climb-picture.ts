// A picture of a climb in 3D with the time of one attempt.
import type { Climb } from '../calc/climbs.ts'
import { areaAround, suggestedName, type Name } from '../calc/land.ts'
import { day } from '../words.ts'
import { behindLand, openView, realRelief, type RealRelief } from './climb-terrain.ts'
import { buildRoad, eyeOf, fit, overview, placeOn, poseOf, project, type Vec } from './climb3d-road.ts'
import { bands } from './draw-climb.ts'
import { clock, daysBetween, distance, height, watts } from './format.ts'
import { landAllowed, landFor, language, paintMap, whereFor } from './land.ts'
import { foot, INK, letters, lines, pictureDialog, pill, sheet, type Choices, type Pen } from './picture.ts'
import { fastest, state, type Road } from './state.ts'

const FOV = 12, CREDIT = 'Map © OpenStreetMap contributors, OpenMapTiles, OpenFreeMap. Elevation: Mapzen, USGS and others.'
const color = (name: string) => getComputedStyle(document.documentElement).getPropertyValue(`--${name}`).trim() || '#888'
interface Scene { picture: HTMLCanvasElement; top: [number, number]; start: [number, number]; names: { text: string; kind: Name['kind']; at: [number, number] }[]; real: boolean }

/** The climb in 3D on a clear background. Null when the ride has no positions or the browser has no 3D. */
async function scene(c: Climb, W: number, H: number, place: boolean): Promise<Scene | null> {
  const r = buildRoad(c); if (!r) return null
  const { createStage } = await import('./climb3d-scene.ts'), gl = document.createElement('canvas'); let stage: ReturnType<typeof createStage>
  try { stage = createStage(gl, r, { rung: 50 * r.scale * r.tall }, 1) } catch { return null }
  try {
    let real: RealRelief | null = null, names: Name[] = []
    if (place) { const land = await landFor(areaAround(c.detail!.road, .42, Math.min(1100, 62 / r.scale)), c); real = realRelief(r, land); stage.land(real, paintMap(land, 2048)); names = land.names }
    const f = { width: W, height: H, top: H * .12, right: W * .05, bottom: H * .06, left: W * .05, weight: 1, flag: 60 }, best = overview(r, FOV, [f]), view = real ? openView(r, real.ground, best, FOV, f) : fit(r, best.turn, best.tilt, FOV, f), pose = poseOf(view, FOV)
    stage.size(W, H, 1); stage.relief(true); stage.look({ dark: true, page: INK.page, bands: r.blocks.map(b => color(b.css)), lines: ['#fff'] }); stage.line(0, 0, 0, -1, 1, 0, 0); stage.sunFrom(view.turn); stage.spacing(1e9); stage.draw(pose)
    // The drawing is only sure to be there until this step ends, so it is copied at once.
    const picture = document.createElement('canvas'); picture.width = W; picture.height = H; picture.getContext('2d')!.drawImage(gl, 0, 0, W, H)
    const e = eyeOf(pose, W / H), on = (p: Vec): [number, number] => { const q = project(e, p); return [(q[0] + 1) / 2 * W, (1 - q[1]) / 2 * H] }
    return { picture, top: on(placeOn(r, 1)), start: on(placeOn(r, 0)), real: !!real, names: real ? names.filter(n => n.kind !== 'road' && n.rank < 4).flatMap(n => { const [x, z] = r.spot(...n.at), p: Vec = [x, real!.ground(x, z), z]; return Number.isFinite(p[1]) && !behindLand(real!.ground, pose.at, [x, p[1] + .5, z]) ? [{ text: n.text, kind: n.kind, at: on(p) }] : [] }) : [] }
  } finally { stage.dispose() }
}
/** The profile, for climbs without positions. */
function profile(g: Pen, c: Climb, x: number, y: number, w: number, t: number) {
  const m = c.detail!.meters, n = m.length - 1, low = Math.min(...m), high = Math.max(...m), X = (i: number) => x + i / n * w, Y = (v: number) => y + t - (v - low) / Math.max(1, high - low) * t * .9
  for (const b of bands(c)) { g.fillStyle = color(b.css); g.beginPath(); g.moveTo(X(b.from), y + t); for (let i = b.from; i <= b.to; i++) g.lineTo(X(i), Y(m[i]!)); g.lineTo(X(b.to), y + t); g.fill() }
  g.strokeStyle = '#fff'; g.lineWidth = 5; g.lineJoin = 'round'; g.beginPath(); m.forEach((v, i) => i ? g.lineTo(X(i), Y(v)) : g.moveTo(X(i), Y(v))); g.stroke()
}
/** Meters from the start to the top, and the average gradient between them. */
export const rise = (r: Road) => r.climb.detail!.meters.at(-1)! - r.climb.detail!.meters[0]!, average = (r: Road) => 100 * rise(r) / r.climb.meters
type Time = Road['times'][number]
/** The words next to the time. */
export function rankText(r: Pick<Road, 'times'>, t: Time, best: Time, today: string): string { return r.times.length < 2 ? '' : t !== best ? `${clock(t.climb.secs - best.climb.secs)} off the best of ${r.times.length}` : daysBetween(t.ride.date, today) <= 30 && r.times[0] === t ? `New best, ride ${r.times.length} up this climb` : `Best of ${r.times.length}` }

export function shareClimb(r: Road, chosen: Time): void {
  const best = fastest(r), c = r.climb, up = rise(r), mapped = state.source.own && !r.indoor && landAllowed() && (c.detail?.road.length ?? 0) >= 20, plain = r.indoor || !state.source.own ? r.named ? r.name : 'Indoor climb' : 'Outdoor climb', kept = new Map<string, Promise<Scene | null>>()
  const order = [chosen, best, ...r.times].filter((t, i, all) => all.indexOf(t) === i).slice(0, 20), find = (id: string) => order.find(t => t.id === id) ?? chosen, power = order.some(t => Number.isFinite(t.climb.watts))
  pictureDialog({ name: 'Share this climb', file: 'develo-climb.png', step: 'climb picture', post: 'A climb I rode, in 3D, made with Develo.', title: plain, about: 'The picture is made in your browser. It shows the shape of the road, so people who know the road may recognize it.',
    picks: order.length > 1 ? { label: 'Ride', all: order.map(t => [t.id, `${clock(t.climb.secs)}, ${day(t.ride.date, true)}${t === best ? ' (best)' : ''}`]) } : undefined,
    options: [...(state.source.own && !r.indoor ? [{ id: 'place', text: 'Place', on: false, note: mapped ? 'Real terrain, and the names of towns and peaks' : 'The name you gave the climb' }] : []), { id: 'rank', text: 'How it compares with your other rides', on: true }, { id: 'date', text: 'Date', on: false }, ...(power ? [{ id: 'power', text: 'Average power', on: false }] : [])],
    changed: async (v, touched) => touched ? undefined : v.on.place ? r.named ? r.name : mapped ? await whereFor(c).then(w => suggestedName(w, language()) || plain, () => plain) : plain : plain,
    async draw(canvas, v: Choices) {
      const g = canvas.getContext('2d')!, W = canvas.width, H = canvas.height, wide = W > H, t = find(v.pick), place = !!v.on.place && mapped
      const { top, side } = sheet(g, W, H, !state.source.own), write = () => {
      const room = wide ? W * .42 : W - 2 * side; let y = top + (H > 1500 ? 60 : 0); letters(g, wide ? 40 : 56, 800, true); g.fillStyle = INK.white; for (const row of lines(g, v.title.trim() || plain, room, 2)) { y += wide ? 46 : 64; g.fillText(row, side, y) }
      y += wide ? 100 : H > 1500 ? 170 : 140; letters(g, wide ? 104 : H > 1500 ? 180 : 150, 850, true); g.fillStyle = INK.gold; g.fillText(clock(t.climb.secs), side - 4, y)
      const under = [v.on.rank && rankText(r, t, best, state.source.today), v.on.date && day(t.ride.date, true)].filter(Boolean).join(' · '); if (under) { y += wide ? 40 : 52; letters(g, wide ? 24 : 32, 600); g.fillStyle = INK.soft; g.fillText(lines(g, under, wide ? room + 60 : room, 1)[0]!, side, y) }
      const facts = [[distance(c.meters), 'long'], [height(up), 'start to top'], [`${average(r).toFixed(1)}%`, 'average'], ...(v.on.power && Number.isFinite(t.climb.watts) ? [[watts(t.climb.watts), 'power']] : [])] as [string, string][]; let x = side; y += wide ? 66 : 78
      for (const [value, name] of facts) { letters(g, wide ? 28 : 42, 800); g.fillStyle = INK.white; g.fillText(value, x, y); const w = g.measureText(value).width; letters(g, wide ? 18 : 25, 500); g.fillStyle = INK.soft; g.fillText(name, x, y + (wide ? 26 : 36)); x += Math.max(w, g.measureText(name).width) + (wide ? 28 : 60) }
      return y + 60
      }
      const end = wide ? 0 : write()
      const box: { x: number; y: number; w: number; h: number } = wide ? { x: W * .4, y: 70, w: W * .6, h: H - 70 } : { x: 0, y: end, w: W, h: Math.min(H - end - 100, H * .5) }; const key = `${v.shape} ${place} ${Math.round(box.h)}`
      if (!kept.has(key)) kept.set(key, scene(c, Math.round(box.w), Math.round(box.h), place).catch(() => null)); const s = await kept.get(key)!, credit = s?.real ? CREDIT : ''
      if (s) {
        // Soft at the edges, like on the page.
        const soft = document.createElement('canvas'); soft.width = s.picture.width; soft.height = s.picture.height; const q = soft.getContext('2d')!; q.drawImage(s.picture, 0, 0); q.globalCompositeOperation = 'destination-in'
        for (const [x1, y1, a, b] of [[wide ? 1 : 0, 0, .0, .12], [0, 1, .0, .1]] as const) { const m = q.createLinearGradient(0, 0, x1 * soft.width, y1 * soft.height); if (!x1 && !y1) continue; m.addColorStop(a, 'transparent'); m.addColorStop(b, '#000'); m.addColorStop(x1 ? 1 : .9, '#000'); m.addColorStop(1, x1 ? '#000' : 'transparent'); q.fillStyle = m; q.fillRect(0, 0, soft.width, soft.height) }
        g.drawImage(soft, box.x, box.y); const flag = (at: [number, number], text: string) => { letters(g, 26, 750); const w = g.measureText(text).width + 24, x = Math.min(W - w - 14, Math.max(14, box.x + at[0] - w / 2)), y = box.y + at[1] - 74; g.strokeStyle = '#fff'; g.lineWidth = 3; g.beginPath(); g.moveTo(box.x + at[0], y + 40); g.lineTo(box.x + at[0], box.y + at[1]); g.stroke(); pill(g, text, x, y, '#fff', INK.page, 26); return [x, y, x + w, y + 44] as const }
        const taken: (readonly [number, number, number, number])[] = [flag(s.top, `Top ${height(up)} up`)], many: Record<string, number> = {}
        for (const n of s.names) { if ((many[n.kind] ?? 0) >= (n.kind === 'town' ? 4 : 2)) continue; letters(g, n.kind === 'town' ? 25 : 21, n.kind === 'town' ? 800 : 650); const w = g.measureText(n.text).width, x = box.x + n.at[0] - w / 2, y = box.y + n.at[1], b = [x - 6, y - 26, x + w + 6, y + 8] as const; if (b[0] < box.x + (wide ? 60 : 12) || b[2] > W - 12 || b[1] < box.y + 50 || b[3] > box.y + box.h - 60 || taken.some(o => b[0] < o[2] && b[2] > o[0] && b[1] < o[3] && b[3] > o[1])) continue; taken.push(b); many[n.kind] = (many[n.kind] ?? 0) + 1; g.lineJoin = 'round'; g.lineWidth = 6; g.strokeStyle = '#ffffffd9'; g.strokeText(n.text, x, y); g.fillStyle = n.kind === 'water' ? '#124a78' : '#12142b'; g.fillText(n.text, x, y) }
      } else profile(g, c, wide ? W * .46 : side, wide ? 150 : box.y + 60, wide ? W * .48 : W - 2 * side, wide ? H - 270 : box.h - 160)
      if (wide) write(); foot(g, W, H, credit)
    } })
}
