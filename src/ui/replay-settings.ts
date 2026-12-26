// One recent comparison per road and rider. No coordinates, names or streams.
export const REPLAYS = 'develo.replays.'
export type Overlay = 'gap' | 'power' | 'hr' | 'grade' | 'elevation'
export interface Replay {
  road: string; a: string; b: string; at: number | null
  view: 'space' | 'above'; terrain: boolean; /** Clear contour lines on the land. */ contours?: true; overlay: Overlay; speed: number; large: boolean
}

const id = (v: unknown) => typeof v === 'string' && v.length <= 256 ? v : ''
export function cleanReplays(raw: unknown): Replay[] {
  if (!Array.isArray(raw)) return []
  const rows: Replay[] = []
  for (const x of raw) {
    if (!id(x?.road) || rows.some(r => r.road === x.road)) continue
    rows.push({ road: x.road, a: id(x.a), b: id(x.b),
      at: typeof x.at === 'number' && x.at >= 0 && x.at <= 1 ? x.at : null,
      view: x.view === 'above' ? 'above' : 'space', terrain: x.terrain !== false, ...(x.contours === true ? { contours: true as const } : {}),
      overlay: ['grade', 'power', 'hr', 'elevation'].includes(x.overlay) ? x.overlay : 'gap',
      speed: [.5, 2].includes(x.speed) ? x.speed : 1, large: x.large === true })
    if (rows.length === 32) break
  }
  return rows
}
function read(rider: string) {
  try { return cleanReplays(JSON.parse(localStorage.getItem(REPLAYS + rider) ?? '[]')) } catch { return [] }
}
/** `now` gives the present form of an id, when a ride's climb is kept under another one by now. */
export function replayFor(rider: string, road: string, aliases: string[], now = (id: string) => id): Replay {
  const saved = read(rider).find(v => v.road === road || aliases.includes(v.road) || aliases.includes(now(v.road)))
  return saved ? { ...saved, a: now(saved.a), b: now(saved.b) } :
    { road, a: '', b: '', at: null, view: 'space', terrain: true, overlay: 'gap', speed: 1, large: false }
}
export function rememberReplay(rider: string, replay: Replay) {
  try {
    localStorage.setItem(REPLAYS + rider, JSON.stringify(cleanReplays([replay, ...read(rider)])))
    return true
  } catch { return false }
}
