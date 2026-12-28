// The FTP and weight of someone who wants a time for a climb before any rides are here. They are kept in this browser, apart from the settings of a rider.
export interface Numbers { watts: number; kg: number }
export const NUMBERS = 'develo.numbers', FTP = [50, 600] as const, WEIGHT = [30, 200] as const
/** An example for the first moment, before anything is entered. */
export const EXAMPLE: Numbers = { watts: 200, kg: 75 }
const within = (v: unknown, [lo, hi]: readonly [number, number]): v is number => typeof v === 'number' && v >= lo && v <= hi
export function cleanNumbers(v: any): Numbers | null { return within(v?.watts, FTP) && within(v?.kg, WEIGHT) ? { watts: Math.round(v.watts), kg: Math.round(100 * v.kg) / 100 } : null }
export const keptNumbers = (): Numbers | null => { try { return cleanNumbers(JSON.parse(localStorage.getItem(NUMBERS) ?? 'null')) } catch { return null } }
export function keepNumbers(v: Numbers): boolean { const n = cleanNumbers(v); if (!n) return false; try { localStorage.setItem(NUMBERS, JSON.stringify(n)); return true } catch { return false } }
