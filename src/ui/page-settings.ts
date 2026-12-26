// Settings: what describes the rider, what describes the screen, and everything kept in this browser.
import { COUNTER } from '../connect/services.ts'
import { countOff, setCountOff } from './count.ts'
import { shareButton } from './share.ts'
import { mapCredits } from './climb-land.ts'
import { VIDEO_MINUTES } from './page-video.ts'
import { version } from '../../package.json'
import { DAYS } from '../calc/plan.ts'
import { canConnect } from '../connect/connect.ts'
import { WHY } from '../store/rides.ts'
import { day } from '../words.ts'
import { climbLink } from './climb-links.ts'
import { h, s } from './dom.ts'
import { planTime } from './draw-plan.ts'
import { height } from './format.ts'
import { cleanPlan, comingWeek, LIMITS, readKept, saveKept } from './plan-choices.ts'
import { connected, eraseOwn, fromAccount, fromFiles, own, settle } from './own.ts'
import { list, LONG } from './plan-words.ts'
import { setMaps, setWide, APPEARANCE, applyTheme, checkFile, contents, eraseAll, isDate, isWatts, meterScopeOf, restore, riderSettings, setRider, settings, settingsFile, setTheme, setUnits, SINCE, snapshot, units, WATTS, type Checked, type Kept, type Theme, type Units } from './settings.ts'
import { go, hero, pills, plural, type Kid, type Page } from './shared.ts'
import { startTour } from './tour.ts'
import { givenNames, nameClimb, refresh, sources, state } from './state.ts'

const THEMES: [Theme, string][] = [['system', 'Same as this device'], ['light', 'Light'], ['dark', 'Dark']], UNITS: [Units, string][] = [['miles', 'Miles and feet'], ['kilometers', 'Kilometers and meters']]

export const gear = () => s('svg', { viewBox: '0 0 24 24', width: 20, height: 20, 'aria-hidden': 'true' }, s('circle', { cx: 12, cy: 12, r: 5.2 }), s('path', { d: Array.from({ length: 8 }, (_, i) => { const a = i * Math.PI / 4, x = Math.cos(a), y = Math.sin(a); return `M${(12 + 6.5 * x).toFixed(2)},${(12 + 6.5 * y).toFixed(2)}L${(12 + 9.8 * x).toFixed(2)},${(12 + 9.8 * y).toFixed(2)}` }).join('') }))

const nameOf = (id: string) => { const v = sources.find(x => x.id === id); return v && (v.own ? v.label : `Demo: ${v.label.toLowerCase()}`) }
const BLOCKED = 'This browser does not allow anything to be kept, so nothing was changed.'

