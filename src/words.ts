// What the app says. Kept apart from the page so the wording can be tested.
import { isBase, isRecent, lastLook, mondayOf, RULE, RULE_LONG, weekOf, type Answer } from './calc/answer.ts'
import type { Comparison, Result, RideRow } from './calc/evaluate.ts'
import type { WeekStatus } from './calc/weekly.ts'

export const day = (date: string, year = false) => new Date(date + 'T00:00:00Z').toLocaleDateString('en-US', { month: 'short', day: 'numeric', ...(year ? { year: 'numeric' } : {}), timeZone: 'UTC' })
export const month = (date: string) => new Date(date + 'T00:00:00Z').toLocaleDateString('en-US', { month: 'long', year: 'numeric', timeZone: 'UTC' })
export const AGAINST = { year: 'Compared with the past year', twoYears: 'Compared with two years ago' }
/** Without a clear answer there are two cases: a change was found but it could be chance, or there is nothing to compare yet. */
export const tooClose = (a: Answer) => a.verdict === 'unknown' && Number.isFinite(a.change)
export const titleOf = (a: Answer) => ({ better: 'Better', same: 'About the same', slipping: 'Slipping', unknown: tooClose(a) ? 'Too close to call' : 'Not enough rides yet' })[a.verdict]
/** The likely range in whole watts. */
const rangeOf = (a: Answer): [number, number] => [Math.round(a.change - a.likely) || 0, Math.round(a.change + a.likely) || 0]
/** False when the range leaves out zero although the change is too small for an answer. Such a range would read as an answer, and with looks every four
    weeks about a third of simulated riders whose fitness never changed got one within a year. So it is not put into words, and no page says "probably". The gauge draws it next to the change that a clear answer needs. */
export const showsRange = (a: Answer) => { const [lo, hi] = rangeOf(a); return !tooClose(a) || lo <= 0 && hi >= 0 }
export function likelyRange(a: Answer) {
  const [lo, hi] = rangeOf(a), side = (v: number) => v === 0 ? 'no change' : `${Math.abs(v)} W ${v > 0 ? 'higher' : 'lower'}`
  return lo > 0 ? `between ${lo} W and ${hi} W higher` : hi < 0 ? `between ${-hi} W and ${-lo} W lower` : `between ${side(lo)} and ${side(hi)}`
}
const count = (n: number, what: string) => `${n} ${what}${n === 1 ? '' : 's'}`

export const RIDE_REASON: Record<NonNullable<RideRow['reason']>, string> = {
  noPower: 'No power data', noHr: 'No heart rate data', short: 'Too short once the first 10 minutes are skipped', coasting: 'Too much coasting',
  easy: 'Power or heart rate was too low to compare', uneven: 'Power was not steady', drifting: 'Heart rate was still changing',
}
export const WEEK_REASON: Record<Exclude<WeekStatus, 'ok'>, string> = {
  few: 'Not enough steady riding that week', narrow: 'Heart rate barely varied that week', unclear: 'Power and heart rate did not line up that week', offRange: 'Too little riding near the comparison heart rate that week',
}
export function whyNot(r: RideRow, c: Comparison) {
  if (r.counted) return ''
  if (r.reason) return RIDE_REASON[r.reason]
  if (r.period === 'other') return canCount(r, c) ? `Can count from the update on ${canCount(r, c)}` : r.week > c.answer.now - c.rule.recent - c.rule.gap ? 'From the weeks between the two periods' : 'From before the earlier period'
  return r.weekStatus && r.weekStatus !== 'ok' ? WEEK_REASON[r.weekStatus] : 'The week is not over yet'
}
/** For a ride that is newer than the latest look: the date from which it can count. */
export function canCount(r: RideRow, c: Comparison) {
  return r.reason || r.week <= c.answer.now ? null : day(lookDate(lastLook(r.week + RULE.every - 1)))
}

