// Writing the plan to a made-up intervals.icu calendar.
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { icuText } from '../src/calc/icu-workout.ts'
import { buildSteps, minSeconds, type WorkoutId } from '../src/calc/library.ts'
import { idOf, mayWrite, syncCalendar, type Entry, type Outcome, type Written } from '../src/connect/calendar.ts'

type Event = { id: number; external_id?: string; category: string; start_date_local: string; name: string; description: string; oauth_client_id?: number }
function calendar(o: { status?: number } = {}) {
  const events: Event[] = [], asked: string[] = []; let n = 100
  const fetch = async (address: string, how: RequestInit) => {
    const u = new URL(address), method = how.method ?? 'GET'; asked.push(`${method} ${u.pathname}`); assert.equal(new Headers(how.headers).get('Authorization'), 'Bearer t'); if (o.status) return new Response('', { status: o.status })
    if (method === 'GET') { const [a, b] = [u.searchParams.get('oldest')!, u.searchParams.get('newest')!]; return Response.json(events.filter(e => e.start_date_local.slice(0, 10) >= a && e.start_date_local.slice(0, 10) <= b)) }
    const body = JSON.parse(String(how.body))
    if (method === 'PUT') { for (const d of body) events.splice(events.findIndex(e => e.id === d.id), 1); return new Response('') }
    // This server tidies the text, as the real one may do.
    return Response.json(body.map((e: Event) => { const tidy = { ...e, description: `${e.description.replaceAll('- ', '-  ')}\nLoad 60`, oauth_client_id: 7 }, had = events.find(v => v.external_id === e.external_id && v.oauth_client_id === 7); if (had) return Object.assign(had, tidy); const made = { ...tidy, id: n++ }; events.push(made); return made }))
  }
  return { events, asked, fetch }
}
const ride = (date: string, name = 'Easy ride', text = '- 60m 150w'): Entry => ({ date, category: 'WORKOUT', name, text, secs: 3600 }), week = [ride('2026-12-28'), ride('2026-12-29', '30/15s at 296 W', '- 8m 125w'), ride('2026-12-31')]
const run = async (c: ReturnType<typeof calendar>, want: Entry[], written: Written = {}, from = '2026-12-28') => { const r = await syncCalendar({ token: 't', from, to: '2027-01-10', want, written, fetch: c.fetch, base: 'https://x', clientId: '7' }); return r as Outcome }

test('the plan is written once, and only what changed is written again', async () => {
  const c = calendar(), a = await run(c, week); assert.deepEqual([a.added, a.changed, a.removed, a.theirs], [3, 0, 0, []]); assert.equal(c.events.length, 3); assert.equal(c.events[1]!.start_date_local, '2026-12-29T00:00:00')
  const b = await run(c, week, a.written); assert.deepEqual([b.added, b.changed, b.removed, b.theirs], [0, 0, 0, []]); assert.equal(c.asked.at(-1), 'GET /api/v1/athlete/0/events')
  const d = await run(c, [week[0]!, ride('2026-12-29', '4 x 8 min at 260 W'), ride('2026-12-30')], b.written); assert.deepEqual([d.added, d.changed, d.removed, d.theirs], [1, 1, 1, []]); assert.deepEqual(c.events.map(e => e.name).sort(), ['4 x 8 min at 260 W', 'Easy ride', 'Easy ride'])
})
test('nothing that Develo did not make is touched, even with a similar id', async () => {
  const c = calendar(); c.events.push({ id: 1, category: 'WORKOUT', start_date_local: '2026-12-28T00:00:00', name: 'Coach', description: 'x' }, { id: 2, external_id: 'develo-ride-2026-12-30', category: 'WORKOUT', start_date_local: '2026-12-30T00:00:00', name: 'Other app', description: 'y', oauth_client_id: 9 })
  const a = await run(c, week); const b = await run(c, [], a.written); assert.equal(b.removed, 3); assert.deepEqual(c.events.map(e => e.id), [1, 2])
})
test('an entry the rider moved, edited or deleted stays that way', async () => {
  const c = calendar(), a = await run(c, week); c.events[0]!.start_date_local = '2026-12-30T00:00:00'; c.events[1]!.description = 'My own version'; c.events.splice(2, 1)
  const b = await run(c, [ride('2026-12-28', 'New'), ride('2026-12-29', 'New'), ride('2026-12-31', 'New')], a.written); assert.deepEqual([b.added, b.changed, b.removed], [0, 0, 0]); assert.deepEqual(b.theirs, ['2026-12-28', '2026-12-29', '2026-12-31'])
  const d = await run(c, [], b.written); assert.equal(d.removed, 0); assert.equal(c.events.length, 2)
})
test('a cleared calendar is filled again, and past days are left alone', async () => {
  const c = calendar(), a = await run(c, week); c.events.length = 0; const b = await run(c, week, a.written); assert.equal(b.added, 3)
  const d = await run(c, [ride('2026-12-31')], b.written, '2026-12-30'); assert.deepEqual([d.added, d.changed, d.removed], [0, 0, 0]); assert.equal(c.events.length, 3)
})
test('a race goes to the calendar with its kind, unless the rider has one there already', async () => {
  const c = calendar(), race: Entry = { date: '2027-01-03', category: 'RACE_B', name: 'Hill climb', text: '', secs: 5400 }; assert.equal((await run(c, [race])).added, 1); assert.equal(c.events[0]!.category, 'RACE_B'); assert.equal(idOf(race), 'develo-race-2027-01-03')
  const own = calendar(); own.events.push({ id: 5, category: 'RACE_A', start_date_local: '2027-01-03T00:00:00', name: 'Mine', description: '' }); assert.equal((await run(own, [race])).added, 0)
})
test('problems have a reason, and the permission is checked by name', async () => {
  for (const [status, why] of [[403, 'noPermission'], [401, 'notConnected'], [429, 'busy'], [500, 'server']] as const) { const r = await syncCalendar({ token: 't', from: '2026-12-28', to: '2027-01-10', want: week, written: {}, fetch: calendar({ status }).fetch, base: 'https://x', clientId: '7' }); assert.deepEqual(r, { ok: false, why }) }
  assert.deepEqual([mayWrite(['ACTIVITY:READ']), mayWrite(['ACTIVITY:READ', 'CALENDAR:WRITE'])], [false, true])
})
test('workout text has every second, and repeats are written once', () => {
  const secs = (text: string) => { let total = 0, times = 1; for (const l of text.split('\n')) { const n = /^(\d+)x$/.exec(l); if (n) times = Number(n[1]); else if (!l) times = 1; else { const t = /^- (?:[A-Za-z -]+ )?(?:(\d+)m)?(?:(\d+)s)? (?:\d+w|freeride)$/.exec(l); assert.ok(t, l); total += times * (60 * Number(t[1] ?? 0) + Number(t[2] ?? 0)) } } return total }
  for (const id of ['30/15', '4 x 8', 'long', 'down', 'down3', 'vary', 'sprint', 'sweet60', 'Easy'] as const) { const hours = id === 'Easy' ? 1.25 : minSeconds(id as WorkoutId) / 3600 + .1, steps = buildSteps(id, 250, hours, 240), text = icuText(steps); assert.equal(secs(text), steps.reduce((a, s) => a + s.secs, 0), id) }
  const text = icuText(buildSteps('30/15', 296, 1.25, 252)); if (process.env.SHOW) console.log(text); assert.equal(text.match(/^\d+x$/gm)?.length, 3); assert.match(text, /- 30s 296w\n- 15s 148w/); assert.match(icuText(buildSteps('30/15', 296, 1.25, 252, { feel: true })), /30s freeride/)
})
