import type { Peak } from '../calc/fitness-profile.ts'
import { agreement, compoundScore, type Estimates } from '../calc/power-estimates.ts'
import { day } from '../words.ts'
import { h } from './dom.ts'
import { rideUrl } from './fitness-curve.ts'
import { span, watts } from './format.ts'
import { riderWeight } from './weight.ts'
import { setRider, units } from './settings.ts'
import { go, note } from './shared.ts'
import { state } from './state.ts'
import './css/power-estimates.css'

/** Whole kilojoules, since one effort that is a little too easy can move W′ by a tenth or more. */
const work = (v: number) => `${Math.round(v)} kJ`
const ride = (e: Peak) => h('a', { href: rideUrl(e.ride.id, String(e.secs)) },
  `${watts(e.watts)} for ${span(e.secs)} on ${day(e.ride.date, true)}`)
const paper = (url: string, title: string) => h('a', { href: url, target: '_blank', rel: 'noopener noreferrer' }, title)

function ftpDetail(data: Estimates, plan: number) {
  const { rolling, twenty, ftp20, longer } = data
  return h('div', {}, h('h3', {}, 'FTP'),
    rolling && h('p', {}, `Intervals.icu reported a rolling estimate of ${watts(rolling.watts)} on ${day(rolling.date, true)}. It covers indoor and outdoor riding.`),
    h('p', {}, 'Your ', h('a', { href: go('settings') }, 'training settings'), ` use ${watts(plan)}. Viewing these estimates leaves your zones and workout targets unchanged.`),
    ftp20 !== null && twenty ? h('p', {}, `The 20-minute estimate is ${watts(ftp20)}. It uses 95% of your best effort in this setting, `,
      ride(twenty), '. ', longer && 'You also held ', longer && ride(longer), longer && ', so the estimate may be low.') :
      note(twenty ? 'Your recent 20-minute power is more than 5% below your best in this history. There is too little evidence to estimate FTP from that effort.' : 'There is no recent 20-minute effort in this setting.'),
    h('p', { class: 'note' }, 'The ', paper('https://pubmed.ncbi.nlm.nih.gov/31952081/', '20-minute method'),
      ' starts with a 45-minute warm-up that includes a hard 5 minutes, followed by an all-out 20 minutes. A segment of an ordinary ride can give a different result. A ',
      paper('https://doi.org/10.1007/s00421-021-04833-y', 'review'), ' reports that 95% of 20-minute power is higher than the power held for an hour.'))
}

function modelDetail(data: Estimates, reserve: boolean) {
  const model = data.critical
  const about = reserve ? 'W′ estimates how much work you can do above critical power. The model expresses that work in kilojoules.'
    : 'Critical power is the power the fitted curve approaches as efforts get longer. The model uses CP and W′ together to describe hard efforts.'
  const panel = h('div', {}, h('h3', {}, reserve ? 'Work above critical power' : 'Critical power'), h('p', {}, about))
  if (model.reason !== null) {
    const terms = model.missing.map(span)
    const missing = terms.length > 1 ? terms.slice(0, -1).join(', ') + ' and ' + terms.at(-1) : terms[0]
    panel.append(h('p', {}, {
      missing: `There are no recent power readings over ${missing}.`,
      below: `Your recent efforts over ${missing} fell outside the 5% range. You may have had fewer opportunities to go hard.`,
      dates: 'The strongest efforts overlap on too few days. The estimate needs a separate day for each duration.',
      shape: 'The efforts do not follow the expected drop in power with duration closely enough for a usable estimate.'
    }[model.reason]))
  } else {
    const cp = model.pairs.map(p => p.cp), w = model.pairs.map(p => p.reserve)
    panel.append(h('div', { class: 'pe-efforts' }, ...model.efforts.map(e => ride(e))),
      h('p', {}, `Leaving out one day at a time gives ${Math.round(Math.min(...cp))} to ${watts(Math.max(...cp))} for CP and ${Math.round(Math.min(...w))} to ${work(Math.max(...w))} for W′. This spread shows how much the estimates depend on a single ride. Develo shows critical power when the spread is at most 10% of it, and W′ when it is at most half of it.`))
  }
  panel.append(h('p', { class: 'note' }, 'Develo uses ',
    paper('https://pubmed.ncbi.nlm.nih.gov/24022574/', '3, 7 and 12 minutes'),
    ' on separate dates. Each effort must be within 5% of your best for that duration in the same meter history. The ',
    paper('https://doi.org/10.1007/s00421-021-04833-y', 'two-parameter model'),
    ' fits power against inverse time. Ride records cannot confirm that you went all out. In the study of 14 cyclists behind these durations, critical power was nearly the same in field and laboratory tests. W′ was 42% higher in the field and agreed poorly, so treat it as a rough number. These estimates leave your saved test results unchanged.'))
  return panel
}

