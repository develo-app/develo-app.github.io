// What the app says. Kept apart from the page so the wording can be tested.
import { isBase, mondayOf, RULE, RULE_LONG } from './calc/answer.ts'
import type { Comparison, Result, RideRow } from './calc/evaluate.ts'
import type { WeekStatus } from './calc/weekly.ts'

export const day = (date: string, year = false) => new Date(date + 'T00:00:00Z').toLocaleDateString('en-US', { month: 'short', day: 'numeric', ...(year ? { year: 'numeric' } : {}), timeZone: 'UTC' })
export const month = (date: string) => new Date(date + 'T00:00:00Z').toLocaleDateString('en-US', { month: 'long', year: 'numeric', timeZone: 'UTC' })
export const AGAINST = { year: 'Compared with the past year', twoYears: 'Compared with two years ago' }
export const TITLE = { better: 'Better', same: 'About the same', slipping: 'Slipping', unknown: "Can't tell yet" }
const count = (n: number, what: string) => `${n} ${what}${n === 1 ? '' : 's'}`

export const RIDE_REASON: Record<NonNullable<RideRow['reason']>, string> = {
  noPower: 'No power data', noHr: 'No heart rate data', short: 'Too short once the first 10 minutes are skipped', coasting: 'Too much coasting',
  easy: 'Power or heart rate was too low to compare', uneven: 'Power was not steady', drifting: 'Heart rate was still changing',
}
export const WEEK_REASON: Record<Exclude<WeekStatus, 'ok'>, string> = {
  few: 'Not enough steady riding that week', narrow: 'Heart rate barely varied that week', unclear: 'Power and heart rate did not line up that week', offRange: 'Too little riding near the comparison heart rate that week',
}
export function whyNot(r: RideRow) {
  if (r.counted) return ''
  if (r.reason) return RIDE_REASON[r.reason]
  if (r.period === 'other') return 'Outside both comparison periods'
  return r.weekStatus && r.weekStatus !== 'ok' ? WEEK_REASON[r.weekStatus] : 'The week is not over yet'
}

/** First look at which the earlier period could hold enough weeks, or null when it already does. */
export function firstPossibleLook(r: Result) {
  const a = r.comparisons[0]!.answer
  const good = r.weeks.filter(w => w.status === 'ok').map(w => w.week)
  if (a.nBase >= RULE.minBase) return null
  const need = good.length >= RULE.minBase ? good[RULE.minBase - 1]! + RULE.recent + RULE.gap : null
  return need === null ? null : Math.max(r.nextLook, Math.ceil(need / RULE.every) * RULE.every)
}
/** A look covers weeks up to its own, so it happens on the Monday after. */
export const lookDate = (look: number) => mondayOf(look + 1)

