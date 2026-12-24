// One number a week: power at a fixed heart rate, from all the steady riding of the week,
// corrected for temperature and for riding indoors. The R versions are submax_week(),
// submax_corrections(), and offset_fit().
import { centerWithin, correlation, covariance, finite, groupBy, mean, median, range, residuals, variance } from './stats.ts'
import type { RideWindow } from './windows.ts'

export const WEEK = { minWindows: 8, minRides: 2, minHrRange: 15, minCorrelation: 0.7, minAgreement: 0.6, bandHalf: 10, minBand: 8, minTempWeeks: 20, minMixedWeeks: 10 }

export type WeekStatus = 'ok' | 'few' | 'narrow' | 'unclear' | 'offRange'
export interface Week { week: number; status: WeekStatus; nWindows: number; nRides: number; nBand: number; slope: number; tempBand: number; power: number }

/** What every week shares. `slope` is watts per bpm. */
export interface Corrections { slope: number; temp: number; tempRef: number; indoor: number; nTempWeeks: number; nMixedWeeks: number }
type Shared = Partial<Pick<Corrections, 'slope' | 'temp' | 'tempRef' | 'indoor'>>

/** Slope of y on x when both are measured with error; `lambda` is the ratio of the error variances. */
export function demingSlope(x: readonly number[], y: readonly number[], lambda: number) {
  if (x.length < 3) return NaN
  const sxx = variance(x), syy = variance(y), sxy = covariance(x, y)
  if (!Number.isFinite(sxy) || Math.abs(sxy) < Number.EPSILON) return NaN
  const d = syy - lambda * sxx
  return (d + Math.sqrt(d * d + 4 * lambda * sxy * sxy)) / (2 * sxy)
}

export function readWeek(week: number, win: readonly RideWindow[], hrRef: number, c: Shared = {}): Week {
  const has = Number.isFinite(c.tempRef), outside = finite(win.filter(v => !v.indoor).map(v => v.temp))
  // Room temperature says little about heat strain without airflow, so indoor riding is moved
  // to the reference temperature and gets its own correction.
  const fill = outside.length ? mean(outside) : NaN
  const d = win.map(v => ({ ...v, w: v.indoor ? v.w - (c.indoor ?? 0) : v.w,
    temp: v.indoor ? (has ? c.tempRef! : fill) : Number.isFinite(v.temp) ? v.temp : fill }))
  const out: Week = { week, status: 'few', nWindows: d.length, nRides: new Set(d.map(v => v.ride)).size, nBand: 0, slope: NaN, tempBand: NaN, power: NaN }
  if (d.length < WEEK.minWindows || out.nRides < WEEK.minRides) return out

  const w = d.map(v => v.w), hr = d.map(v => v.hr), rho = correlation(w, hr)
  if (range(hr) < WEEK.minHrRange) return { ...out, status: 'narrow' }
  // The two ordinary slopes agree to the extent of the squared correlation.
  if (!(rho >= WEEK.minCorrelation && rho * rho >= WEEK.minAgreement)) return { ...out, status: 'unclear' }

  const vw = mean(d.map(v => v.seW ** 2)), vh = mean(d.map(v => v.seHr ** 2))
  // Once any window has a temperature, the week's own slope comes from those that do, as in R.
  const known = d.some(v => Number.isFinite(v.temp)), f = known ? d.filter(v => Number.isFinite(v.temp)) : d, rides = f.map(v => v.ride)
  const covariates = [f.map(v => v.kj)]; if (known) covariates.push(f.map(v => v.temp))
  out.slope = demingSlope(residuals(f.map(v => v.hr), covariates, rides), residuals(f.map(v => v.w), covariates, rides), vh > 0 ? vw / vh : 1)
  if (!Number.isFinite(out.slope)) return { ...out, status: 'unclear' }

  const band = d.filter(v => Math.abs(v.hr - hrRef) <= WEEK.bandHalf); out.nBand = band.length
  if (band.length < WEEK.minBand) return { ...out, status: 'offRange' }
  const temps = finite(band.map(v => v.temp)); out.tempBand = temps.length ? mean(temps) : NaN
  const adjust = has && temps.length ? (c.temp ?? 0) * (c.tempRef! - out.tempBand) : 0
  return { ...out, status: 'ok', power: mean(band.map(v => v.w)) + (c.slope ?? out.slope) * (hrRef - mean(band.map(v => v.hr))) + adjust }
}