export function settingsPage(): Page {
  const box = h('div', { class: 'settings' }), words = h('span', {}), undo = h('button', { type: 'button', class: 'settings-undo' }, 'Undo'), toast = h('div', { class: 'settings-toast', hidden: true }, h('span', { role: 'status' }, words), undo)
  let before: Kept | null = null, timer = 0, asking: 'erase' | Extract<Checked, { kept: Kept }> | null = null, fileTold = ''
  const tell = (text: string, was: Kept | null) => { before = was; undo.hidden = !was; toast.hidden = false; words.textContent = ''; requestAnimationFrame(() => { words.textContent = text }); clearTimeout(timer); timer = window.setTimeout(() => { if (toast.contains(document.activeElement)) return; toast.hidden = true }, 12000) }
  /** Draws every part again, with the focus where it was. */
  let drawing = false, down = false
  const draw = (focus = document.activeElement?.id) => { if (drawing) return; drawing = true; refresh(); applyTheme(); box.replaceChildren(...parts()); drawing = false; settle(); if (focus) (document.getElementById(focus) ?? document.getElementById('settings-top'))?.focus({ preventScroll: true }) }
  // A field left by pressing a button is saved first, and the button must still be there when the press ends.
  const soon = (focus?: string) => down ? void addEventListener('pointerup', () => setTimeout(() => draw(focus)), { once: true }) : draw(focus)
  box.addEventListener('pointerdown', () => { down = true; const up = () => { down = false; removeEventListener('pointerup', up); removeEventListener('pointercancel', up) }; addEventListener('pointerup', up); addEventListener('pointercancel', up) })
  const change = (f: () => boolean, text = 'Saved', focus?: string) => { const was = snapshot(), ok = f(); soon(focus); tell(ok ? text : BLOCKED, ok ? was : null) }
  undo.addEventListener('click', () => { const ok = before && restore(before); asking = null; draw('settings-top'); tell(ok ? 'Put back as it was' : BLOCKED, null) })

  const section = (title: string, about: string, ...kids: Kid[]) => h('section', { class: 'settings-part' }, h('div', {}, h('h2', {}, title), about && h('p', { class: 'note' }, about)), h('div', { class: 'settings-rows' }, ...kids))
  const row = (title: string, id: string, text: Kid[], ...controls: Kid[]) => h('div', { class: 'settings-row' }, h('div', {}, id ? h('label', { class: 'settings-name', for: id }, title) : h('h3', { class: 'settings-name' }, title), h('p', { class: 'note', id: id && `${id}-about` }, ...text)), h('div', { class: 'settings-control' }, ...controls))
  const button = (id: string, text: string, click: () => void, css = 'button quiet') => h('button', { type: 'button', id, class: css, click }, text)
  /** A field that is used as soon as it holds something that makes sense. */
  function field(id: string, attrs: Record<string, string | number | undefined>, unit: string, fits: (v: string) => string, use: (v: string) => void) {
    const wrong = h('span', { class: 'settings-wrong', id: `${id}-wrong`, role: 'alert' }), input = h('input', { id, ...attrs, 'aria-describedby': `${id}-about ${id}-wrong`, change: () => { if (drawing) return; const no = input.validity.badInput ? 'Enter a whole number.' : fits(input.value); wrong.textContent = no; input.setAttribute('aria-invalid', String(!!no)); if (!no) use(input.value) } })
    return h('span', { class: 'settings-field' }, input, unit && h('span', {}, unit), wrong)
  }

  function riding() {
    const p = state.source, mine = riderSettings(p.id), t = mine.threshold, estimate = Math.round(p.estimate), weeks = new Date(Date.parse(p.today) - 42 * 864e5).toISOString().slice(0, 10), kept = readKept(), zwift = Number.isFinite(kept.zwift), meter = mine.meter === 'none' ? '' : mine.meter ?? p.meterFound ?? ''
    const rolling = Math.round(p.archive?.rollingFtp?.watts ?? 0), scope = meterScopeOf(p.id, p.meterFound, p.archive?.meterScope)
    const watts = (least: number, most: number) => (v: string) => Number.isInteger(+v) && +v >= least && +v <= most ? '' : `Enter a whole number from ${least} to ${most}.`, date = (v: string) => isDate(v) && v <= p.today ? '' : `Enter a date from 2000 to ${day(p.today, true)}.`
    return section('Riding', `${p.own ? 'These are for your own rides.' : `These are for the made-up rider "${p.label}".`} Every rider has their own. Choose one at the top of the page.`,
      row('FTP', 'settings-ftp', ['Your FTP is the highest power you can hold for about an hour. ', p.guess ? `Your rides do not give an estimate yet, so ${estimate} W is used. Enter your own number.` : p.own && fromAccount() ? `Your FTP on intervals.icu is ${estimate} W.${rolling && Math.abs(rolling / estimate - 1) >= 0.05 ? ` The estimate from your recent rides is ${rolling} W, so check which one fits.` : ''} Enter your own if you have tested it.` : `The estimate from your rides is ${estimate} W. Enter your own if you have tested it.`, ' It is used for power zones, intensity, and target watts.'], field('settings-ftp', { type: 'number', inputmode: 'numeric', min: WATTS[0], max: WATTS[1], step: 1, value: t ? t.watts : estimate }, 'W', watts(...WATTS), v => { if (isWatts(+v) && (t ? t.watts : estimate) !== +v) change(() => setRider(p.id, { threshold: { watts: +v, from: t?.from ?? weeks } })) }), t && button('settings-ftp-back', 'Back to the estimate', () => change(() => setRider(p.id, { threshold: null }), 'Back to the estimate', 'settings-ftp'))),
      t && row('Use it for rides since', 'settings-since', [`Earlier rides keep the estimate from ${p.own && own.shown.length && !fromAccount() ? 'your rides' : 'their own time'}. `, !p.own || !fromFiles().length ? 'Workouts and hard days already found in your rides stay as they are.' : fromAccount() ? 'Workouts and hard days are found again in rides from files. Those already found in rides from intervals.icu stay as they are.' : 'Workouts and hard days are found again with it.'], field('settings-since', { type: 'date', min: SINCE, max: p.today, value: t.from }, '', date, v => change(() => setRider(p.id, { threshold: { watts: t.watts, from: v } })))),
      row('FTP saved in Zwift', 'settings-zwift', ['Workout files for Zwift are made with this number, so it has to match your Zwift profile. It is the same number as on the Plan page. ', !zwift && `Until you enter it, your FTP of ${Math.round(p.ftp)} W is used.`], field('settings-zwift', { type: 'number', inputmode: 'numeric', min: LIMITS.zwift[0], max: LIMITS.zwift[1], step: 1, value: zwift ? kept.zwift : undefined, placeholder: 'Not set' }, 'W', v => v === '' ? '' : watts(...LIMITS.zwift)(v), v => change(() => saveKept({ ...readKept(), zwift: v === '' ? NaN : +v }))), zwift && button('settings-zwift-back', 'Clear', () => change(() => saveKept({ ...readKept(), zwift: NaN }), 'Cleared', 'settings-zwift'))),
      row('New power meter', 'settings-meter', ['Enter the date you changed meters. Develo estimates the indoor and outdoor power difference from earlier weeks. It leaves recorded watts unchanged.', p.meterFound && (mine.meter ? ` The date that came with your rides is ${day(p.meterFound, true)}.` : ' This date came with your rides.')], field('settings-meter', { type: 'date', min: SINCE, max: p.today, value: meter }, '', v => v === '' ? '' : date(v), v => change(() => setRider(p.id, { meter: v || (p.meterFound ? 'none' : null), meterScope: scope }))),
        meter && button('settings-meter-none', 'No new meter', () => change(() => setRider(p.id, { meter: p.meterFound ? 'none' : null }), 'Saved', 'settings-meter')), p.meterFound && mine.meter && button('settings-meter-back', 'Use the meter details from your rides', () => change(() => setRider(p.id, { meter: null }), 'Saved', 'settings-meter'))),
      meter && row('Where you changed meters', 'settings-meter-scope', ['Heart rate by power excludes pairs that span the change for these rides. Choose both if you’re unsure.'],
        h('select', { id: 'settings-meter-scope', 'aria-describedby': 'settings-meter-scope-about',
          change: (e: Event) => {
            const value = (e.target as HTMLSelectElement).value
            if (value === 'all' || value === 'indoor' || value === 'outdoor') change(() => setRider(p.id, { meter, meterScope: value }))
          } },
          h('option', { value: 'all', selected: scope === 'all' }, 'Both indoors and outdoors'),
          h('option', { value: 'indoor', selected: scope === 'indoor' }, 'Indoors only'),
          h('option', { value: 'outdoor', selected: scope === 'outdoor' }, 'Outdoors only'))))
  }

  function plan() {
    const k = readKept(), { week } = comingWeek(k), able = week.hours.map(v => Math.min(v, week.longest)), hours = Math.min(week.total, able.reduce((a, v) => a + v, 0)), days = DAYS.filter(d => week.hardDays.includes(d)).map(d => LONG[d]), c = comingWeek(k), from = (own: boolean) => own ? 'Your own choice.' : c.suggested.general && !k.base ? 'A general starting point, because there are too few recent rides to learn your usual week.' : 'Suggested from your rides.', way = (id: string, what: string) => h('a', { id, class: 'button quiet', href: go('plan'), 'aria-label': `Change ${what} on the Plan page` }, 'Change on Plan')
    return section('Plan', 'These are changed on the Plan page, where the next seven days show the effect.',
      row('Hard days a week', '', [from(k.most !== null)], h('b', { class: 'settings-value' }, plural(week.most, 'hard day')), way('settings-plan-hard', 'hard days a week')),
      row('Usual week', '', [from(!!k.week), days.length ? ` Hard workouts are usually on ${list(days)}.` : ''], h('b', { class: 'settings-value' }, `${planTime(hours)} over ${plural(able.filter(v => v > 0).length, 'day')}`), way('settings-plan-week', 'your usual week')))
  }

  /** Buttons for one choice. The chosen one gets the focus back after everything is drawn again. */
  const choice = <K extends string>(name: string, now: K, all: [K, string][], save: (k: K) => boolean) => { const el = pills(name, now, all, k => change(() => save(k), 'Saved', `settings-${name.toLowerCase()}-${k}`)); el.querySelectorAll('button').forEach((b, i) => { b.id = `settings-${name.toLowerCase()}-${all[i]![0]}` }); return el }
  const display = () => section('Display', 'For every rider on this screen.', APPEARANCE && row('Appearance', '', ['Light or dark colors.'], choice('Appearance', settings().theme, THEMES, setTheme)),
    row('Units', '', ['For distance, height, speed, and temperature.'], choice('Units', units(), UNITS, setUnits)),
    row('Real terrain', '', ['Shows climbs you rode outdoors on a map with hills, towns, and roads. OpenFreeMap and Amazon Web Services then see your IP address and the area around each outdoor climb you open or see in the list. ', ...mapCredits()], choice('Real terrain', settings().maps ? 'on' : 'off', [['on', 'On'], ['off', 'Off']], v => setMaps(v === 'on'))),
    row('Towns and roads on your maps', '', ['Shows a dark map or a street map behind your rides and routes. OpenFreeMap then sees your IP address and the areas you look at, which may include where you live.'], choice('Towns and roads on your maps', settings().wide ? 'on' : 'off', [['on', 'On'], ['off', 'Off']], v => setWide(v === 'on'))))

  function names() {
    const { mine, others } = givenNames(), more = others > 0 && h('p', { class: 'note' }, `${plural(others, 'more name')} ${others === 1 ? 'belongs' : 'belong'} to climbs this rider has not ridden.`)
    return section('Climb names', 'Names you gave to climbs. They replace the name shown everywhere else.',
      ...mine.map(({ name, road }, i) => row(name, `settings-climb-${i}`, [h('a', { href: climbLink(road) }, `${road.indoor ? 'Indoors' : 'Outdoors'}, ${height(road.climb.gain)}, ${road.times.length === 1 ? 'ridden once' : `ridden ${road.times.length} times`}`)], field(`settings-climb-${i}`, { type: 'text', maxlength: 60, value: name, autocomplete: 'off' }, '', v => v.trim() ? '' : 'Enter a name, or remove it.', v => { if (v.trim() !== name) change(() => nameClimb(road, v)) }), h('button', { type: 'button', id: `settings-climb-${i}-off`, class: 'button quiet', 'aria-label': `Remove the name ${name}`, click: () => change(() => nameClimb(road, ''), 'Name removed', 'settings-top') }, 'Remove'))),
      !mine.length && h('p', {}, 'You have not named any of these climbs. Open one on the ', h('a', { href: go('climbs') }, 'Climbs page'), ' to give it a name.'), more)
  }

  function data() {
    const rides = own.kept.length, held = [rides > 0 && plural(rides, 'ride'), connected() && `The connection to intervals.icu${own.athlete ? ` (${own.athlete})` : ''}`].filter(x => typeof x === 'string')
    const mine = contents(snapshot(), nameOf), kept = [...held, ...mine], told = h('p', { class: 'settings-told', role: 'status' }, fileTold), things = (x: string[]) => h('ul', {}, ...x.map(v => h('li', {}, v)))
    const file = h('input', { type: 'file', id: 'settings-load', accept: '.json,application/json', change: async () => {
      const f = file.files?.[0]; if (!f) return
      const got = f.size > 2e6 ? { error: 'This file is too large to be a settings file.' } : checkFile(await f.text().catch(() => ''), cleanPlan)
      if ('error' in got) { asking = null; fileTold = got.error; draw('settings-load') } else { asking = got; fileTold = ''; draw('settings-use') }
      fileTold = ''
    } })
    const save = () => { const f = settingsFile(state.source.today), url = URL.createObjectURL(new Blob([f.text], { type: 'application/json' })); h('a', { href: url, download: f.name }).click(); setTimeout(() => URL.revokeObjectURL(url), 1000); tell(`${f.name} was sent to your downloads`, null) }
    const stop = (focus: string) => button('settings-stop', 'Cancel', () => { asking = null; draw(focus) }), ask = asking
    const holds = ask && ask !== 'erase' ? contents(ask.kept, nameOf) : []
    return section('Your data', 'Rides and settings stay in this browser and are not sent to Develo.',
      h('div', { class: 'settings-kept' }, h('h3', {}, 'Kept in this browser'), kept.length ? things(kept) : h('p', {}, 'Nothing is kept yet.')),
      row('Your rides', '', ['Open ride files, ', canConnect() && 'connect intervals.icu, ', 'and see what is kept.'], h('a', { id: 'settings-rides', class: 'button quiet', href: go('your-rides') }, 'Your rides')),
      row('Settings file', '', ['A copy of your settings, to keep or to use in another browser. Rides and the connection are not in it. It can include sick days, ride IDs and the start and end coordinates of named climbs. Share it with care.'], button('settings-save', 'Download my settings', save), h('label', { class: 'button quiet settings-file' }, 'Load settings', file)), told,
      ask && ask !== 'erase' && h('div', { class: 'settings-ask', role: 'group', 'aria-label': 'Load settings' }, h('h3', {}, `Settings file${ask.saved ? ` from ${day(ask.saved, true)}` : ''}`), holds.length ? things(holds) : h('p', {}, 'This file holds no settings, so loading it clears the ones kept here.'), ask.partly && h('p', {}, 'Some parts of the file could not be used and will be left out.'), h('p', {}, 'These settings will replace the ones kept in this browser. Your rides stay.'), h('div', { class: 'settings-control' }, button('settings-use', 'Replace my settings', () => { asking = null; change(() => restore(ask.kept), 'Settings loaded', 'settings-load') }, 'button'), stop('settings-load'))),
      row('Erase everything', '', ['Takes away everything in the list above, for every rider. Rides on intervals.icu and your ride files are not affected.'], ask !== 'erase' && h('button', { type: 'button', id: 'settings-erase', class: 'button quiet', disabled: !Object.keys(snapshot()).length && !held.length && !own.trouble, click: () => { asking = 'erase'; draw('settings-stop') } }, 'Erase everything kept in this browser')),
      ask === 'erase' && h('div', { class: 'settings-ask danger', role: 'group', 'aria-label': 'Erase everything' }, h('h3', {}, 'This will be lost'), things(kept.length ? kept : ['Stored data that could not be read']), h('p', {}, 'This cannot be undone. Download your settings first if you may want them back.', rides > 0 && ' Rides have to be opened or downloaded again.'), h('div', { class: 'settings-control' }, stop('settings-erase'), button('settings-erase-yes', 'Yes, erase everything', () => void erase(), 'button settings-danger'))))
  }

  /** The connection ends first, while its key is still here, then the rides go, and the settings last. */
  let erasing = false
  async function erase() {
    if (erasing) return
    erasing = true; for (const b of box.querySelectorAll<HTMLButtonElement>('.settings-ask button')) b.disabled = true
    const { why, told } = await eraseOwn(), ok = eraseAll(); erasing = false; asking = null; draw('settings-top')
    tell(why ? `The rides could not be erased. ${WHY[why]}` : !ok ? BLOCKED : told ? 'Everything kept in this browser was erased' : 'Everything here was erased. Intervals.icu could not be told, so remove Develo in its settings as well.', null)
  }

  const about = () => section('About', '', row('Tour', '', ['About a minute through the main pages, one part at a time.'], button('settings-tour', 'Take the tour', startTour)), row('Share', '', ['Send the link to someone who would like Develo.'], shareButton()), ...(COUNTER ? [row('Count visits', '', ['Develo counts how many people use each page, without cookies and without your rides or your name.'], choice('Count visits', countOff() ? 'off' : 'on', [['on', 'On'], ['off', 'Off']], v => setCountOff(v === 'off')))] : []), row('Video', '', [`${VIDEO_MINUTES} minutes about what Develo does.`], h('a', { class: 'more', href: '#/video' }, 'Open')), h('div', { class: 'settings-about' }, h('p', {}, h('b', {}, `Develo ${version}`), '. Free to use and change under the MIT License. Copyright 2026 Jared Huling.'), h('p', {}, 'This is not medical advice.'), h('p', {}, 'Develo is not affiliated with or endorsed by intervals.icu, Garmin, Strava or Zwift.', !canConnect() && ' Connecting an intervals.icu account is not possible yet.'), h('p', {}, h('a', { href: './privacy.html' }, 'Privacy'))))

  const parts = () => [riding(), plan(), display(), names(), data(), about()]
  box.append(...parts())
  const head = h('h1', { id: 'settings-top', tabindex: -1 }, 'Settings')
  return { hero: hero('ink', head, h('p', { class: 'lead settings-lead' }, 'Changes are saved at once in this browser.')), body: [box, toast] }
}
