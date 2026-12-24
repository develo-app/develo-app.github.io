// Rides saved on this computer by `npm run local`. Only the development server has them; the
// built page leaves this out.
import type { MeterScope } from '../calc/endurance-progress.ts'
import type { RideSummary } from '../calc/evaluate.ts'

export interface LocalRides { rollingFtp?: { date: string; watts: number }; today: string; ftp: number; meterChanged?: string; meterScope?: MeterScope; missingDates?: string[]; rides: RideSummary[] }
const MAY_BE_MISSING = new Set(['w', 'hr', 'temp', 'watts', 'seW', 'seHr', 'ftp', 'np', 'miles', 'gap'])

export function parseLocal(text: string): LocalRides {
  return JSON.parse(text, (k, v) => v === null && MAY_BE_MISSING.has(k) ? NaN : v)
}

export async function localRides(): Promise<LocalRides | null> {
  const r = await fetch('/local/rides.json').catch(() => null)
  if (!r?.ok || !r.headers.get('content-type')?.includes('json')) return null
  return parseLocal(await r.text())
}
