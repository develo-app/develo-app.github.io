// Small statistics helpers, written to give the same answers as R.

export const sum = (x: ArrayLike<number>) => { let s = 0; for (let i = 0; i < x.length; i++) s += x[i]!; return s }
export const mean = (x: ArrayLike<number>) => sum(x) / x.length
export const finite = (x: ArrayLike<number>) => Array.from(x).filter(Number.isFinite)

export function variance(x: ArrayLike<number>) {
  const m = mean(x); let s = 0
  for (let i = 0; i < x.length; i++) s += (x[i]! - m) ** 2
  return s / (x.length - 1)
}
export const sd = (x: ArrayLike<number>) => Math.sqrt(variance(x))

export function covariance(x: ArrayLike<number>, y: ArrayLike<number>) {
  const a = mean(x), b = mean(y); let s = 0
  for (let i = 0; i < x.length; i++) s += (x[i]! - a) * (y[i]! - b)
  return s / (x.length - 1)
}
export const correlation = (x: ArrayLike<number>, y: ArrayLike<number>) => covariance(x, y) / Math.sqrt(variance(x) * variance(y))

export function median(x: ArrayLike<number>) {
  const s = Array.from(x).sort((a, b) => a - b), n = s.length
  return n === 0 ? NaN : n % 2 ? s[(n - 1) / 2]! : (s[n / 2 - 1]! + s[n / 2]!) / 2
}

export function range(x: ArrayLike<number>) {
  let lo = Infinity, hi = -Infinity
  for (let i = 0; i < x.length; i++) { lo = Math.min(lo, x[i]!); hi = Math.max(hi, x[i]!) }
  return hi - lo
}

export function groupBy<T, K>(x: readonly T[], key: (v: T) => K): Map<K, T[]> {
  const m = new Map<K, T[]>()
  for (const v of x) { const k = key(v), g = m.get(k); if (g) g.push(v); else m.set(k, [v]) }
  return m
}

/** Subtracts each group's mean. With one group, the overall mean. */
export function centerWithin(y: ArrayLike<number>, group: readonly unknown[]): number[] {
  const n = new Map<unknown, [number, number]>()
  for (let i = 0; i < y.length; i++) { const g = n.get(group[i]) ?? [0, 0]; g[0] += y[i]!; g[1]++; n.set(group[i], g) }
  return Array.from(y, (v, i) => { const g = n.get(group[i])!; return v - g[0] / g[1] })
}

/**
 * Residuals of y after a least-squares fit on a mean per group plus the given columns.
 * A column that the others already explain is dropped, as R's lm() does.
 */
export function residuals(y: ArrayLike<number>, columns: readonly ArrayLike<number>[], group: readonly unknown[]): number[] {
  const dot = (a: readonly number[], b: readonly number[]) => { let s = 0; for (let i = 0; i < a.length; i++) s += a[i]! * b[i]!; return s }
  const basis: number[][] = []
  const clear = (v: number[]) => {
    for (let pass = 0; pass < 2; pass++) for (const q of basis) { const k = dot(q, v); for (let i = 0; i < v.length; i++) v[i]! -= k * q[i]! }
    return v
  }
  for (const c of columns) {
    const size = Math.sqrt(sum(Array.from(c, v => v * v))), v = clear(centerWithin(c, group)), left = Math.sqrt(dot(v, v))
    if (left > 1e-7 * size) basis.push(v.map(u => u / left))
  }
  return clear(centerWithin(y, group))
}

/** Rolling mean over `k` values, or NaN where there are not `k`. Missing values make their windows NaN, as in R. */
export function rollingMean(x: ArrayLike<number>, k: number, align: 'right' | 'center' = 'right'): Float64Array {
  const n = x.length, out = new Float64Array(n).fill(NaN), shift = align === 'center' ? k >> 1 : 0
  let total = 0, missing = 0
  const add = (v: number, sign: 1 | -1) => { if (Number.isFinite(v)) total += sign * v; else missing += sign }
  for (let i = 0; i < n; i++) { add(x[i]!, 1); if (i >= k) add(x[i - k]!, -1); if (i >= k - 1 && !missing) out[i - shift] = total / k }
  return out
}

/** Stretches where a condition holds, as first and last positions. */
export function runs(n: number, holds: (i: number) => boolean): [number, number][] {
  const out: [number, number][] = []; let from = -1
  for (let i = 0; i <= n; i++) { const on = i < n && holds(i); if (on && from < 0) from = i; else if (!on && from >= 0) { out.push([from, i - 1]); from = -1 } }
  return out
}

/** Linear interpolation at one place; x must be in order. With repeated x the last one counts. NaN outside. */
export function interpolate(x: ArrayLike<number>, y: ArrayLike<number>, v: number) {
  let i = 0, j = x.length - 1
  if (j < 0 || v < x[i]! || v > x[j]!) return NaN
  while (i < j - 1) { const m = (i + j) >> 1; if (v < x[m]!) j = m; else i = m }
  return v === x[j] ? y[j]! : v === x[i] ? y[i]! : y[i]! + (y[j]! - y[i]!) * (v - x[i]!) / (x[j]! - x[i]!)
}

export const average = (x: ArrayLike<number>) => { const f = finite(x); return f.length ? mean(f) : NaN }
/** Rounds halves to the even number, as R does. */
export const roundEven = (v: number) => { const f = Math.floor(v); return v - f === 0.5 ? f + f % 2 : Math.round(v) }
