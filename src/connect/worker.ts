// Runs a download away from the page, because working out a long ride takes long enough to be felt. The token is read from the
// store here and is never sent between the two.
import type { Status } from './download.ts'
import { run, type Order } from './run.ts'

export type ToWorker = { run: Order } | { stop: true }
export type FromWorker = { ready: true } | { status: Status } | { over: true }

const self = globalThis as unknown as { onmessage: ((e: MessageEvent<ToWorker>) => void) | null; postMessage(m: FromWorker): void }
const control = new AbortController()
self.onmessage = async ({ data }) => {
  if ('stop' in data) return control.abort()
  await run(data.run, (address, how) => fetch(address, how), control.signal, status => self.postMessage({ status }))
  self.postMessage({ over: true })
}
self.postMessage({ ready: true })
