// Reads a made-up rider's rides ahead of time. Several workers share the weeks, so the page keeps answering in the meantime.
import type { RideSummary } from '../calc/evaluate.ts'
import type { DemoJob, FromDemo } from './demo-worker.ts'
import type { Source } from './state.ts'

/** The most workers for one rider, how long one may take to start, and the length of a turn where there are none. */
const MOST = 6, START = 5000, TURN = 24
const reading = new Map<string, Promise<void>>()

/** Whether the rides of this rider have still to be worked out. */
export const unread = (s: Source) => !!s.demo && !s.demo.ready()

export function readDemo(s: Source): Promise<void> {
  if (!unread(s)) return Promise.resolve()
  let v = reading.get(s.id); if (!v) reading.set(s.id, v = inWorkers(s).then(rides => s.demo!.take(rides), () => inTurns(s)))
  return v
}

async function inWorkers(s: Source): Promise<RideSummary[]> {
  const of = Math.min(MOST, Math.max(1, (navigator.hardwareConcurrency || 2) - 1)), all: Worker[] = [], rides: RideSummary[] = []
  try {
    await Promise.all(Array.from({ length: of }, (_, part) => new Promise<void>((done, fail) => {
      const w = new Worker(new URL('./demo-worker.ts', import.meta.url), { type: 'module' }), timer = setTimeout(fail, START); all.push(w)
      w.onmessage = ({ data }: MessageEvent<FromDemo>) => {
        if ('ready' in data) { clearTimeout(timer); w.postMessage({ rider: s.id, today: s.today, part, of } satisfies DemoJob) }
        else if ('rides' in data) rides.push(...data.rides)
        else done()
      }
      w.onerror = e => { e.preventDefault(); clearTimeout(timer); fail() }
    })))
  } finally { for (const w of all) w.terminate() }
  return rides
}

/** Without workers, the page reads a little at a time. */
const inTurns = (s: Source) => new Promise<void>(done => {
  const turn = () => { for (const until = performance.now() + TURN; performance.now() < until;) if (!s.demo!.more()) return done(); setTimeout(turn) }
  turn()
})