export function explain(r: Result, c: Comparison = r.comparisons[0]!): { lead: string; detail: string } {
  const a = c.answer, { recent, gap, base } = c.rule, W = Math.round(Math.abs(a.change)), bpm = Math.round(Math.abs(a.change) / r.corrections.slope), lo = Math.round(a.change - a.likely), hi = Math.round(a.change + a.likely)
  const from = month(mondayOf(a.now - recent - gap - base + 1)), to = month(mondayOf(a.now - recent - gap)), then = `from ${from} to ${to}`
  const signed = (v: number) => (v > 0 ? '+' : v < 0 ? '−' : '') + Math.abs(v), likely = `The true change is most likely between ${signed(lo)} and ${signed(hi)} W.`
  const tired = "These numbers can also shift when you're tired or sick, when you start a new medication, or when you change power meters."
  if (a.verdict === 'better') return { lead: `You're making about ${W} W more at ${r.hrRef} bpm than you did ${then}.`, detail: `At the same power, your heart rate is about ${bpm} bpm lower. ${likely} ${tired}` }
  if (a.verdict === 'slipping') return { lead: `You're making about ${W} W less at ${r.hrRef} bpm than you did ${then}.`, detail: `At the same power, your heart rate is about ${bpm} bpm higher. ${likely} ${tired}` }
  if (a.verdict === 'same') return { lead: `You're making about the same power at ${r.hrRef} bpm as you did ${then}.`, detail: `${likely}` }
  const look = firstPossibleLook(r)
  if (a.nBase < RULE.minBase) return { lead: 'You don\'t have enough earlier rides to compare with yet.', detail: `You have ${count(r.weeks.filter(w => w.status === 'ok').length, 'week')} with enough steady riding so far.` + (look ? ` If you keep riding, you could get your first answer on ${day(lookDate(look), true)}.` : '') }
  if (a.nRecent < RULE.minRecent) return { lead: 'You don\'t have enough recent steady riding to compare.', detail: `You had enough steady riding in ${a.nRecent} of the latest ${RULE.recent} weeks, and you need at least ${RULE.minRecent}.` }
  // Short of the margin, so no likely range: one that leaves out zero would read as an answer.
  return { lead: `Your power at ${r.hrRef} bpm looks about ${W} W ${a.change < 0 ? 'lower' : 'higher'} than it was ${then}, but that isn't enough to rule out chance.`, detail: `For a clear answer, the change would need to be about ${Math.ceil(a.half)} W. A smaller difference will show up now and then even if your fitness hasn't changed.` }
}

/** Every answer in one line, with the clear ones first. */
export function summary(r: Result) {
  const say = (c: Comparison) => {
    const year = c.id === 'year', v = c.answer.verdict
    return v === 'better' ? year ? 'Better than over the past year.' : 'Better than two years ago.' : v === 'slipping' ? year ? 'Slipping from the past year.' : 'Below your level from two years ago.'
      : v === 'same' ? `About the same as ${year ? 'over the past year' : 'two years ago'}.` : `Too early to tell against ${year ? 'the past year' : 'two years ago'}.`
  }
  return [...r.comparisons].sort((a, b) => Number(a.answer.verdict === 'unknown') - Number(b.answer.verdict === 'unknown')).map(say).join(' ')
}

/** Said in place of the two-year answer while there is too little riding from that time. */
export function noLongAnswer(r: Result) {
  const now = r.comparisons[0]!.answer.now, { recent, gap, base, minBase } = RULE_LONG, n = r.weeks.filter(w => w.status === 'ok' && isBase(w.week, now, RULE_LONG)).length
  return { lead: "You don't have enough rides from two years ago to compare with yet.", detail: `At least ${minBase} weeks with enough steady riding are needed from ${month(mondayOf(now - recent - gap - base + 1))} to ${month(mondayOf(now - recent - gap))}, and you have ${n === 0 ? 'none' : n}.` }
}

/** One thing to try, never a list. */
export function suggest(r: Result, ftp: number): { title: string; text: string } {
  const a = r.comparisons[0]!.answer
  const recent = r.weeks.filter(w => w.week > a.now - RULE.recent && w.status !== 'ok'), narrow = recent.filter(w => w.status === 'narrow').length
  const five = (share: number) => Math.round(ftp * share / 5) * 5
  if (a.nRecent < RULE.minRecent && narrow > recent.length / 2) return { title: 'A harder 10 minutes in one easy ride', text: 'In the middle of an easy ride, go a bit harder than usual for 10 minutes, but keep it comfortable. Your heart rate was nearly the same on all of your recent rides, so it is hard to tell how your power changes with it.' }
  if (a.nRecent < RULE.minRecent) return { title: 'Two steady rides a week', text: 'Try to ride at least twice a week for 45 minutes or more, with few stops and surges. That is usually enough to include a week in the comparison.' }
  return { title: 'A short test on your next easy indoor ride', text: `Warm up for 10 minutes, then ride 10 minutes at ${five(0.5)} W and 10 minutes at ${five(0.6)} W. If you repeat this every couple of weeks at the same power, you can compare your heart rate from one test to the next.` }
}
