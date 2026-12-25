// Workout structure is shared by the calendar, the interactive profile and the Zwift file.
// Durations are seconds. Reserve is W′ in kJ. Every other power input is in watts.
import { roundEven, sum } from './stats.ts'

export interface Physiology { cp?: number; reserve?: number; map?: number; s6?: number; s10?: number; s20?: number; s30?: number }
export interface Step {
  secs: number; watts: number; hard: boolean
  /** Cue in Zwift. */ text: string
  /** Name on the chart, including steps with no cue. */ label?: string
  /** No fixed trainer power. */ free?: boolean
  /** Only sprints have this flag. False means there is no record and watts are for drawing only. */ reference?: boolean
}

type Effort = 'work' | 'start' | 'settle' | 'surge' | 'hold' | 'sprint'
type Phase = [number, Effort | 'recovery' | 'float' | 'short' | 'between' | 'easy']
interface Block { before: Phase[]; phases: Phase[] }
interface Recipe {
  title: string; kind: string; description: string
  /** Starting fraction of threshold. A zero increment keeps a measured or by-feel workout out of automatic watt increases. */
  start: number; increment: number; sprint: boolean
  sequence: Block[]; blocks: number; blockSecs: number; minimum: number
  /** Repeated sets use this share of the power above threshold that one set to exhaustion uses. */ share: number
  source: string; study: string
}

const WARM = 15 * 60, COOL = 5 * 60
const duration = (phases: Phase[]) => sum(phases.map(([secs]) => secs))
const seconds = (sequence: Block[]) => WARM + COOL + sum(sequence.map(b => duration(b.before) + duration(b.phases)))
// Detected sets end when their final effort ends. The last 15 s of recovery still belongs in the scheduled ride.
function workSpan(b: Block) {
  const end = b.phases.at(-1)!
  return duration(b.phases) - (end[1] === 'short' ? end[0] : 0)
}

function repeats(count: number, work: number | Phase[], rest: number): Block[] {
  return Array.from({ length: count }, (_, i) => ({ before: i ? [[rest, 'recovery']] : [], phases: typeof work === 'number' ? [[work, 'work']] : work }))
}
function sets(kind: '30/15' | 'sprint', reps: number, work: number, rest: number, between: number, lead = 0): Block[] {
  const phases: Phase[] = []
  for (let i = 0; i < reps; i++) {
    if (kind === '30/15') phases.push([work, 'work'], [rest, 'short'])
    else {
      if (i) phases.push([rest, 'recovery'])
      phases.push([work, 'sprint'])
    }
  }
  return Array.from({ length: 3 }, (_, i) => ({ before: i ? [[between, 'between']] : lead ? [[lead, 'easy']] : [], phases }))
}
const DOWN = [180, 120, 60, 45, 30, 30, 30, 30]
const decreasing: Block[] = DOWN.map((s, i, all) => ({
  before: i ? [[all[i - 1]! * 2 / 3, 'float']] : [], phases: [[s, 'work']]
}))
/** Whole sets of the decreasing intervals. Each block is one set, unlike the single version, where each effort is a block. */
const decreasingSets = (n: number): Block[] => Array.from({ length: n }, (_, i) => ({
  before: i ? [[300, 'between']] : [], phases: DOWN.flatMap((s, j): Phase[] => j ? [[DOWN[j - 1]! * 2 / 3, 'float'], [s, 'work']] : [[s, 'work']])
}))

