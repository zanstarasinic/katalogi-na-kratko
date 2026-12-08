import { describe, expect, it } from 'vitest'
import { between, keyForMove, LIST_ID, newListId, sorted, type Item } from './order'

const it_ = (id: string, o: number): Item => ({ id, t: id, d: false, o })
const ids = (l: Item[]) => l.map((i) => i.id).join('')

function move(list: Item[], from: number, to: number) {
  const moved = { ...list[from], o: keyForMove(list, from, to) }
  return sorted(list.map((i, n) => (n === from ? moved : i)))
}

describe('order keys', () => {
  const list = [it_('a', 1), it_('b', 2), it_('c', 3), it_('d', 4)]

  it('between handles missing neighbours', () => {
    expect(between()).toBe(1)
    expect(between(3)).toBeGreaterThan(Date.now() / 1000 - 1)
    expect(between(5e9)).toBe(5e9 + 1)
    expect(between(undefined, 3)).toBe(2)
    expect(between(1, 2)).toBe(1.5)
  })

  it('moves down, up, to the ends, and in place', () => {
    expect(ids(move(list, 0, 2))).toBe('bcad')
    expect(ids(move(list, 3, 1))).toBe('adbc')
    expect(ids(move(list, 1, 3))).toBe('acdb')
    expect(ids(move(list, 2, 0))).toBe('cabd')
    expect(ids(move(list, 1, 1))).toBe('abcd')
  })

  it('survives many moves into the same gap', () => {
    let l = list
    for (let n = 0; n < 40; n++) l = move(l, 3, 1)
    expect(new Set(l.map((i) => i.o)).size).toBe(4)
  })

  it('keeps concurrent appends from colliding', () => {
    const a = between(1), b = between(1)
    expect(b).toBeGreaterThanOrEqual(a)
    expect(a).toBeGreaterThan(2)
  })

  it('sorts ties by id so every device shows the same order', () => {
    expect(ids(sorted([it_('b', 1), it_('a', 1)]))).toBe('ab')
  })

  it('makes list ids the link accepts', () => {
    for (let n = 0; n < 50; n++) expect(LIST_ID.test(newListId())).toBe(true)
  })
})
