// "Fitness progress": every kind of fitness at the top, and the one chosen in full below.
import { isBase, mondayOf, weekOf } from '../calc/answer.ts'
import type { Comparison, Result, RideRow } from '../calc/evaluate.ts'
import { AGAINST, day, explain, firstAnswer, firstPossibleLook, likelyRange, lookDate, noLongAnswer, showsRange, suggest, titleOf, WEEK_REASON, whyNot } from '../words.ts'
import { chart, dates, PERIOD } from './chart.ts'
import { h } from './dom.ts'
import { daysBetween, watts } from './format.ts'
import { gainText, shareFitness } from './fitness-picture.ts'
import { durabilityPart } from './durability.ts'
import { kjText, lateWork } from './late-work.ts'
import { below, kinds, low, nameOf, ORDER, round, setting, settled, SHORT_NAME, standing, statusOf, tested, whatOf, yearChange, type Key, type Kind, type Side } from './dimensions.ts'
import { emblem, history, range, spark, strip } from './draw-fitness.ts'
import { trend } from './draw-now.ts'
import { gauge, waiting } from './draw-work.ts'
import { against, answerText, answerTitle, clearest } from './now-summary.ts'
import { profilePage } from './fitness-profile.ts'
import { progressDashboard } from './progress-dashboard.ts'
import { go, headed, hero, note, noWait, type Kid, type Page, pills, place, plural } from './shared.ts'
import { loaded, state } from './state.ts'

export const ICON = { better: '▲', same: '=', slipping: '▼', unknown: '?' }
const comparison = (r: Result) => r.comparisons.find(c => c.id === state.against) ?? r.comparisons[0]!
const SHORT = { year: 'Past year', twoYears: 'Two years ago' }, FEW = 6
let reason: string | null = null, more = 0

/** One answer: which comparison, the verdict, its picture, and what it rests on. */
function answer(r: Result, c: Comparison, width: number, reach: number, explore: () => void) {
  const a = c.answer, text = explain(r, c), clear = a.verdict !== 'unknown', known = Number.isFinite(a.change), look = firstPossibleLook(r), first = r.weeks[0]!.week, done = weekOf(state.source.today) - 1, good = new Set(r.weeks.filter(w => w.status === 'ok').map(w => w.week)), ok = Array.from({ length: done - first + 1 }, (_, i) => good.has(first + i))
  return h('article', { class: `better-answer ${a.verdict}` }, h('h2', {}, AGAINST[c.id]), h('p', { class: 'better-verdict' }, h('span', { class: 'icon', 'aria-hidden': 'true' }, ICON[a.verdict]), titleOf(a)), h('p', { class: 'better-lead' }, text.lead),
    known ? gauge(a.change, a.likely, a.half, width, clear, reach, showsRange(a) ? likelyRange(a) : '') : a.nBase < c.rule.minBase && look !== null && h('figure', {}, waiting(ok, Math.max(0, look - done), width), h('figcaption', {}, h('span', {}, h('i', { class: 'yes' }), 'Enough steady riding'), ok.includes(false) && h('span', {}, h('i', { class: 'no' }), 'Not enough'), h('span', {}, h('i', { class: 'ahead' }), 'Weeks ahead'), h('span', {}, h('i', { class: 'flag' }), 'First possible answer'))),
    known && h('p', { class: 'note' }, 'The dot shows the estimated change. The thick line shows its likely range.'),
    h('p', { class: 'better-detail' }, text.detail), !known && noWait(loaded().rides),
    known && h('p', { class: 'better-weeks' }, h('b', {}, `${a.nRecent} of ${c.rule.recent}`), ' recent weeks and ', h('b', {}, `${a.nBase} of ${c.rule.base}`), ' earlier weeks had enough steady riding.'),
    r.comparisons.length > 1 && h('button', { type: 'button', class: 'more', click: explore }, 'See these weeks'))
}
function noAnswer(r: Result) {
  const t = noLongAnswer(r)
  return h('article', { class: 'better-answer none' }, h('h2', {}, AGAINST.twoYears), h('p', { class: 'better-verdict' }, 'Not enough rides yet'), h('p', { class: 'better-lead' }, t.lead), h('p', { class: 'better-detail' }, t.detail))
}

