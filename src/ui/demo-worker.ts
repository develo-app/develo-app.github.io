// Works out some of a made-up rider's weeks away from the page.
import { summarize, type RideSummary } from '../calc/evaluate.ts'
import { demoWeeks, RIDERS } from '../demo.ts'

/** Every `of`th week belongs to one worker, starting with week `part`. */
export interface DemoJob { rider: string; today: string; part: number; of: number }
export type FromDemo = { ready: true } | { rides: RideSummary[] } | { over: true }

const self = globalThis as unknown as { onmessage: ((e: MessageEvent<DemoJob>) => void) | null; postMessage(m: FromDemo): void }
self.onmessage = ({ data: { rider, today, part, of } }) => {
  for (const rides of demoWeeks(RIDERS.find(p => p.id === rider)!, today, week => week % of === part)) self.postMessage({ rides: rides.map(summarize) })
  self.postMessage({ over: true })
}
self.postMessage({ ready: true })