const papers = {
  seiler: ['https://pubmed.ncbi.nlm.nih.gov/21812820/', 'Seiler et al. (2013) compared efforts lasting 4, 8 and 16 minutes in trained recreational cyclists. The 8-minute group had the largest combined improvement. Riders paced themselves.'],
  almquist: ['https://www.frontiersin.org/journals/physiology/articles/10.3389/fphys.2022.837634/full', 'Almquist et al. (2022) included intervals lasting 5 and 12 minutes in two training programs. Power in 5- and 40-minute time trials improved with both. Peak oxygen uptake did not change. The study did not isolate individual workouts. Develo chose the rests here.'],
  steady: ['https://onlinelibrary.wiley.com/doi/10.1002/ejsc.70067', 'Rønnestad et al. (2025) studied blocks of training that included five to seven efforts lasting 10 to 14 minutes. Develo uses fewer efforts and chose the rests here. A 15-minute effort is slightly longer than any in the study.'],
  micro: ['https://onlinelibrary.wiley.com/doi/10.1111/sms.13627', 'Rønnestad et al. (2020) compared short repeats with 5-minute intervals in 18 elite cyclists. Power over 20 minutes improved with short repeats and did not change significantly with 5-minute intervals. Changes in maximal oxygen uptake did not differ between the groups.'],
  minute: ['https://pmc.ncbi.nlm.nih.gov/articles/PMC2849965/', 'Little et al. (2010) started with eight repeats and progressed to twelve. Seven recreationally active men improved their time trial performance. There was no control group.'],
  pacing: ['https://pmc.ncbi.nlm.nih.gov/articles/PMC10747366/', 'Miller et al. (2023) compared hard starts with even pacing in eight cyclists. Time near maximal oxygen uptake was similar. They measured a single session of each kind.'],
  surges: ['https://pubmed.ncbi.nlm.nih.gov/32244222/', 'Bossi et al. (2020) found that 14 cyclists spent more time near maximal oxygen uptake with surges than at even power. They did not test longer term gains.'],
  shorter: ['https://link.springer.com/article/10.1007/s00421-020-04463-w', 'Vaccari et al. (2020) tested 12 amateur cyclists. They spent more time near peak oxygen uptake when intervals shortened from 3 minutes to 30 seconds than with constant 3-minute or 30-second intervals. They continued to exhaustion, which took about 13 minutes on average. Develo’s version lasts about 14 minutes. Most riders may stop before the last effort.'],
  repeated: ['https://link.springer.com/article/10.1007/s00421-020-04463-w', 'Vaccari et al. (2020) tested one set, which 12 amateur cyclists continued to exhaustion. Repeating the set was not tested. Develo lowers the power so that you can start each set again, using a standard model of the work you can do above critical power.'],
  sweet: ['https://pubmed.ncbi.nlm.nih.gov/21812820/', 'Long efforts just below FTP are common in coaching. The steps and the power here come from that practice, and no trial has tested them. Seiler et al. (2013) included efforts of 16 minutes in trained recreational cyclists. That group improved, but less than the group with 8-minute efforts at a higher intensity.'],
  seated: ['https://www.frontiersin.org/journals/physiology/articles/10.3389/fphys.2019.01132/full', 'Kristoffersen et al. (2019) compared seated sprints with strength training in competitive cyclists. The study used sprints of 4 to 8 seconds from a standstill. Develo uses 6 seconds and a rolling start.'],
  sit: ['https://pubmed.ncbi.nlm.nih.gov/20424855/', 'Hazell et al. (2010) compared sprints lasting 10 or 30 seconds. All three training groups improved their 5 km times. Participants started with four sprints per session and progressed to six.'],
  brief: ['https://journals.plos.org/plosone/article?id=10.1371/journal.pone.0154075', 'Gillen et al. (2016) studied three 20-second sprints in previously inactive men. Peak oxygen uptake improved over 12 weeks. Develo allows a longer warm-up and cool-down.'],
  transition: ['https://www.frontiersin.org/journals/physiology/articles/10.3389/fphys.2020.01000/full', 'Almquist et al. (2020) studied 16 elite male cyclists for three weeks between seasons. Power in 30-second sprints improved more with sprints during one easy ride each week than with easy riding alone. Peak power in a 6-second sprint did not change.']
} as const