const used = (v: RideRow, c: Comparison) => v.counted ? `${PERIOD[v.period]} period` : whyNot(v, c)
const list = (rows: RideRow[], c: Comparison) => h('div', { class: 'better-rides' }, ...rows.map(v => h('a', { href: go(`ride/${encodeURIComponent(v.id)}`) }, h('span', { class: 'better-date' }, day(v.date, true)), h('span', { class: 'better-name' }, h('b', {}, v.name), `${v.minutes} min, ${place(v)}`),
  h('span', { class: 'better-steady' }, v.reason ? 'No steady riding' : `${Math.round(v.watts)} W at ${Math.round(v.hr)} bpm`), h('span', { class: `better-use${v.counted ? ' yes' : ''}` }, used(v, c)))))
const newest = (v: RideRow[]) => v.sort((a, b) => (b.start ?? b.date).localeCompare(a.start ?? a.date))

/** The week chosen in the picture, right below it. */
function weekPanel(r: Result) {
  const w = r.weeks.find(v => v.week === state.week), box = (...kids: (Node | string)[]) => h('div', { id: 'better-week', 'aria-live': 'polite' }, ...kids)
  if (!w) return box(note('Select a week to see its rides.'))
  const rows = newest(comparison(r).rides.filter(v => v.week === w.week))
  return box(h('h3', {}, `Week of ${day(mondayOf(w.week), true)}`), h('p', {}, w.status === 'ok' ? `Your power at ${r.hrRef} bpm was ${Math.round(w.power)} W.` : `This week was not used. ${WEEK_REASON[w.status]}.`), list(rows, comparison(r)))
}

/** Every ride in one of three groups. Left-out rides can be narrowed to one reason. */
function ridesPanel(r: Result): HTMLElement {
  const c = comparison(r), reasonOf = (v: RideRow) => whyNot(v, c), all = c.rides, sets = { counted: all.filter(v => v.counted), left: all.filter(v => !v.counted && v.period !== 'other'), all }, redo = () => document.getElementById('rides')!.replaceWith(ridesPanel(r))
  const why = [...sets.left.reduce((m, v) => m.set(reasonOf(v), (m.get(reasonOf(v)) ?? 0) + 1), new Map<string, number>())].sort((a, b) => b[1] - a[1]), most = why[0]?.[1] ?? 1
  const rows = newest([...sets[state.show]].filter(v => state.show !== 'left' || !reason || reasonOf(v) === reason)), shown = FEW + more
  return h('section', { id: 'rides' }, h('h2', {}, 'Rides'), h('p', {}, `${plural(sets.counted.length, 'ride')} ${sets.counted.length === 1 ? 'is' : 'are'} part of this comparison. ${sets.left.length ? `Another ${sets.left.length.toLocaleString('en-US')} from the same weeks ${sets.left.length === 1 ? 'was' : 'were'} left out.` : ''}`),
    pills('Which rides', state.show, [['counted', `Used (${sets.counted.length.toLocaleString('en-US')})`], ['left', `Left out (${sets.left.length.toLocaleString('en-US')})`], ['all', `All rides (${all.length.toLocaleString('en-US')})`]], k => { state.show = k; reason = null; more = 0; redo() }),
    state.show === 'left' && why.length > 0 && h('div', { class: 'better-reasons', role: 'group', 'aria-label': 'Reasons rides were left out' }, h('h3', {}, 'Reasons'), ...why.map(([t, n]) => h('button', { type: 'button', 'aria-pressed': String(reason === t), click: () => { reason = reason === t ? null : t; more = 0; redo() } }, h('span', {}, t), h('span', { class: 'better-line', 'aria-hidden': 'true' }, h('i', { style: `width:${(n / most * 100).toFixed(1)}%` })), h('b', {}, String(n))))),
    rows.length ? list(rows.slice(0, shown), c) : note('There are no rides to show.'),
    rows.length > shown && h('button', { type: 'button', class: 'more', click: () => { more += 30; redo() } }, `Show more (${(rows.length - shown).toLocaleString('en-US')})`))
}

