// How numbers are written. Everything is kept in the units it was read in, and changed into the rider's units only here.
import { units } from './settings.ts'

export const watts = (v: number) => Number.isFinite(v) ? `${Math.round(v)} W` : 'None'
export const bpm = (v: number) => Number.isFinite(v) ? `${Math.round(v)} bpm` : 'None'
export const clock = (s: number) => { const t = Math.round(s), h = Math.floor(t / 3600), m = Math.floor(t % 3600 / 60), x = String(t % 60).padStart(2, '0'); return h ? `${h}:${String(m).padStart(2, '0')}:${x}` : `${m}:${x}` }
export const hours = (min: number) => { const m = Math.round(min); return m < 60 ? `${m} min` : `${Math.floor(m / 60)} h ${m % 60} min` }
export const span = (s: number) => s < 60 ? `${s} seconds` : s === 60 ? '1 minute' : `${s / 60} minutes`
export const daysBetween = (a: string, b: string) => (Date.parse(b) - Date.parse(a)) / 864e5

// ---- distance, height, speed, and temperature ----
const MILE = 1609.344, FEET = 3.28084
interface Measure { /** Meters in one, for distances. */ per: number; far: string; farLong: string; /** How many to a meter, for heights. */ high: number; up: string; upLong: string; speed: string; warmth: string }
const MEASURES: Record<ReturnType<typeof units>, Measure> = {
  miles: { per: MILE, far: 'mi', farLong: 'miles', high: FEET, up: 'ft', upLong: 'feet', speed: 'mph', warmth: '°F' },
  kilometers: { per: 1000, far: 'km', farLong: 'kilometers', high: 1, up: 'm', upLong: 'meters', speed: 'km/h', warmth: '°C' },
}
/** The units in use now. Asked for while drawing and never kept, since the rider can change them at any time. */
export const measure = () => MEASURES[units()]
/** One of two values, for lists of round numbers that suit each kind of unit. */
export const inUnits = <T>(miles: T, kilometers: T): T => units() === 'miles' ? miles : kilometers
const round = (v: number) => Math.round(v).toLocaleString('en-US')

export const distance = (meters: number, digits = 1) => `${(meters / measure().per).toFixed(digits)} ${measure().far}`
export const height = (meters: number) => `${round(meters * measure().high)} ${measure().up}`
/** A distance stored in miles, as for whole rides, without its unit. */
export const fromMiles = (v: number) => inUnits(v, v * MILE / 1000)
export const rode = (miles: number) => Number.isFinite(miles) && miles > 0.1 ? `${fromMiles(miles).toFixed(1)} ${measure().far}` : 'None'
/** A height stored in feet, as in the trace of a ride, without its unit, and the way back. */
export const fromFeet = (v: number) => inUnits(v, v / FEET), toFeet = (v: number) => inUnits(v, v * FEET)
export const heightOfFeet = (v: number) => `${round(fromFeet(v))} ${measure().up}`
/** Speeds are stored in miles an hour and temperatures in degrees Fahrenheit. */
export const fromMph = fromMiles, fromFahrenheit = (v: number) => inUnits(v, (v - 32) / 1.8)
/** Writes a speed that is already in the rider's units. */
export const speed = (v: number) => `${v.toFixed(1)} ${measure().speed}`
export const temperature = (v: number) => `${String(Math.round(v) || 0).replace('-', '−')}${measure().warmth}`
/** Meters between the contours of land around a climb: a round number in the rider's units, with at most 35 of them on the climb. */
export const contourGap = (gain: number): number => { const { high } = measure(), all = inUnits([5, 10, 20, 50, 100, 200, 500], [2, 5, 10, 20, 50, 100, 200]); return (all.find(q => gain * high / q <= 35) ?? all.at(-1)!) / high }