function recipe(title: string, kind: string, description: string, sequence: Block[], start: number, increment: number, paper: keyof typeof papers, share = 1): Recipe {
  const [source, study] = papers[paper]
  return { title, kind, description, sequence, start, increment, source, study, share, sprint: sequence[0]!.phases[0]![1] === 'sprint',
    blocks: sequence.length, blockSecs: Math.min(...sequence.map(workSpan)), minimum: seconds(sequence) }
}
function sprints(n: number, secs: number, rest: number, kind: string) {
  return recipe(`${n} x ${secs} s with ${rest / 60} min rests`, kind, `Sprint all out for ${secs} seconds. Ride easily for ${rest / 60} minutes between sprints.`,
    repeats(n, [[secs, 'sprint']], rest), 2, 0, secs === 20 ? 'brief' : 'sit')
}
export const LIBRARY = {
  '30/15': recipe('30/15s', '30/15', 'Each set has 13 efforts of 30 seconds, each followed by 15 seconds easy. Take another 3 minutes easy between sets.',
    sets('30/15', 13, 30, 15, 180), 1.12, 5, 'micro'),
  '4 x 8': recipe('4 x 8 min', '8 min', 'Hold the same power for each 8-minute effort. Ride easily for 2 minutes between efforts.',
    repeats(4, 480, 120), 1.02, 4, 'seiler'),
  '3 x 15': recipe('Threshold, 3 x 15 min', '15 min', 'Hold steady power for 15 minutes at a time. Take 4 minutes easy between efforts.',
    repeats(3, 900, 240), 0.92, 4, 'steady'),
  twelve: recipe('3 x 12 min', '3 x 12 min', 'Hold steady power for 12 minutes at a time. Ride easily for 2 minutes between efforts.',
    repeats(3, 720, 120), 0.94, 4, 'almquist'),
  long: recipe('4 x 12 min', '4 x 12 min', 'Hold steady power for 12 minutes at a time. Ride easily for 2 minutes between efforts.',
    repeats(4, 720, 120), 0.94, 4, 'almquist'),
  three: recipe('3 x 10 min', '3 x 10 min', 'Hold steady power for 10 minutes at a time. Ride easily for 3 minutes between efforts.',
    repeats(3, 600, 180), 0.94, 4, 'steady'),
  two: recipe('2 x 10 min', '10 min', 'Hold steady power for 10 minutes at a time. Ride easily for 3 minutes in between.',
    repeats(2, 600, 180), 0.94, 4, 'steady'),
  four: recipe('4 x 4 min', '4 min', 'Try to hold the same power on each 4-minute effort. Take 2 minutes easy between efforts.',
    repeats(4, 240, 120), 1.12, 4, 'seiler'),
  five: recipe('5 x 5 min', '5 min', 'Ride hard for 5 minutes at a time. Take 2½ minutes easy between efforts.',
    repeats(5, 300, 150), 1.07, 4, 'almquist'),
  minute: recipe('8 x 1 min', '1 min', 'Ride hard for a minute at a time. Ride easily for 75 seconds between efforts.',
    repeats(8, 60, 75), 1.2, 5, 'minute'),
  fast: recipe('4 x 3 min with hard starts', '3 min hard starts', 'Start hard for 1 minute. Ease back for 2 minutes, then take 3 minutes easy between efforts.',
    repeats(4, [[60, 'start'], [120, 'settle']], 180), 1.12, 0, 'pacing'),
  even: recipe('4 x 3 min at even power', '3 min', 'Keep the power steady for 3 minutes. Take 3 minutes easy between efforts.',
    repeats(4, 180, 180), 1.12, 0, 'pacing'),
  vary: recipe('6 x 5 min with surges', '5 min surges', 'Surge for 30 seconds three times in each interval. Hold steady for 60, 60 and 90 seconds after the surges. Take 2½ minutes easy between intervals.',
    repeats(6, [[30, 'surge'], [60, 'hold'], [30, 'surge'], [60, 'hold'], [30, 'surge'], [90, 'hold']], 150), 1.07, 0, 'surges'),
  fixed: recipe('6 x 5 min at even power', '6 x 5 min', 'Ride at the same power for each 5-minute interval. Ride easily for 2½ minutes between intervals.',
    repeats(6, 300, 150), 1.07, 0, 'surges'),
  down: recipe('Decreasing intervals', 'Decreasing intervals', 'Ride hard for 3 minutes, 2 minutes, 1 minute and 45 seconds. Finish with four 30-second efforts. Recoveries get shorter, ending at 20 seconds. Most riders may not finish every effort, and that is okay. Stop when you can no longer hold the power.',
    decreasing, 1.15, 0, 'shorter'),
  down2: recipe('Decreasing intervals, 2 sets', 'Decreasing intervals, 2 sets', 'Each set has efforts of 3 minutes, 2 minutes, 1 minute and 45 seconds, then four of 30 seconds. Take 5 minutes easy between sets. The power is lower than for one set, so you should be able to finish both.',
    decreasingSets(2), 1.13, 0, 'repeated', 0.85),
  down3: recipe('Decreasing intervals, 3 sets', 'Decreasing intervals, 3 sets', 'Each set has efforts of 3 minutes, 2 minutes, 1 minute and 45 seconds, then four of 30 seconds. Take 5 minutes easy between sets. The power is lower than for one set, so you should be able to finish all three.',
    decreasingSets(3), 1.12, 0, 'repeated', 0.8),
  sweet15: recipe('Sweet spot, 2 x 15 min', 'Sweet spot 2 x 15 min', 'Hold steady power just below your FTP for 15 minutes at a time. Take 5 minutes easy in between.',
    repeats(2, 900, 300), 0.9, 0, 'sweet'),
  sweet20: recipe('Sweet spot, 2 x 20 min', 'Sweet spot 2 x 20 min', 'Hold steady power just below your FTP for 20 minutes at a time. Take 5 minutes easy in between.',
    repeats(2, 1200, 300), 0.9, 0, 'sweet'),
  sweet25: recipe('Sweet spot, 2 x 25 min', 'Sweet spot 2 x 25 min', 'Hold steady power just below your FTP for 25 minutes at a time. Take 5 minutes easy in between.',
    repeats(2, 1500, 300), 0.9, 0, 'sweet'),
  sweet60: recipe('Sweet spot, 3 x 20 min', 'Sweet spot 3 x 20 min', 'Hold steady power just below your FTP for 20 minutes at a time. Take 5 minutes easy between efforts.',
    repeats(3, 1200, 300), 0.9, 0, 'sweet'),
  sprint: recipe('3 sets of 4 sprints', '4 x 6 s', 'Sprint seated for 6 seconds from a rolling start. Take 2 minutes easy between sprints and 5 minutes between sets.',
    sets('sprint', 4, 6, 120, 300), 2, 0, 'seated'),
  ten: sprints(4, 10, 240, '10 s with 4 min rests'),
  dense: sprints(4, 10, 120, '10 s with 2 min rests'),
  twenty: sprints(3, 20, 120, '20 s'),
  thirty: sprints(4, 30, 240, '30 s'),
  embedded: recipe('3 sets of 3 long sprints', '3 x 30 s', 'Sprint for 30 seconds three times per set. Take 4 minutes easy between sprints and 15 minutes between sets.',
    sets('sprint', 3, 30, 240, 900, 690), 2, 0, 'transition')
}
export type WorkoutId = keyof typeof LIBRARY