/** The tested comparison for easy rides: both answers, the weeks behind them, and the rides behind those. */
function easyPart(r: Result, width: number, render: () => void): Kid[] {
  const c = comparison(r), tip = suggest(r, state.source.ftp), known = r.comparisons.map(v => v.answer).filter(a => Number.isFinite(a.change)), reach = Math.max(1, ...known.map(a => Math.max(Math.abs(a.change) + a.likely, a.half))) * 1.14
  const wide = width > 760, inner = wide ? (width - 81) / 2 : width, look = firstPossibleLook(r), first = look !== null && look > r.nextLook
  reason = null; more = 0
  const pick = (id: Comparison['id']) => { Object.assign(state, { against: id, week: null }); render() }
  const explore = (id: Comparison['id']) => () => { pick(id); document.getElementById('weeks')!.scrollIntoView({ behavior: 'smooth', block: 'start' }) }
  return [
    h('div', { class: 'better-answers' }, ...r.comparisons.map(v => answer(r, v, inner, reach, explore(v.id))), r.comparisons.length < 2 && noAnswer(r)),
    h('section', { class: 'better-next' }, h('div', {}, h('h2', {}, first ? 'First possible answer' : 'Next update'), h('p', { class: 'better-day' }, day(lookDate(first ? look : r.nextLook), true)), h('p', {}, `The comparison is updated every four weeks, because checking more often would make false alarms more likely. ${first ? `The next update is on ${day(lookDate(r.nextLook), true)}. ` : ''}When more weeks have enough steady riding, a smaller change is usually enough for a clear answer.`)),
      h('div', { class: 'try' }, h('p', { class: 'kicker' }, 'Suggestion'), h('h2', {}, tip.title), h('p', {}, tip.text))),
    h('section', { id: 'weeks' }, h('h2', {}, 'Every week'), r.comparisons.length > 1 && pills('Choose a comparison', c.id, r.comparisons.map(v => [v.id, SHORT[v.id]]), pick),
      h('ul', { class: 'key' }, h('li', {}, h('i', { class: 'dot easy' }), width < 600 ? `Recent: ${dates(c, 'recent')}` : 'Recent'), r.weeks.some(w => isBase(w.week, c.answer.now, c.rule)) && h('li', {}, h('i', { class: 'better-open' }), width < 600 ? `Earlier: ${dates(c, 'base')}` : 'Earlier'), h('li', {}, h('i', { class: 'dot faint' }), 'Not compared'), r.weeks.some(w => w.status !== 'ok') && h('li', {}, h('span', { 'aria-hidden': 'true' }, '×'), 'Not used')),
      chart(r, c, width, state.week, w => { state.week = w; document.getElementById('better-week')!.replaceWith(weekPanel(r)) }), weekPanel(r)),
    ridesPanel(r),
    h('details', { class: 'better-method' }, h('summary', {}, 'Method and error rates'),
      h('p', {}, `The comparison uses the steady 3-minute stretches in your rides. From those, your power at ${r.hrRef} bpm is estimated for each week. The estimate is adjusted for temperature and for riding indoors once you have enough rides to measure both effects.`),
      h('p', {}, 'Your average over the latest 8 weeks is then compared with your average over an earlier 39 weeks, with an 8-week gap in between. If you have enough rides from two years ago, the latest 8 weeks are also compared with the 26 weeks around that time. You only get "better" or "slipping" if the change is much larger than you would expect from your usual week-to-week variation.'),
      h('p', {}, 'This was tested on simulated riders whose fitness never changed. Over a year, 2% to 3% of them were wrongly told "better" or "slipping" by either comparison. In the worst case tested, it was 17%.'))]
}

// Which kind is open is part of the address, as in #/better/threshold, so links can open one directly.
const opened = () => ORDER.find(k => k === location.hash.split('/')[2])
const LATE = () => kjText(lateWork())

