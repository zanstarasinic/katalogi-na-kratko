// Items are ordered by a fractional key, so a move or an insert writes one item only and two
// people reordering at the same time never overwrite each other's whole list.

export interface Item {
  id: string
  /** text */
  t: string
  /** have it (ticked in Načrt); items we don't have are on the Nakup list */
  d: boolean
  /** in the cart (ticked in Nakup) */
  c?: boolean
  /** order key */
  o: number
}

export function sorted(items: Iterable<Item>): Item[] {
  return [...items].sort((a, b) => a.o - b.o || a.id.localeCompare(b.id))
}

/** Order key for a slot between two neighbours (either may be missing). */
export function between(before?: number, after?: number): number {
  if (before === undefined && after === undefined) return 1
  if (before === undefined) return after! - 1
  // Appending: a time-based key, so two people adding at the same moment both land at the
  // end in the order they typed, instead of picking the same key.
  if (after === undefined) return Math.max(before + 1, Date.now() / 1000)
  return (before + after) / 2
}

/**
 * Order key that puts `list[from]` at index `to` (indices in the list as it is now).
 */
export function keyForMove(list: Item[], from: number, to: number): number {
  const rest = list.filter((_, i) => i !== from)
  return between(rest[to - 1]?.o, rest[to]?.o)
}

export function newId(): string {
  // Time-prefixed so ids from different people never collide in practice.
  return Date.now().toString(36) + Math.random().toString(36).slice(2, 7)
}

export function newListId(): string {
  const abc = 'abcdefghijkmnpqrstuvwxyz23456789'
  const bytes = crypto.getRandomValues(new Uint8Array(10))
  return [...bytes].map((b) => abc[b % abc.length]).join('')
}

export const LIST_ID = /^[a-z0-9]{6,32}$/
