// Reads files away from the page, so the page can be used in the meantime.
import { runJob, type Job, type Reading } from './read-rides.ts'

export type ToFiles = { job: Job } | { stop: true }
export type FromFiles = { ready: true } | { reading: Reading } | { over: true }

const self = globalThis as unknown as { onmessage: ((e: MessageEvent<ToFiles>) => void) | null; postMessage(m: FromFiles): void }
const control = new AbortController()
self.onmessage = async ({ data }) => {
  if ('stop' in data) return control.abort()
  await runJob(data.job, control.signal, reading => self.postMessage({ reading }))
  self.postMessage({ over: true })
}
self.postMessage({ ready: true })