/** The tested answers for steady riding, small. */
const answers = (r: Result) => r.comparisons.map(c => h('span', { class: `better-mini ${c.answer.verdict}` }, h('i', { 'aria-hidden': 'true' }, ICON[c.answer.verdict]), `${SHORT[c.id]}: ${titleOf(c.answer).toLowerCase()}`))
const SYMBOL = { best: '★', tested: '●', old: '○', none: '×' }
/** The status of a block. Steady-ride power has its tested verdict there, a clear one first. */
function status(k: Kind, r: Result | null): { css: string; symbol: string; text: string; short: string } {
  if (k.key === 'easy' && r) {
    const c = r.comparisons.find(x => x.answer.verdict !== 'unknown') ?? r.comparisons[0]!, v = c.answer.verdict, than = c.id === 'year' ? 'your earlier average' : 'two years ago'
    const text = v === 'better' ? `Better than ${than}` : v === 'same' ? `About the same as ${than}` : v === 'slipping' ? `Slipping from ${c.id === 'year' ? 'the past year' : than}` : titleOf(c.answer)
    return { css: v, symbol: ICON[v], text, short: titleOf(c.answer) }
  }
  const s = statusOf(k, state.source.today); return { css: s.mark, symbol: SYMBOL[s.mark], text: s.text, short: s.short }
}

/** One setting: its name at the left, the value, and where it stands between the rider's own low and best. */
function lane(d: Side, r: Result | null, width: number) {
  const today = state.source.today, easy = d.key === 'easy', [a, b] = width > 420 ? [92, 142] : [92, 0], scale = width - a - b - (b ? 28 : 14)
  return h('span', { class: `better-lane${d.current ? '' : ' old'}` }, h('span', { class: 'better-where' }, h('i', { class: easy || d.now.indoor ? 'better-in' : 'better-out', 'aria-hidden': 'true' }), easy ? 'All rides' : d.now.indoor ? 'Indoors' : 'Outdoors'),
    h('span', { class: 'better-now' }, h('b', {}, `${round(d.now)} W`), h('span', {}, tested(d, today))),
    h('span', { class: 'better-scale' }, low(d) === d.best.value ? h('span', {}, 'Only one value so far') : range(d, scale), h('span', { class: 'better-past' }, ...(easy && r ? answers(r) : [h('b', {}, standing(d, today)), h('span', {}, yearChange(d))]))))
}

function block(k: Kind, r: Result | null, width: number, t0: number, t1: number) {
  const s = status(k, r)
  return h('a', { href: go(`better/${k.key}`), class: 'better-block', id: `better-${k.key}` },
    h('span', { class: 'better-top' }, emblem(k.key), h('span', { class: 'better-what' }, h('b', {}, nameOf(k.key)), h('span', {}, whatOf(k.key))), h('span', { class: `better-pill ${s.css}` }, h('i', { 'aria-hidden': 'true' }, s.symbol), s.text)),
    ...k.sides.map(d => lane(d, r, width)), !k.sides.length && h('span', { class: 'better-none' }, k.key === 'easy' ? 'There is not enough steady riding with power and heart rate yet.' : `None of your rides have ${k.key === 'late' ? `5 minutes after ${LATE()} of work` : 'an effort of this kind'} yet.`),
    h('span', { class: 'better-foot' }, k.sides.length > 0 && strip(k.sides, width, t0, t1, k.sides.length === 1 && width > 420 && width < 660 ? 84 : 0), h('span', { class: 'better-more' }, h('span', {}, k.sides.length ? k.key === 'easy' ? 'Middle value of every six weeks' : 'Best of every six weeks' : ''), h('b', {}, 'Details'))))
}

const RULES = 'An effort counts as a test when it was within 5% of your best from the year before it, in the same setting. A lower number usually means you did not go all out, so it is left out instead of shown as a drop. Your first weeks pass easily, because there is little to compare with.'
const NO_RULE = 'Only steady-ride power has a tested rule for how large a change has to be, so only it gets an answer such as "better" or "too close to call". The other numbers are facts without a verdict.'
/** How each number is found, and what can make it wrong. */
const HOW = (k: Key) => ({
  sprint: 'This is the highest average over 5 seconds. Very short power spikes are left out, but false power that lasts 10 seconds or more at a believable level cannot be found, so look at the ride if a value seems too high.',
  oneMinute: 'This is the highest average over 1 minute. Rides with a very short power spike are left out.', fiveMinutes: 'This is the highest average over 5 minutes.',
  threshold: 'This is the highest average over 20 minutes, with nothing taken off.',
  late: `This is the highest average over 5 minutes after ${LATE()} of work in the same ride. The amount is the same for every ride, so the years can be compared.`, easy: '',
})[k]

