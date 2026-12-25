// Makes src/ui/welcome.json, the numbers behind the two pictures on the welcome page, for each week of about a year ahead.
// Run `npm run welcome` when the rides of the first made-up rider or the calculations change, and about once a year. Without
// it, or after its last week, the page works the pictures out itself, which takes a second or more.
import { writeFileSync } from 'node:fs'
import { mondayOf, weekOf } from '../src/calc/answer.ts'
import { summarize, type RideSummary } from '../src/calc/evaluate.ts'
import { dayOf, isoOf } from '../src/calc/plan.ts'
import { demoWeeks, ftpNow, localDate, progressOf, RIDERS, TODAY } from '../src/demo.ts'
import { loaded, makeSource } from '../src/ui/state.ts'
import { climbPicture, fitnessPicture, type ClimbPicture, type Shipped } from '../src/ui/welcome-data.ts'

const AHEAD = 60, p = RIDERS[0]!, from = Math.max(weekOf(TODAY), weekOf(process.argv[2] ?? localDate())), known = new Map<string, RideSummary[]>()
const out: Shipped = { rider: p.id, week: from, roads: [], weeks: [] }

/** The rides before the Sunday of a week. A ride depends only on its week and on the rider's progress then, so most are read once. */
function ridesIn(last: number) {
  const name = (w: number) => w === last ? `${w} so far` : `${w} ${progressOf(p, last - w)}`, all = Array.from({ length: p.weeks + 1 }, (_, i) => last - p.weeks + i), missing = new Set(all.filter(w => !known.has(name(w))))
  for (const w of missing) known.set(name(w), [])
  for (const rides of demoWeeks(p, isoOf(dayOf(mondayOf(last)) + 6), w => missing.has(w))) if (rides.length) known.set(name(weekOf(rides[0]!.date)), rides.map(summarize))
  return all.flatMap(w => known.get(name(w))!)
}
for (let week = from; week < from + AHEAD; week++) {
  const all = ridesIn(week), on = (day: number) => { const today = isoOf(dayOf(mondayOf(week)) + day), rides = all.filter(r => r.date < today); return loaded(makeSource({ id: `${week} ${day}`, label: '', about: '', estimate: ftpNow(p), today, own: false }, () => rides)) }
  const climbs = [on(1), on(6)].map((data): ClimbPicture => {
    const { road, climb } = climbPicture(data)!, same = out.roads.findIndex(r => JSON.stringify(r) === JSON.stringify(road))
    return { ...climb, road: same < 0 ? out.roads.push(road) - 1 : same }
  })
  out.weeks.push({ fitness: fitnessPicture(on(6).result!), climbs: [climbs[0]!, climbs[1]!] })
  process.stdout.write('.')
}
const file = new URL('../src/ui/welcome.json', import.meta.url), text = JSON.stringify(out) + '\n'
writeFileSync(file, text)
console.log(`\n${out.weeks.length} weeks from ${mondayOf(from)}, ${Math.round(text.length / 1024)} KB`)
