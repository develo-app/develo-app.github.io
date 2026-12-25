// A ride can be kept twice, from a file and from intervals.icu, and each copy has an id of its own. Which copy is on the pages can
// change, so anything the rider said about a ride is kept for every copy of it.
import type { RideSummary } from '../calc/evaluate.ts'

type Copy = Pick<RideSummary, 'id' | 'date'>
let copies = new Map<string, readonly Copy[]>()
/** Each group holds the copies of one ride, with the one on the pages first. */
export function setCopies(groups: readonly (readonly Copy[])[]) { copies = new Map(groups.flatMap(g => g.map(r => [r.id, g]))) }

/** Every id of this ride, with the one on the pages first. */
export const idsOf = (id: string): string[] => copies.get(id)?.map(r => r.id) ?? [id]

/** Gives every copy what was said about the ride. The copy on the pages counts more. `fit` can put the date of the copy in. */
export function forCopies<T>(said: Record<string, T>, fit: (v: T, date: string) => T = v => v): Record<string, T> {
  const out = { ...said }
  for (const group of new Set(copies.values())) {
    const from = group.find(r => Object.hasOwn(said, r.id)); if (from) for (const r of group) out[r.id] = r === from ? said[r.id]! : fit(said[from.id]!, r.date)
  }
  return out
}
