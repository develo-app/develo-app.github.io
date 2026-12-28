// How rides get here, for each place where they may be now. The welcome page and Your rides both show it.
import { canConnect } from '../connect/connect.ts'
import { connectButton } from './connect-button.ts'
import { h } from './dom.ts'
import { away } from './links.ts'
import { note, pills, type Kid } from './shared.ts'

export type From = 'strava' | 'zwift' | 'garmin' | 'intervals'
const NAMES: [From, string][] = [['strava', 'Strava'], ['zwift', 'Zwift'], ['garmin', 'Garmin'], ['intervals', 'Intervals.icu']]
export const isFrom = (v: string): v is From => NAMES.some(([k]) => k === v)

const zipHelp = 'https://support.strava.com/hc/en-us/articles/216918437-Exporting-your-Data-and-Bulk-Export', zwiftHelp = 'https://support.zwift.com/en_us/locating-your-activity-log-and-workout-files-BykKO63fr'
/** `open` is a button that takes the files. Your rides has one already. */
function steps(from: From, open: () => Kid, sign: () => Kid): Kid[] {
  const list = (...all: Kid[][]) => h('ol', { class: 'ways-steps' }, ...all.map(kids => h('li', {}, ...kids))), site = away('https://intervals.icu', 'Intervals.icu'), can = canConnect()
  if (from === 'strava') return [list(
    ['In ', away('https://www.strava.com/account', 'My Account on Strava'), ', find “Download your account” and select Get Started, then Request download. Asking for the download does not delete anything.'],
    ['Strava emails you a link, which can take a few hours. Download the zip file.'], ['Open the zip here as it is. The other files in it are skipped.', open()]),
  can && h('p', {}, h('b', {}, 'For new rides: '), 'connect your bike computer or Zwift to ', site, ', and Intervals.icu to Develo. Rides that Intervals.icu gets from Strava cannot be passed on, so it needs its own connection to where you record.'),
  h('p', { class: 'note' }, away(zipHelp, 'Strava’s help page for the download'))]
  const folder: Kid[] = ['On a Mac or PC, open the ride files in Zwift’s Activities folder. On a Mac it is in Documents, Zwift. On a PC it is in AppData, Local, Zwift, with rides from before February 2026 in Documents, Zwift. ', away(zwiftHelp, 'Zwift help')]
  if (from === 'zwift') return can ? [list(
    ['Sign in to ', site, '. The account is free.'], ['In its settings, find the Zwift box and select Connect. Then select Download Old Data, which brings in up to a year of rides.'], ['Connect Intervals.icu to Develo. New rides then come in without files.', sign()]),
  h('p', {}, h('b', {}, 'Without an account: '), ...folder, ' ', open())] : [h('p', {}, ...folder), open()]
  const all: Kid[] = ['ask for an export of your data on ', away('https://www.garmin.com/en-US/account/datamanagement/', 'Garmin’s data management page'), ', then open the zip file here as it is.']
  if (from === 'garmin') return can ? [list(
    ['Sign in to ', site, '. The account is free.'], ['In its settings, connect Garmin.'], ['Connect Intervals.icu to Develo. New rides then come in without files.', sign()]),
  h('p', {}, h('b', {}, 'For all older rides: '), ...all, ' ', open())] : [h('p', {}, 'To get your rides, ', ...all), open()]
  return [h('p', {}, 'Intervals.icu is a free training platform that collects rides from bike computers and other apps. Develo asks only for permission to read your activities, and new rides come in by themselves.'), sign(),
    note('Rides that reached Intervals.icu through Strava cannot be read there. Open those as files.')]
}

let last: From = 'strava'
/** `files` is what happens with the files that are opened. Without it there are no buttons, since the page has its own. */
export function ways(first?: From, files?: (files: File[]) => void): HTMLElement {
  if (first) last = first
  const all = NAMES.filter(([k]) => k !== 'intervals' || canConnect()), box = h('div', { class: 'ways' }); if (!all.some(([k]) => k === last)) last = 'strava'
  const open = () => { if (!files) return null; const input = h('input', { type: 'file', multiple: true, accept: '.zip,.fit,.tcx,.gpx,.gz', hidden: true, change: () => { const f = [...input.files ?? []]; input.value = ''; if (f.length) files(f) } }); return h('span', { class: 'ways-open' }, h('button', { type: 'button', class: 'button quiet', click: () => input.click() }, last === 'zwift' ? 'Open ride files' : 'Open the zip file'), input) }
  const sign = () => files ? h('span', { class: 'ways-open' }, connectButton() || '') : null
  const draw = (focus = false) => {
    box.replaceChildren(pills<From>('Where your rides are', last, all, k => { last = k; draw(true) }), h('div', { class: 'ways-of' }, ...steps(last, open, sign).filter((k): k is Node | string => !!k)))
    if (focus) box.querySelector<HTMLElement>('[aria-pressed=true]')?.focus({ preventScroll: true })
  }
  draw(); return box
}