type Key = 'ftp' | 'cp' | 'work' | 'score'
export function estimatePanel(data: Estimates, plan: number, changed: () => void = () => {}) {
  const { five, critical, ftp, rolling, from, today } = data, firm = agreement(critical), pounds = units() === 'miles', unit = pounds ? 'lb' : 'kg', KG = pounds ? 0.45359237 : 1, saved = riderWeight()
  const panel = h('div', { class: 'pe-explain', id: 'estimate-source', hidden: true })
  const grid = h('div', { class: 'pe-grid' })
  const buttons = new Map<Key, HTMLButtonElement>()
  let active: Key | undefined
  const weight = h('input', { type: 'number', min: Math.round(30 / KG), max: Math.round(200 / KG), step: 'any', placeholder: unit, value: saved ? Math.round(10 * saved / KG) / 10 : '', 'aria-label': `Your weight in ${pounds ? 'pounds' : 'kilograms'}`, input: updateScore, change: () => { if (weight.value === '' || weight.validity.valid) { setRider(state.source.id, { weight: weight.value === '' ? undefined : weight.valueAsNumber * KG }); changed() } } })
  const readout = h('p', { 'aria-live': 'polite' })
  const scoreDetail = h('div', {}, h('h3', {}, 'Five-minute compound score'),
    five ? h('p', {}, 'Your strongest recent five minutes came from ', ride(five), '. ',
      five.ride.weightKg ? `The ride came with a weight of ${(five.ride.weightKg / KG).toFixed(1)} ${unit}, which is used here.` : 'The ride came without your weight.') : note('This score needs five minutes of recorded power.'),
    !five?.ride.weightKg && h('div', { class: 'pe-mass' }, h('label', {}, `Your weight in ${unit} `, weight)),
    readout,
    h('p', { class: 'note' }, 'The ', paper('https://www.jsc-journal.com/index.php/JSC/article/view/733', 'compound score'),
      ' multiplies five-minute power by watts per kilogram, using unrounded power. It favors riders who are strong both on flat roads and uphill. A weight you enter stays in this browser and is used for rides that came without one.'))
  function updateScore() {
    const entered = weight.value !== '' || weight.validity.badInput
    const kg = five?.ride.weightKg ?? (entered ? weight.valueAsNumber * KG : undefined)
    const value = five && compoundScore(five.watts, kg)
    const button = buttons.get('score')!
    button.querySelector('b')!.textContent = value ? Math.round(value.score).toLocaleString('en-US') : 'None yet'
    button.querySelector('small')!.textContent = value ? `5 min · ${value.relative.toFixed(2)} W/kg` :
      !five ? 'No recent effort' : 'Enter your weight'
    readout.textContent = value ? `${five!.watts.toFixed(2)} W × ${value.relative.toFixed(3)} W/kg ≈ ${Math.round(value.score).toLocaleString('en-US')} W²/kg` :
      !five ? '' : 'Enter your weight to see the score.'
  }
  function open(key: Key) {
    active = active === key ? undefined : key
    for (const [name, el] of buttons) el.setAttribute('aria-expanded', String(name === active))
    panel.hidden = !active
    panel.replaceChildren(...(active ? [active === 'score' ? scoreDetail : active === 'ftp' ? ftpDetail(data, plan) : modelDetail(data, active === 'work')] : []))
  }
  function add(key: Key, label: string, value: string, context: string) {
    const b = h('button', { type: 'button', 'data-estimate': key, 'aria-expanded': 'false', 'aria-controls': panel.id,
      click: () => open(key) }, h('span', {}, label), h('b', {}, value), h('small', {}, context))
    grid.append(b); buttons.set(key, b)
  }
  add('ftp', 'FTP estimate', ftp === null ? 'None yet' : watts(ftp), rolling ? `Intervals.icu · ${day(rolling.date)}` : ftp ? '20 min × 95%' : 'Needs a recent effort')
  const why = critical.reason === 'shape' ? 'Poor fit' : critical.reason === 'dates' ? 'Needs separate days' : 'Needs stronger evidence'
  add('cp', 'Critical power', critical.reason === null && firm.cp ? watts(critical.cp) : 'None yet', critical.reason === null ? firm.cp ? 'CP from 3 ride days' : 'The three rides disagree' : why)
  add('work', 'W′ estimate', critical.reason === null && firm.reserve ? work(critical.reserve) : 'None yet', critical.reason === null ? firm.reserve ? 'Work above CP' : 'The three rides disagree' : why)
  add('score', 'Compound score', '', '')
  updateScore()
  return h('section', { class: 'pe', 'aria-label': 'Current power estimates' },
    h('div', { class: 'fp-heading' }, h('h2', {}, 'Current estimates'),
      h('span', {}, `${day(from, true)} to ${day(today, true)} · ${data.indoor ? 'Indoor' : 'Outdoor'} efforts${rolling ? ' · FTP across all rides' : ''}`)),
    grid, panel)
}
