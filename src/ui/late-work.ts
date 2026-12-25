// What "late in a ride" means on every page: after this much work. The rider's choice is kept with the settings.
import { LATE_WORK, suggestedFor, WORK_STEP } from '../calc/durability.ts'
import { dayOf, isoOf } from '../calc/plan.ts'
import { planTime } from './draw-plan.ts'
import { riderSettings, setRider } from './settings.ts'
import { loaded, state } from './state.ts'

export const kjText = (kj: number) => `${kj.toLocaleString('en-US')} kJ`
const found = new WeakMap<object, number>()
function suggested() {
  const k = loaded(), had = found.get(k); if (had) return had
  const kj = suggestedFor(k.rides, isoOf(dayOf(state.source.today) - 365), state.source.ftp); found.set(k, kj); return kj
}
export const lateWork = () => riderSettings(state.source.id).late ?? suggested()
export const lateChosen = () => riderSettings(state.source.id).late !== undefined
export const setLateWork = (kj: number | undefined) => setRider(state.source.id, { late: kj })
export const lateName = () => `Power after ${kjText(lateWork())}`
/** An amount of work as time at an easy pace for this rider. */
export function workMeaning(kj: number): string {
  const easy = 5 * Math.round(0.6 * state.source.ftp / 5); if (!(easy > 0)) return ''
  return `Work is your power added up over time. At ${easy} W, an easy pace for you, ${kjText(kj)} takes about ${planTime(Math.round(kj * 1000 / easy / 300) / 12)}.`
}
/** Every amount that can be chosen, up to what the rides reach and at least 3,000 kJ. */
export const workChoices = (reached: number) => Array.from({ length: Math.floor(Math.min(LATE_WORK.most, Math.max(3000, reached)) / WORK_STEP) }, (_, i) => (i + 1) * WORK_STEP)