const byWeek = (win: readonly RideWindow[]) => [...groupBy(win, v => v.week)].sort((a, b) => a[0] - b[0])

/** Watts that indoor riding gives above outdoor at the same heart rate, from weeks that hold both. */
export function indoorOffset(win: readonly RideWindow[], slope: number, temp: number, tempRef: number, minWeeks = WEEK.minMixedWeeks) {
  const usable = win.filter(v => v.indoor || Number.isFinite(v.temp))
  const mix = byWeek(usable).filter(([, v]) => new Set(v.map(u => u.indoor)).size === 2).flatMap(([, v]) => v)
  const nWeeks = new Set(mix.map(v => v.week)).size
  if (nWeeks < Math.max(minWeeks, 2) || ![slope, temp, tempRef].every(Number.isFinite)) return { watts: NaN, nWeeks }
  const left = residuals(mix.map(v => v.w + (v.indoor ? 0 : temp * (tempRef - v.temp)) - slope * v.hr), [mix.map(v => v.kj)], mix.map(v => v.week))
  const rides = [...groupBy(mix.map((v, i) => ({ ...v, left: left[i]! })), v => v.ride).values()]
    .map(v => ({ left: mean(v.map(u => u.left)), indoor: v[0]!.indoor ? 1 : 0, week: v[0]!.week }))
  const x = centerWithin(rides.map(r => r.indoor), rides.map(r => r.week))
  let sxy = 0, sxx = 0; x.forEach((v, i) => { sxy += v * rides[i]!.left; sxx += v * v })
  return { watts: rides.length > nWeeks + 1 && sxx > 1e-12 ? sxy / sxx : NaN, nWeeks }
}

export interface Options { /** Leaves windows out of the indoor comparison, for example in summer. */ useForIndoor?: (v: RideWindow) => boolean }

export function findCorrections(win: readonly RideWindow[], hrRef: number, o: Options = {}): Corrections {
  const slope = median(byWeek(win).map(([k, v]) => readWeek(k, v, hrRef)).filter(r => r.status === 'ok').map(r => r.slope))
  const outside = win.filter(v => !v.indoor), tempRef = median(finite(outside.map(v => v.temp)))
  const fit = byWeek(outside).map(([k, v]) => readWeek(k, v, hrRef, { slope })).filter(r => r.status === 'ok' && Number.isFinite(r.tempBand))
  let temp = 0
  if (fit.length >= WEEK.minTempWeeks) {
    // Time is in the fit so a trend over the years is not mistaken for temperature.
    const one = fit.map(() => 0), time = [fit.map((_, i) => i + 1)]
    const x = residuals(fit.map(r => r.tempBand), time, one), y = residuals(fit.map(r => r.power), time, one)
    let sxy = 0, sxx = 0; x.forEach((v, i) => { sxy += v * y[i]!; sxx += v * v })
    temp = sxx > 0 ? sxy / sxx : 0
  }
  const off = indoorOffset(win.filter(o.useForIndoor ?? (() => true)), slope, temp, tempRef)
  return { slope, temp, tempRef, indoor: Number.isFinite(off.watts) ? off.watts : 0, nTempWeeks: fit.length, nMixedWeeks: off.nWeeks }
}

export const readWeeks = (win: readonly RideWindow[], hrRef: number, c: Corrections): Week[] => byWeek(win).map(([k, v]) => readWeek(k, v, hrRef, c))

/** A heart rate in the middle of the rider's steady riding, to the nearest 5. Chosen once and then kept. */
export const chooseHrRef = (win: readonly RideWindow[]) => Math.round(median(win.map(v => v.hr)) / 5) * 5