/** The first look at which both periods could hold enough weeks, if every week from now on has enough steady riding. */
function earliestLook(good: number[], done: number) {
  const from = lastLook(done) + RULE.every, now = [...good, ...Array.from({ length: RULE.minBase + RULE.recent + RULE.gap + RULE.every }, (_, i) => done + 1 + i)]
  for (let look = from; ; look += RULE.every) if (now.filter(w => isBase(w, look)).length >= RULE.minBase && now.filter(w => isRecent(w, look)).length >= RULE.minRecent) return look
}
const goodWeeks = (r: Result) => r.weeks.filter(w => w.status === 'ok').map(w => w.week), doneIn = (r: Result) => r.done ?? r.nextLook - RULE.every
/** First look at which the earlier period could hold enough weeks, or null when it already does. */
export const firstPossibleLook = (r: Result) => r.comparisons[0]!.answer.nBase >= RULE.minBase ? null : earliestLook(goodWeeks(r), doneIn(r))
/** For a rider without any steady riding so far. */
export const firstAnswer = (today: string) => `The first answer needs ${RULE.minBase} weeks with steady rides that have both power and heart rate, and ${RULE.gap + RULE.recent} more weeks to compare with them. ${day(lookDate(earliestLook([], weekOf(today) - 1)), true)} is the earliest date for it.`
/** A look covers weeks up to its own, so it happens on the Monday after. */
export const lookDate = (look: number) => mondayOf(look + 1)

export function explain(r: Result, c: Comparison = r.comparisons[0]!): { lead: string; detail: string } {
  const a = c.answer, { recent, gap, base } = c.rule, W = Math.round(Math.abs(a.change)), bpm = Math.round(Math.abs(a.change) / r.corrections.slope)
  const from = month(mondayOf(a.now - recent - gap - base + 1)), to = month(mondayOf(a.now - recent - gap)), then = `from ${from} to ${to}`
  const likely = `The true change is likely ${likelyRange(a)}, with a confidence level of 95%.`
  const tired = "These numbers can also shift when you're tired or sick, when you start a new medication, or when you change power meters."
  if (a.verdict === 'better') return { lead: `You're making about ${W} W more at ${r.hrRef} bpm than you did ${then}.`, detail: `At the same power, your heart rate is about ${bpm} bpm lower. ${likely} ${tired}` }
  if (a.verdict === 'slipping') return { lead: `You're making about ${W} W less at ${r.hrRef} bpm than you did ${then}.`, detail: `At the same power, your heart rate is about ${bpm} bpm higher. ${likely} ${tired}` }
  if (a.verdict === 'same') return { lead: `You're making about the same power at ${r.hrRef} bpm as you did ${then}.`, detail: `${likely}` }
  const good = goodWeeks(r), soonest = day(lookDate(earliestLook(good, doneIn(r))), true)
  if (a.nBase < RULE.minBase) return { lead: 'You don\'t have enough earlier rides to compare with yet.', detail: `You have ${count(good.length, 'week')} with enough steady riding so far. ${good.length < RULE.minBase ? `The first answer needs at least ${RULE.minBase}, and ${RULE.gap + RULE.recent} more weeks to compare with them.` : `The first answer compares your first weeks with riding about ${Math.round((RULE.gap + RULE.recent) / 4.35)} months later.`} ${soonest} is the earliest date for it, if you keep riding.` }
  if (a.nRecent < RULE.minRecent) return { lead: 'You don\'t have enough recent steady riding to compare.', detail: `You had enough steady riding in ${a.nRecent} of the latest ${RULE.recent} weeks, and you need at least ${RULE.minRecent}. ${soonest} is the earliest date for an answer.` }
  return { lead: `Compared with ${from} to ${to}, the change in your power at ${r.hrRef} bpm is too close to call.`, detail: `${showsRange(a) ? `Your steady power is likely ${likelyRange(a)}. This range has a confidence level of 95%.` : `Your steady power was about ${W} W ${a.change < 0 ? 'lower' : 'higher'}.`} ${NEEDS(a)}` }
}
const NEEDS = (a: Answer) => `An answer of "better" or "slipping" needs a change of about ${Math.ceil(a.half)} W. The comparison is repeated every four weeks, so smaller differences show up now and then even if your fitness has not changed.`

/** Every answer in one line, with the clear ones first. */
export function summary(r: Result) {
  const say = (c: Comparison) => {
    const year = c.id === 'year', v = c.answer.verdict
    return v === 'better' ? year ? 'Better than over the past year.' : 'Better than two years ago.' : v === 'slipping' ? year ? 'Slipping from the past year.' : 'Below your level from two years ago.'
      : v === 'same' ? `About the same as ${year ? 'over the past year' : 'two years ago'}.` : `${tooClose(c.answer) ? 'Too close to call against' : 'Not enough rides yet to compare with'} ${year ? 'the past year' : 'two years ago'}.`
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
