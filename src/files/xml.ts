// Reads TCX and GPX files. Node has no XML reader, and the one in browsers builds the whole
// document in memory, so this goes through the text once and keeps only the numbers.
import { NotARide } from './fit.ts'
import { isVirtualDevice, sportNamed, Track, type Point, type Recorded } from './track.ts'

interface Handler { open(name: string, tag: string): void; close(name: string, value: string): void }

/** Calls `open` and `close` for each element, with names in lower case and without their prefix. Every step moves forward, so the time taken grows with the length of the file only. */
export function scan(text: string, on: Handler) {
  let at = 0, value = ''
  const nameOf = (tag: string) => { const end = tag.search(/[\s/]/), full = end < 0 ? tag : tag.slice(0, end); return full.slice(full.indexOf(':') + 1).toLowerCase() }
  // Text longer than this is never a number, a time or a name.
  const keep = (from: number, to: number) => { if (value.length < 500) value += text.slice(from, Math.min(to, from + 500)) }
  while (at < text.length) {
    const open = text.indexOf('<', at); if (open < 0) return
    if (open > at) keep(at, open)
    const ends = text.startsWith('<!--', open) ? '-->' : text.startsWith('<![CDATA[', open) ? ']]>' : '>'
    const close = text.indexOf(ends, open + 1); if (close < 0) return
    at = close + ends.length
    if (ends === ']]>') { keep(open + 9, close); continue }
    const c = text[open + 1]; if (ends === '-->' || c === '!' || c === '?') continue
    const tag = text.slice(open + 1, Math.min(close, open + 2000))
    if (c === '/') on.close(nameOf(tag.slice(1)), value.trim())
    else { const name = nameOf(tag); on.open(name, tag); if (text[close - 1] === '/') on.close(name, '') }
    value = ''
  }
}

const attribute = (tag: string, name: string) => new RegExp(`\\s${name}\\s*=\\s*["']([^"']*)["']`, 'i').exec(tag)?.[1] ?? ''
const number = (s: string) => s === '' ? NaN : Number(s)
const ENTITY: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" }
/** A name to show. Copied letter by letter, because a slice would keep the text of the whole file in memory. */
function nameFrom(value: string) {
  const s = value.replace(/&(?:#(\d{1,7})|#x([0-9a-f]{1,6})|(\w{2,4}));/gi, (all, dec, hex, word) => {
    if (word) return ENTITY[word] ?? all
    const code = dec ? Number(dec) : parseInt(hex, 16); return code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : ''
  })
  return Array.from(s.replace(/\s+/g, ' ').trim()).slice(0, 200).join('')
}

/** Seconds since 1970, and the difference from UTC when the time is written with one. A time without a zone is read as UTC, which is what GPX asks for. */
export function timeFrom(s: string): { time: number; offset?: number } {
  const m = /^(\d{4})-(\d\d)-(\d\d)T(\d\d):(\d\d):(\d\d(?:\.\d{1,9})?)\d*\s*(?:Z|([+-])(\d\d):?(\d\d))?$/i.exec(s); if (!m) return { time: NaN }
  const offset = m[7] ? (m[7] === '-' ? -1 : 1) * (Number(m[8]) * 3600 + Number(m[9]) * 60) : 0
  return { time: Date.UTC(+m[1]!, +m[2]! - 1, +m[3]!, +m[4]!, +m[5]!) / 1000 + Number(m[6]) - offset, ...(offset ? { offset } : {}) }
}

/** Names used for the same thing by different programs, in points of either format. */
const FIELDS: Record<string, keyof Point> = {
  hr: 'hr', heartrate: 'hr', cad: 'cadence', cadence: 'cadence', atemp: 'temp', temp: 'temp', temperature: 'temp', power: 'watts', watts: 'watts', powerinwatts: 'watts',
  speed: 'speed', distance: 'meters', distancemeters: 'meters', ele: 'altitude', altitudemeters: 'altitude', latitudedegrees: 'lat', longitudedegrees: 'lng', respiration: 'breaths',
}

export function readXml(text: string): { recordings: Recorded[]; damaged: boolean } {
  const recordings: Recorded[] = []
  let kind = '', now: Recorded | undefined, point: Point | undefined, when: ReturnType<typeof timeFrom> | undefined, untimed = 0, creator = '', title = '', finished = false, inLap = false, inCreator = false
  scan(text, {
    open(name, tag) {
      if (name === 'gpx' || name === 'trainingcenterdatabase') { kind = name; creator = nameFrom(attribute(tag, 'creator')) }
      else if (name === 'trk' && kind === 'gpx') recordings.push(now = { track: new Track() })
      else if (name === 'activity' && kind !== 'gpx') { recordings.push(now = { track: new Track(), ...sportNamed(attribute(tag, 'Sport')) }); inLap = false }
      else if (name === 'lap') inLap = true
      else if (name === 'creator') inCreator = true
      else if (name === 'trkpt' || name === 'trackpoint') { point = name === 'trkpt' ? { lat: number(attribute(tag, 'lat')), lng: number(attribute(tag, 'lon')) } : {}; when = undefined }
    },
    close(name, value) {
      if (point) {
        if (name === 'trkpt' || name === 'trackpoint') {
          if (now && when && Number.isFinite(when.time)) { now.track.add(when.time, point); now.offset ??= when.offset } else untimed++
          point = undefined
        } else if (name === 'time') when = timeFrom(value)
        else if (name === 'value') point.hr = number(value)   // TCX writes <HeartRateBpm><Value>.
        else { const f = FIELDS[name]; if (f && value !== '') point[f] = number(value) }
      }
      else if (name === kind) finished = true
      else if (name === 'activity' || name === 'trk') now = undefined
      else if (name === 'lap') inLap = false
      else if (name === 'creator') inCreator = false
      else if (name === 'name' && inCreator && now) now.device ??= nameFrom(value)
      else if (name === 'name' && kind === 'gpx') { if (now) now.name ??= nameFrom(value); else title ||= nameFrom(value) }
      else if (name === 'notes' && now && !inLap && value.length <= 200) now.name ??= nameFrom(value)
      else if (name === 'type' && now && kind === 'gpx') Object.assign(now, sportNamed(value))
    },
  })
  if (!kind) throw new NotARide('This is not a TCX or GPX file.')
  const found = recordings.filter(r => r.track.time.length)
  if (!found.length && untimed) throw new NotARide('This file holds a route without times, so it is not a recorded ride.')
  if (!found.length && finished) throw new NotARide('There is no recorded ride in this file.')
  for (const r of found) { r.device ||= creator || undefined; r.name ||= title || undefined; if (r.device && isVirtualDevice(r.device)) r.virtual = true }
  return { recordings: found, damaged: !finished }
}
