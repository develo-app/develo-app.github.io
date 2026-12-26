import './fixed-date.ts'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import { climbingOf, climbsOn, courseFrom, fitRider, guess, MODEL, powerCurve, rangeOf, rideCourse, speedAt, wholeClimb, type Body } from '../src/calc/course.ts'
import type { RideSummary } from '../src/calc/evaluate.ts'
import { readRoute } from '../src/files/route.ts'
import { cleanCourses } from '../src/ui/courses.ts'
import { RIDERS } from '../src/demo.ts'
import { choose, loaded, sources, state } from '../src/ui/state.ts'

const body: Body = { kg: 70, kit: 10, cda: .36 }
/** Ten kilometers north, with a height for each distance. */
const road = (up: (m: number) => number, meters = 10000) => courseFrom('Road', Array.from({ length: 401 }, (_, i): [number, number, number] => [45 + i / 400 * meters / 111195, 7, up(i / 400 * meters)]))!
const famous = JSON.parse(readFileSync(new URL('../src/famous.json', import.meta.url), 'utf8')) as { id: string; meters: number; road: [number, number, number][] }[]

test('the speed balances the power against gravity, rolling, and air', () => {
  for (const [w, grade] of [[250, .08], [200, 0], [300, .03], [120, -.01]] as const) {
    const v = speedAt(w, grade, 0, body), need = v * 80 * 9.81 * (grade / Math.hypot(1, grade) + MODEL.rolling) + .5 * 1.225 * body.cda * v ** 3
    assert.ok(Math.abs(need - w * MODEL.drive) < .5, `${w} ${grade} ${v} ${need}`)
  }
  assert.equal(speedAt(0, -.12, 0, body), MODEL.most); assert.ok(speedAt(200, .08, 0, body) > speedAt(200, .08, 0, { ...body, kg: 80 })); assert.ok(speedAt(250, 0, 2000, body) > speedAt(250, 0, 0, body))
})
test('the work of a climb is the energy it takes, and more power or less weight is faster', () => {
  const c = road(m => m * .08), r = rideCourse(c, 250, body), work = r.average * r.time * MODEL.drive, lift = 80 * 9.81 * 800
  assert.ok(work > lift * 1.05 && work < lift * 1.12, `${work / lift}`)
  assert.ok(rideCourse(c, 275, body).time < r.time); assert.ok(rideCourse(c, 250, { ...body, kg: 65 }).time < r.time)
  assert.ok(rideCourse(road(m => 2000 + m * .08), 250, body).time > r.time)
  // The heights a rider trains at are where the power comes from.
  assert.ok(rideCourse(road(m => 2000 + m * .08), 250, body, 2000).time < rideCourse(road(m => 2000 + m * .08), 250, body, 0).time)
})
test('hills get more power than descents, for the same normalized power', () => {
  const c = road(m => m < 5000 ? m * .05 : 250 - (m - 5000) * .05), r = rideCourse(c, 200, body), dt = r.secs.slice(1).map((s, i) => s - r.secs[i]!), np = (dt.reduce((s, t, i) => s + r.watts[i]! ** 4 * t, 0) / r.time) ** .25
  assert.ok(Math.abs(np - 200) < 2, String(np)); assert.ok(r.watts[50]! > 200 && r.watts.at(-50)! < 120)
})
test('a longer course is ridden at less power', () => {
  const curve = powerCurve([], '2026-12-16', 250); assert.equal(Math.round(curve(3600)), 250); assert.ok(curve(7200) < 250 && curve(7200) > 235)
  const rides = [{ date: '2026-12-01', facts: { efforts: [{ secs: 300, watts: 330 }, { secs: 1200, watts: 280 }, { secs: 60, watts: 300 }] } }, { date: '2026-05-01', facts: { efforts: [{ secs: 300, watts: 400 }] } }] as unknown as RideSummary[], own = powerCurve(rides, '2026-12-16', 250)
  assert.equal(own(300), 330); assert.ok(own(600) < 330 && own(600) > 280); assert.equal(own(60), 330)
  const short = guess(road(m => m * .06, 5000), curve, body), far = guess(road(m => m * .03, 60000), curve, body); assert.ok(short.power > far.power); assert.ok(Math.abs(curve(short.time) - short.power) < 1)
})
test('the famous climbs have the size they are known for', () => {
  for (const [id, km, up] of [['alpe-dhuez', 13.8, 1120], ['mont-ventoux', 21.4, 1610], ['tourmalet', 19, 1404], ['galibier', 18.1, 1245], ['stelvio', 24.3, 1808], ['old-la-honda', 5.4, 393]] as const) {
    const f = famous.find(v => v.id === id)!, c = courseFrom(id, f.road, f.meters)!; assert.ok(Math.abs(c.meters.at(-1)! / 1000 / km - 1) < .05, `${id} ${c.meters.at(-1)}`); assert.ok(Math.abs(climbingOf(c) / up - 1) < .04, `${id} ${climbingOf(c)}`)
    const whole = wholeClimb(c, rideCourse(c, 250, body)); assert.equal(whole.detail!.secs.at(-1), whole.secs); assert.ok(whole.detail!.road.length > 100); assert.ok(whole.detail!.watts.every(w => w > 150 && w < 320))
  }
  assert.equal(new Set(famous.map(f => f.id)).size, famous.length)
})
test('the climbs of a longer course are found with their times', () => {
  const c = road(m => m < 10000 ? 0 : m < 16000 ? (m - 10000) * .06 : 360, 30000), r = rideCourse(c, 220, body), all = climbsOn(c, r); assert.equal(all.length, 1); assert.ok(Math.abs(all[0]!.gain - 360) < 15); assert.ok(Math.abs(all[0]!.secs - (r.secs[all[0]!.end]! - r.secs[all[0]!.start]!)) <= 1)
})
test('the fit finds back the air resistance of the made-up riders, and says how far off it is', () => {
  choose(sources[0]!); const f = fitRider(loaded().rides, state.source.today, 70); assert.ok(f.own && f.rides >= 20 && f.error < .04, JSON.stringify(f)); assert.ok(f.cda > .2 && f.cda < .6)
  const none = fitRider([], state.source.today, 70); assert.deepEqual([none.own, none.cda, none.error], [false, MODEL.cda, MODEL.error]); const [a, b] = rangeOf(3600, f), [c, d] = rangeOf(3600, none); assert.ok(a > c && b < d); assert.equal(RIDERS.length, 3)
})
test('route files are read with and without times, and other files are not', () => {
  const gpx = (body: string) => `<?xml version="1.0"?><gpx><metadata><name>File</name></metadata>${body}</gpx>`, pt = (tag: string, i: number) => `<${tag} lat="${45 + i / 1000}" lon='7'><ele>${100 + i}</ele></${tag}>`, many = (tag: string) => Array.from({ length: 30 }, (_, i) => pt(tag, i)).join('')
  const r = readRoute(gpx(`<rte><name>Tour &amp; back</name>${many('rtept')}</rte>`))!; assert.equal(r.name, 'Tour & back'); assert.equal(r.points.length, 30); assert.deepEqual(r.points[3], [45.003, 7, 103])
  assert.equal(readRoute(gpx(`<trk><trkseg>${many('trkpt')}</trkseg></trk>`))!.name, 'File'); assert.equal(readRoute('{"a": 1}'), null); assert.equal(readRoute(gpx('')), null)
  assert.equal(readRoute(gpx('<trk><trkpt lat="1" lon="2"></trkpt></trk>'))!.points[0]![2], NaN); assert.equal(courseFrom('x', readRoute(gpx('<trk><trkpt lat="1" lon="2"></trkpt></trk>'))!.points), null)
})
test('damaged courses are left out', () => {
  const good = { id: 'my-abc', name: 'Loop', meters: 12000, road: Array.from({ length: 20 }, (_, i) => [45 + i / 1000, 7, 100]) }, said = { rider: 'own', course: 'my-abc', on: '2026-12-01', secs: 3000 }
  assert.deepEqual(cleanCourses({ own: [good, { ...good, id: '../x' }, { ...good, road: [[1, 2]] }, { ...good, meters: 'far' }], said: [said, { ...said, secs: -1 }, null] }), { own: [good], said: [said] }); assert.deepEqual(cleanCourses('x'), { own: [], said: [] })
})