/** The estimate next to the 20-minute value. It is usually a little lower, and the reason is only given when it is. */
function estimate(k: Kind) {
  const ftp = state.source.ftp, lower = ftp < Math.max(...k.sides.map(d => d.now.value))
  return ftp > 0 && note(ftp !== state.source.estimate ? `Your FTP is set to ${Math.round(ftp)} W in Settings.` : `Your estimated FTP is ${Math.round(ftp)} W. ${lower ? 'It is lower because most riders can hold a little less for an hour than for 20 minutes.' : 'The estimate can come from other efforts or an earlier date, so it can be higher than the 20-minute value.'}`)
}

function effortPart(k: Kind, width: number): Kid[] {
  if (!k.sides.length) return k.key === 'late' ? [] : [h('p', {}, 'None of your rides have an effort of this kind yet.')]
  const today = state.source.today, rides = loaded().rides, inner = width > 760 ? (width - 81) / 2 : width, title = (d: Side) => d.now.indoor ? 'Indoors' : 'Outdoors'
  const top = (d: Side) => d.spans.flatMap(p => p.v ? [p.v] : []).filter((v, i, x) => x.findIndex(u => u.rideId === v.rideId) === i).sort((a, b) => b.value - a.value).slice(0, 5)
  return [h('div', { class: 'better-pair better-values' }, ...k.sides.map(d => h('section', {}, h('h2', {}, title(d)), h('p', { class: `better-big${d.current ? '' : ' old'}` }, `${round(d.now)} W`), h('p', {}, `${d.current ? `Tested on ${day(d.now.date, true)}` : `${tested(d, today)}. This is from ${day(d.now.date, true)}`}. ${below(d) > 0 ? `It is ${below(d)} W below your best ${setting(d.now)}, ${round(d.best)} W on ${day(d.best.date, true)}.` : settled(d, today) ? `It is ${d.now.date === d.best.date ? '' : 'level with '}your best ${setting(d.now)}.` : `It is the highest ${setting(d.now)} so far.`}${d.current ? ` ${yearChange(d)}.` : ''}`), low(d) < d.best.value && range(d, inner))),
      k.sides.length < 2 && h('section', {}, h('h2', {}, k.sides[0]!.now.indoor ? 'Outdoors' : 'Indoors'), h('p', {}, 'Not tested yet.'))), k.key === 'threshold' && estimate(k),
    h('section', {}, h('h2', {}, 'Best of every six weeks'), h('ul', { class: 'key' }, ...k.sides.map(d => h('li', {}, h('i', { class: `better-${d.now.indoor ? 'in' : 'out'}` }), title(d))), h('li', {}, h('i', { class: 'better-ring' }), 'Best'), h('li', {}, h('span', { 'aria-hidden': 'true' }, '×'), 'Not tested')), history(k.sides, width)),
    h('div', { class: 'better-pair' }, ...k.sides.map(d => h('section', {}, h('h2', {}, `Best rides ${setting(d.now)}`), h('div', { class: 'better-tops' }, ...top(d).map(v => h('a', { href: go(`ride/${encodeURIComponent(v.rideId)}`) }, h('b', {}, `${round(v)} W`), h('span', {}, rides.find(x => x.id === v.rideId)?.name ?? 'Ride'), h('span', {}, day(v.date, true)))))))),
    note('At most one ride from each six weeks is listed. A difference between indoors and outdoors can also come from the power meters, cooling, and the road.'),
    h('details', { class: 'better-method' }, h('summary', {}, 'Method'), h('p', {}, HOW(k.key)), h('p', {}, RULES), h('p', {}, NO_RULE))]
}

function oneKind(k: Kind, r: Result | null, width: number, render: () => void): Page {
  const about = whatOf(k.key)
  return { hero: hero('ink', h('a', { class: 'back', href: go('better') }, 'Fitness progress'), h('h1', {}, nameOf(k.key)), h('p', { class: 'lead better-summary' }, k.key === 'easy' && r ? against(r.comparisons) : about)), body: [
    h('nav', { class: 'better-jump', 'aria-label': 'Kinds of fitness' }, ...ORDER.map(x => h('a', { href: go(`better/${x}`), 'aria-current': x === k.key && 'true', 'aria-label': nameOf(x) }, width > 760 ? nameOf(x) : SHORT_NAME[x]))),
    ...(k.key === 'late' ? durabilityPart(width, render) : []), ...(k.key !== 'easy' ? effortPart(k, width) : !r ? [h('p', {}, 'None of these rides have enough steady riding with power and heart rate to compare yet. ', firstAnswer(state.source.today)), noWait(loaded().rides)] : [
      h('p', { class: 'better-measure' }, `This is your power at ${r.hrRef} bpm. It comes from the steady 3-minute stretches of any ride, races included. More watts at the same heart rate usually mean better fitness.`), ...easyPart(r, width, render)])] }
}

