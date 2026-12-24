// A local, aggregate walk through the archive. Never save ride details or change a plan.
import { isDeepStrictEqual } from 'node:util'
import { readFileSync } from 'node:fs'
import { dayOf, isoOf } from '../src/calc/plan.ts'
import { compareWorkout, recordedDay, replayMorning, morningFitness } from '../src/ui/history.ts'
import { parseLocal } from '../src/ui/local.ts'

const verify = process.argv.includes('--verify')
const [from, through] = process.argv.slice(2).filter(s => s !== '--verify')
const data = parseLocal(readFileSync('local/rides.json', 'utf8'))
const first = Math.min(...data.rides.map(r => dayOf(r.date))), last = dayOf(data.today) - 1
function date(s: string | undefined, fallback: number) {
  if (!s) return fallback
  if (!Number.isFinite(dayOf(s)) || isoOf(dayOf(s)) !== s) throw Error('Use YYYY-MM-DD')
  return dayOf(s)
}
const start = date(from, first), end = date(through, last)
if (!data.rides.length || start < first || end > last || start > end) throw Error('Choose completed days in this archive')
const plans = { rest: 0, easy: 0, hard: 0, race: 0 }
const results = { daysWithoutBaseline: 0, missingStreamDays: 0, daysWithIntervals: 0, daysWithMeasuredIntervals: 0, hardDays: 0,
  hardDaysAlsoPlannedHard: 0, hardDaysWithRace: 0, plannedHardDaysWithNoRide: 0,
  sameFormat: 0, sameRepetitions: 0, comparableTargets: 0, alternativeEstimates: 0 }
let verified = 0, assessments = 0
for (let i = start; i <= end; i++) {
  const date = isoOf(i), morning = replayMorning(data, date)
  const actual = recordedDay(data, date)
  if (verify) {
    const prefix = { today: date, rides: data.rides.filter(r => r.date < date), missingDates: data.missingDates?.filter(d => d < date),
      meterChanged: data.meterChanged && data.meterChanged < date ? data.meterChanged : undefined }
    if (!isDeepStrictEqual(morning, replayMorning(prefix, date))) throw Error('Morning changed after truncation on ' + date)
    verified++
    if ((i - start) % 40 === 0 || actual.intervals.length) {
      if (!isDeepStrictEqual(morningFitness(data, date), morningFitness(prefix, date))) throw Error('Fitness changed after truncation on ' + date)
      assessments++
    }
  }
  if (!morning) { results.daysWithoutBaseline++; continue }
  const { day } = morning.workout
  if (day.date !== i || morning.ftpDate! >= date) throw Error('Unexpected planning date')
  plans[day.kind]++
  if (actual.missing) results.missingStreamDays++
  if (actual.intervals.length) results.daysWithIntervals++
  if (actual.intervals.some(r => r.facts?.workout)) results.daysWithMeasuredIntervals++
  if (actual.day?.hard) {
    results.hardDays++
    if (day.kind === 'hard') results.hardDaysAlsoPlannedHard++
    if (actual.race) results.hardDaysWithRace++
  }
  if (!actual.day && !actual.missing && day.kind === 'hard') results.plannedHardDaysWithNoRide++
  const match = compareWorkout(morning, actual)
  if (match) {
    if (match.sameFormat) results.sameFormat++
    if (match.sameFormat && match.complete) results.sameRepetitions++
    if (match.difference !== null) {
      if (match.prescribed) results.comparableTargets++
      else results.alternativeEstimates++
    }
  }
}
console.log({ from: isoOf(start), through: isoOf(end), plans, results, ...(verify && { verified, assessments }) })