/** Time from the start of the first effort to the end of the last in the given interval or set. */
export const blockSeconds = (type: WorkoutId, index: number) => workSpan(LIBRARY[type].sequence[index] ?? LIBRARY[type].sequence[0]!)
export function minSeconds(type: WorkoutId, blocks = LIBRARY[type].blocks) {
  const r = LIBRARY[type]
  if (!Number.isInteger(blocks) || blocks < 1 || blocks > r.blocks) return Infinity
  return blocks === r.blocks ? r.minimum : seconds(r.sequence.slice(0, blocks))
}
export function workoutTitle(type: WorkoutId, blocks = LIBRARY[type].blocks) {
  const r = LIBRARY[type]
  if (blocks === r.blocks) return r.title
  if (type === '30/15') return `30/15s, ${blocks} ${blocks === 1 ? 'set' : 'sets'}`
  if (type === 'down') return `Decreasing intervals, ${blocks} efforts`
  if (type === 'down2' || type === 'down3') return `Decreasing intervals, ${blocks} ${blocks === 1 ? 'set' : 'sets'}`
  return r.title.replace(/\d+ (x|sets)/, (_, word) => `${blocks} ${word === 'sets' && blocks === 1 ? 'set' : word}`)
}

export const isDecreasing = (type: WorkoutId) => type === 'down' || type === 'down2' || type === 'down3'
export const isSweetSpot = (type: WorkoutId) => type.startsWith('sweet')
const positive = (x?: number): x is number => x !== undefined && Number.isFinite(x) && x > 0
export function powerBasis(type: WorkoutId, p: Physiology = {}): 'cp' | 'map' | 'ftp' | 'sprint' {
  if (LIBRARY[type].sprint) return 'sprint'
  if ((type === 'vary' || type === 'fixed') && positive(p.map)) return 'map'
  const down = isDecreasing(type)
  if ((type === 'fast' || type === 'even' || down) && positive(p.cp) && positive(p.reserve)
    && (!down || p.cp - p.reserve * 1000 / 300 >= 1)) return 'cp'
  return 'ftp'
}
function sprintRecord(seconds: number, p: Physiology) {
  const w = seconds === 6 ? p.s6 : seconds === 10 ? p.s10 : seconds === 20 ? p.s20 : p.s30
  return positive(w) ? roundEven(w) : undefined
}
/** Mean work power for pacing. A sprint's starting value only scales the drawing. */
export function startingPower(type: WorkoutId, ftp: number, p: Physiology = {}) {
  const basis = powerBasis(type, p), recipe = LIBRARY[type]
  // For 3 min efforts, 60% of W′ spread over 180 s gives W′ / 300. The decreasing intervals use the 5 min estimate.
  if (basis === 'cp') return roundEven(p.cp! + recipe.share * p.reserve! * 1000 / 300)
  if (basis === 'map') return roundEven(0.84 * p.map!)
  if (basis === 'sprint') return sprintRecord(recipe.sequence[0]!.phases[0]![0], p) ?? roundEven(recipe.start * ftp)
  return roundEven(recipe.start * ftp)
}
const secondsLabel = (s: number) => s % 60 ? `${s} s` : `${s / 60} min`
/** Fill remaining time with easy riding. The caller must choose a workout and block count that fit. */
export function buildSteps(session: string, watts: number, hours: number, ftp: number, o: { blocks?: number; feel?: boolean; power?: Physiology } = {}): Step[] {
  const total = Math.floor(hours * 3600 + 1e-7), f = 10 * roundEven(ftp / 10)
  if (!Number.isFinite(total) || total < 0 || !positive(ftp)) throw new RangeError('Check the ride duration and threshold power.')
  function easy(secs: number, share: number, label: string, text = ''): Step {
    return { secs, watts: 5 * roundEven(f * share / 5), hard: false, label, text }
  }
  if (!Object.hasOwn(LIBRARY, session)) {
    const first = Math.min(total, 600)
    return [easy(first, 0.5, 'Warm-up', 'Easy start'), easy(total - first, 0.6, 'Easy riding', 'Easy from here. You should be able to talk.')].filter(s => s.secs > 0)
  }
  const type = session as WorkoutId, recipe = LIBRARY[type], n = o.blocks ?? recipe.blocks, minimum = minSeconds(type, n)
  if (total < minimum) throw new RangeError('This workout needs more time for the efforts, rests, warm-up and cool-down.')
  const p = o.power ?? {}, basis = powerBasis(type, p)
  const w = recipe.increment && positive(watts) ? roundEven(watts) : startingPower(type, ftp, p)
  // Without test data we approximate the shape around the mean target, without estimating CP or MAP.
  const delta = basis === 'cp' ? recipe.share * p.reserve! * 1000 / 300 : 0.2 * w
  const map = basis === 'map' ? p.map! : w / 0.84
  // Keep the average of 60 s hard and 120 s steady exactly equal to the 180 s target, even after rounding.
  const settle = roundEven(w - delta / 4), high = 3 * w - 2 * settle
  const powerFor = { work: w, start: high, settle, surge: roundEven(map), hold: roundEven(0.77 * map), sprint: w }
  const name = { work: 'Interval', start: 'Hard start', settle: 'Settle in', surge: 'Surge', hold: 'Hold', sprint: 'Sprint' }
  const steps = [easy(480, 0.5, 'Warm-up', 'Warm-up'), easy(240, 0.7, 'Warm-up'), easy(60, 0.9, 'Warm-up'), easy(120, 0.5, 'Warm-up')]
  recipe.sequence.slice(0, n).forEach(({ before, phases }, i) => {
    const count = `${i + 1} of ${n}`, cluster = type === '30/15' || recipe.sprint && phases.length > 1 || isDecreasing(type) && phases.length > 1
    let rep = 0
    for (const [secs, mode] of [...before, ...phases]) {
      if (mode === 'recovery') { steps.push(easy(secs, 0.5, 'Recovery')); continue }
      if (mode === 'between') { steps.push(easy(secs, 0.5, 'Between sets', 'Easy between sets')); continue }
      if (mode === 'easy') { steps.push(easy(secs, 0.6, 'Easy riding')); continue }
      if (mode === 'float') {
        const value = basis === 'cp' ? p.cp! - delta : 0.8 * ftp
        steps.push({ secs, watts: roundEven(value), hard: false, label: 'Between efforts', text: 'Ease back', free: o.feel })
        continue
      }
      if (mode === 'short') {
        steps.push({ secs, watts: roundEven(w / 2), hard: false, label: `Set ${i + 1}, recovery ${rep}`, text: '', free: o.feel })
        continue
      }
      rep++
      const detail = mode === 'surge' || mode === 'hold' ? `Interval ${i + 1}, ${name[mode].toLowerCase()} ${Math.ceil(rep / 2)}` : `${name[mode]} ${count}`
      const label = cluster ? `Set ${i + 1}, ${mode === 'sprint' ? 'sprint' : 'effort'} ${rep}` : detail
      const target = powerFor[mode]
      if (mode === 'sprint') {
        steps.push({ secs, watts: target, hard: true, label, text: `${label}, ${secs} s all out`, free: true, reference: sprintRecord(secs, p) !== undefined })
        continue
      }
      const at = o.feel ? mode === 'work' ? 'as hard as you can hold evenly' : 'by feel' : `at ${target} W`
      const text = type === '30/15' ? rep === 1 ? `Set ${count}: 13 x 30 s ${at}` : ''
        : `${mode === 'work' ? count : label}: ${secondsLabel(secs)} ${at}`
      steps.push({ secs, watts: target, hard: true, label, text, free: o.feel })
    }
  })
  steps.push(easy(COOL + total - minimum, 0.55, 'Cool-down', 'Easy to finish'))
  return steps
}
