// Reads a folder of ride files saved from the intervals.icu API and writes local/rides.json,
// which the development server shows as "Your rides". The local/ folder is ignored by git and
// is never part of the built page.
//   npm run local -- <activities.json> <folder of streams> [date the power meter changed] [indoor|outdoor|all]
// Positions are read from local/gps/<ride id>.csv (lat,lng for every second) when they exist.
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { accountOf, inOrder, isCycling, readList, streamOf, summaryOf, thresholds, type Activity, type SavedStream } from '../src/connect/activity.ts'

const [list, folder, meterChanged, meterScope] = process.argv.slice(2)
if (!list || !folder || (meterScope && !['indoor', 'outdoor', 'all'].includes(meterScope))) { console.error('Usage: npm run local -- <activities.json> <folder of streams> [YYYY-MM-DD] [indoor|outdoor|all]'); process.exit(1) }

function positions(id: string) {
  const f = join('local/gps', `${id}.csv`); if (!existsSync(f)) return {}
  const rows = readFileSync(f, 'utf8').trim().split('\n').slice(1).map(l => l.split(',').map(v => v === '' ? NaN : Number(v)))
  return { lat: rows.map(r => r[0]!), lng: rows.map(r => r[1]!) }
}
const fileOf = (a: Activity) => join(folder, `${a.id}.json`), saved = (a: Activity) => existsSync(fileOf(a))

const all = readList(JSON.parse(readFileSync(list, 'utf8'))); if (!all) { console.error(`${list} holds no list of activities`); process.exit(1) }
const activities = inOrder(all.filter(isCycling)), limits = thresholds(activities, saved)
const rides = activities.filter(saved).map(a => summaryOf(a, streamOf(JSON.parse(readFileSync(fileOf(a), 'utf8')) as SavedStream[], positions(a.id)), limits.get(a.id)!))
const now = new Date(), today = new Date(now.getTime() - now.getTimezoneOffset() * 6e4).toISOString().slice(0, 10), account = accountOf(activities, saved, today)
mkdirSync('local', { recursive: true }); writeFileSync('local/rides.json', JSON.stringify({ today, ...account, meterChanged, meterScope, rides }))
const why: Record<string, number> = {}; for (const r of rides) why[r.reason ?? 'used'] = (why[r.reason ?? 'used'] ?? 0) + 1
console.log(`${rides.length} rides read, ${account.missingDates?.length ?? 0} without a file`, why)
