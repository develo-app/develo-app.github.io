// Benchmark detection against explicit positive labels in the local import.
// Only aggregate counts leave this script. A missing label tells us nothing.
import { readFileSync } from 'node:fs'
import { withoutCopies } from '../src/calc/clean.ts'
import type { RideSummary } from '../src/calc/evaluate.ts'
import { workoutId } from '../src/calc/workouts.ts'
import { parseLocal } from '../src/ui/local.ts'

const rides = withoutCopies(parseLocal(readFileSync('local/rides.json', 'utf8')).rides)
const eligible = rides.filter(r => !r.race && !r.commute)
function counts(rows: RideSummary[]) {
  const tagged = rows.filter(r => r.intervalTag)
  const measured = tagged.filter(r => r.facts?.workout)
  return {
    tagged: tagged.length, measured: measured.length, tagOnly: tagged.length - measured.length,
    taggedWithoutPower: tagged.filter(r => !r.facts).length,
    matchedLibrary: measured.filter(r => workoutId(r.facts!.workout!)).length,
    measuredWithoutTag: rows.filter(r => !r.intervalTag && r.facts?.workout).length
  }
}
console.table({ all: counts(eligible), indoors: counts(eligible.filter(r => r.indoor)), outdoors: counts(eligible.filter(r => !r.indoor)) })
console.log('Tagged races or commutes excluded', rides.filter(r => r.intervalTag && (r.race || r.commute)).length)
console.log('Untagged rides have unknown workout status. A tag confirms intent only.')
if (!rides.some(r => r.intervalTag)) console.log('No interval tags found. Reimport from the activity list with npm run local to include available tags.')