export function betterPage(width: number, render: () => void): Page {
  if (location.hash.split('/')[2] === 'profile') return profilePage(width)
  const r = loaded().result, all = kinds(), open = opened(), today = state.source.today; if (open) return oneKind(all.find(k => k.key === open)!, r, width, render)
  const t1 = Date.parse(today), t0 = Math.min(t1 - 84 * 864e5, ...all.flatMap(k => k.sides.flatMap(d => d.spans.filter(p => p.v).slice(0, 1).map(p => Date.parse(p.from)))))
  const inner = Math.floor(width > 980 ? (width - 28) / 2 - 50 : width > 700 ? width - 50 : width - 34), cols = width > 980 ? 6 : width > 700 ? 3 : 2, small = (width - (cols - 1) * 12) / cols - 28
  const group = (title: string, keys: Key[]) => h('section', { class: 'better-group' }, h('h3', {}, title), h('div', {}, ...all.filter(k => keys.includes(k.key)).map(k => block(k, r, inner, t0, t1))))
  return { title: 'Fitness progress', hero: hero('ink', h('div', { class: 'fp-heading' }, h('div', {}, h('p', { class: 'hero-kicker' }, 'Fitness progress'), h('h1', {}, answerTitle(r)), h('p', { class: 'lead' }, answerText(r, today))),
      h('div', { class: 'better-links' }, r && gainText(r, true) && h('button', { type: 'button', class: 'fp-link', id: 'share-fitness', click: () => shareFitness(r) }, 'Share'), h('a', { href: go('better/profile'), class: 'fp-link' }, 'Fitness profile →')))), body: [
    r ? h('section', {}, headed('Steady power by week', { links: [['Every week and ride', 'better/easy']], help: [
      h('p', {}, `This is your power at ${r.hrRef} bpm, from the steady 3-minute stretches of your rides. More watts at the same heart rate usually mean better fitness.`),
      h('p', {}, `The comparison is updated every four weeks, because checking more often would make false alarms more likely. The next update is on ${day(lookDate(r.nextLook), true)}.`)] }),
      trend(r, clearest(r), width, false) ?? note('The chart starts once three weeks have enough steady riding.'), !r.comparisons.some(c => Number.isFinite(c.answer.change)) && noWait(loaded().rides)) : noWait(loaded().rides),
    h('section', {}, headed('Six measures', { help: [h('p', {}, 'Open a measure to see the rides behind it. Each line covers about the last two years, with the best of every six weeks. For steady-ride power it is the middle value.'), h('p', {}, RULES), h('p', {}, NO_RULE)] }),
      h('div', { class: 'better-tiles' }, ...all.map(k => {
        const s = status(k, r), d = statusOf(k, today).side
        return h('a', { href: go(`better/${k.key}`) }, h('span', {}, nameOf(k.key)), h('b', {}, d ? watts(d.now.value) : 'No test'), d && spark(d, small),
          h('span', { class: `better-sign ${s.css}` }, h('i', { 'aria-hidden': 'true' }, s.symbol), s.short, d && k.key !== 'easy' ? ` ${setting(d.now)}` : ''))
      })),
      // Six-week trends need rides from before the last six weeks.
      loaded().rides.some(v => daysBetween(v.date, today) >= 42) && h('details', { class: 'progress-all' }, h('summary', {}, 'Compare six-week trends across all measures'),
        group('Hard efforts', ['sprint', 'oneMinute', 'fiveMinutes', 'threshold']), group('Endurance', ['easy', 'late']),
        h('ul', { class: 'key' }, h('li', {}, h('i', { class: 'better-ring' }), 'Best in each setting'), h('li', {}, h('i', { class: 'better-in old' }), h('i', { class: 'better-out old' }), 'No test in the last six weeks')))),
    progressDashboard()] }
}
