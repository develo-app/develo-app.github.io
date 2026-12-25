// How often the question about a high heart rate comes up for a made-up rider with nothing wrong, and how soon it comes after a real change.
//   node check/drift_alarms.ts
// Easy rides are on 3 or 4 days a week for 26 weeks. The heart rate of a ride varies around the rider's own level, partly for several days in a row
// (sleep, warm days), and fitness changes slowly. A question stays away for 14 days after an answer, as on the page.
import { drift } from '../src/calc/drift.ts'
import type { RideSummary } from '../src/calc/evaluate.ts'
import { dayOf, isoOf } from '../src/calc/plan.ts'

const SEED = 20261225, RIDERS = 400, DAYS = 182, FROM = dayOf('2026-01-05')
function random(seed: number) { let a = seed | 0; const u = () => { a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296 }; return { u, n: () => Math.sqrt(-2 * Math.log(1 - u())) * Math.cos(2 * Math.PI * u()) } }
const ride = (day: number, watts: number, hr: number) => ({ id: String(day), date: isoOf(day), name: '', indoor: true, minutes: 60, race: false, commute: false, ftp: 250, facts: null, basics: null, climbs: [], windows: Array.from({ length: 6 }, () => ({ w: watts, hr, kj: 100, temp: NaN })) }) as unknown as RideSummary
function run(noise: number, linked: number, jump: number) {
  const r = random(SEED + Math.round(100 * noise + 10 * linked)); let asked = 0, caught = 0, wait = 0
  for (let i = 0; i < RIDERS; i++) {
    const rides: RideSummary[] = []; let slow = 0, quiet = -1, trend = 0, found = false; const at = jump ? 90 + Math.floor(40 * r.u()) : Infinity
    for (let d = 0; d < DAYS; d++) {
      slow = 0.7 * slow + Math.sqrt(1 - 0.49) * r.n(); trend += 0.1 * r.n() - 0.01
      if (r.u() < 0.5) { const watts = 160 + 8 * r.n(); rides.push(ride(FROM + d, watts, 130 + trend + (watts - 160) * 90 / 250 + noise * (Math.sqrt(1 - linked) * r.n() + Math.sqrt(linked) * slow) + (d >= at && d < at + 14 ? jump : 0))) }
      if (d < 56 || d <= quiet || !rides.length) continue
      const x = drift(rides.slice(-40), isoOf(FROM + d), { ftp: 250 })
      if (x?.state === 'high') { if (d >= at && d < at + 14) { if (!found) { found = true; caught++; wait += d - at } } else if (d < at) asked++; quiet = d + 14 }
    }
  }
  return jump ? `${Math.round(100 * caught / RIDERS)}% caught within 14 days, after ${(wait / Math.max(1, caught)).toFixed(1)} days on average` : `${(asked / RIDERS / ((DAYS - 56) / 91)).toFixed(2)} questions in three months`
}
for (const noise of [2, 3, 4]) for (const linked of [0, 0.4]) console.log(`ride to ride ${noise} bpm, ${Math.round(100 * linked)}% shared between days: nothing wrong ${run(noise, linked, 0)}; +6 bpm ${run(noise, linked, 6)}; +9 bpm ${run(noise, linked, 9)}`)
