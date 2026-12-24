// Reads chosen files into the store. The same code runs in a worker and, where there is none, in the page. Only one ride is in
// memory at a time besides the few that wait to be saved, so a large zip does not fill it.
import { readFiles } from '../files/read.ts'
import { fingerprintOf, openStore, type NewRide, type Result, type Store, type Why } from '../store/rides.ts'
import { hashIn, identity, SHORTEST, toKeep, withThreshold } from './file-rides.ts'

export interface Problem { file: string; why: string }
export interface Reading {
  running: boolean
  /** Files looked at so far, and all of them. The number inside a zip is not known, so `of` is then null. */
  files: number; of: number | null
  added: number; here: number; other: number; short: number; notRides: number
  problems: Problem[]; /** Problems that are not in the list. */ more: number
  /** Rides that were kept although a part of the file is damaged. */ damaged: number
  stopped?: true
  /** Why nothing more could be saved. */ failed?: Why | 'broken'
}
export const START: Reading = { running: true, files: 0, of: null, added: 0, here: 0, other: 0, short: 0, notRides: 0, problems: [], more: 0, damaged: 0 }
/** Rides saved in one step, the longest wait before a step, the longest list of problems, and how often the page hears. */
const SAVE = { rides: 20, wait: 3000 }, MOST_PROBLEMS = 100, TELL = 200

/** `ftp` is the threshold to begin with. NaN when nothing is known yet. */
export interface ReadJob { files: File[]; ftp: number }
/** The rides to work out again, by fingerprint, with the threshold for each. */
export interface AgainJob { again: [string, number][] }
export type Job = ReadJob | AgainJob

class Stop extends Error { why: Why; constructor(why: Why) { super(why); this.why = why } }
const is = <T>(r: Result<T>): T => { if (r.ok) return r.value; throw new Stop(r.why) }
/** A turn for the page, which matters only without a worker. */
const breather = () => { let last = Date.now(); return async () => { if (Date.now() - last > 30) { await new Promise(done => setTimeout(done)); last = Date.now() } } }

async function readAll({ files, ftp }: ReadJob, store: Store, signal: AbortSignal, tell: (r: Reading) => void) {
  const now: Reading = { ...START, problems: [], of: files.some(f => /\.zip$/i.test(f.name)) ? null : files.length }, seen = new Set<string>(), rest = breather()
  // A file is known by its contents. Rides from older calculations are read again and take the place of the old ones.
  const old = new Map<string, string>(), stale = new Set(is(await store.outOfDate()).flatMap(f => f.kind === 'file' ? [f.fingerprint] : [])), known = new Set<string>()
  for (const f of is(await store.savedFrom())) if (f.kind === 'file') { const hash = hashIn(f.fingerprint); if (stale.has(f.fingerprint)) old.set(hash, f.fingerprint); else known.add(hash) }
  let batch: NewRide[] = [], since = Date.now(), told = 0
  const say = (sure = false) => { if (sure || Date.now() - told > TELL) { told = Date.now(); tell({ ...now, problems: [...now.problems] }) } }
  const save = async () => {
    since = Date.now(); if (!batch.length) return
    const rides = batch; batch = []; const { added, replaced, unchanged } = is(await store.addRides(rides)); now.added += added + replaced; now.here += unchanged
    const gone = rides.flatMap(r => { const f = r.from.kind === 'file' ? old.get(hashIn(r.from.fingerprint)) : undefined; return f ? [{ kind: 'file' as const, fingerprint: f }] : [] }).filter(g => !rides.some(r => r.from.kind === 'file' && r.from.fingerprint === g.fingerprint))
    if (gone.length) is(await store.removeRides(gone))
  }
  say(true)
  try {
    for await (const r of readFiles(files.map(f => ({ name: f.webkitRelativePath || f.name, bytes: f })))) {
      if (signal.aborted) { now.stopped = true; break }
      seen.add(r.file); now.files = seen.size
      if ('problem' in r) {
        if (r.notARide) now.notRides++
        else if (now.problems.length < MOST_PROBLEMS) now.problems.push({ file: r.file, why: r.problem })
        else now.more++
      } else if (r.ride.sport === 'other') now.other++
      else if (r.ride.minutes < SHORTEST) now.short++
      else {
        const hash = await fingerprintOf(new TextEncoder().encode(identity(r.ride)))
        if (known.has(hash)) now.here++
        else { known.add(hash); batch.push(toKeep(r.ride, hash, ftp)); if (r.note) now.damaged++ }
      }
      if (batch.length >= SAVE.rides || Date.now() - since > SAVE.wait) await save()
      say(); await rest()
    }
    await save()
  } catch (e) {
    if (!(e instanceof Stop)) await save().catch(() => undefined)
    now.failed = e instanceof Stop ? e.why : 'broken'
  }
  now.running = false; say(true)
}

async function workOutAgain({ again }: AgainJob, store: Store, signal: AbortSignal) {
  const want = new Map(again), rides = is(await store.allRides()).filter(r => r.from.kind === 'file' && want.has(r.from.fingerprint)), rest = breather()
  for (let i = 0; i < rides.length && !signal.aborted; i += SAVE.rides) {
    const some = rides.slice(i, i + SAVE.rides), made: NewRide[] = []
    for (const r of some) { made.push(withThreshold(r, want.get((r.from as { fingerprint: string }).fingerprint)!)); await rest() }
    is(await store.addRides(made)); is(await store.removeRides(some.map(r => r.from)))
  }
}

/** Never rejects. A failure while working rides out again leaves them as they were, and the next visit tries again. */
export async function runJob(job: Job, signal: AbortSignal, tell: (r: Reading) => void): Promise<void> {
  const opened = await openStore()
  if (!opened.ok) { if ('files' in job) tell({ ...START, running: false, failed: opened.why }); return }
  try { if ('files' in job) await readAll(job, opened.value, signal, tell); else await workOutAgain(job, opened.value, signal) }
  catch (e) { if ('files' in job) tell({ ...START, running: false, failed: e instanceof Stop ? e.why : 'broken' }) }
  finally { opened.value.close() }
}
