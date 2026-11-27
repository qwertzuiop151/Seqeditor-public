import { describe, it, expect } from 'vitest'
import { withOligoTail } from './mapPrimerTail'

const table = [
  { name: 'oJF1523', sequence: 'ggtctcaGCTTagaaggagatatacatatg' }, // 7 nt tail + binding part
  { name: 'oJF9999', sequence: 'ACGTACGTACGTACGTACGT' },
]

describe('withOligoTail (issue #142)', () => {
  it('a map primer that is the 3′ end of a table oligo of the same name gets the whole oligo', () => {
    const p = withOligoTail({ name: 'oJF1523', sequence: 'agaaggagatatacatatg' }, table)
    expect(p.sequence).toBe('GGTCTCAGCTTAGAAGGAGATATACATATG')
  })
  it('name matching is case- and space-insensitive', () => {
    expect(withOligoTail({ name: ' ojf1523 ', sequence: 'AGAAGGAGATATACATATG' }, table).sequence.length).toBe(30)
  })
  it('leaves the primer alone when the name is in no table', () => {
    const p = { name: 'M13 fwd', sequence: 'GTAAAACGACGGCCAGT' }
    expect(withOligoTail(p, table)).toBe(p)
  })
  // 14.10.2026: in the table = the table oligo, whatever the map holds (an edited or clipped
  // annotation included); in no table = what the map holds.
  it('a map primer named like a table oligo takes the table sequence even when its bases differ', () => {
    const clipped = { name: 'oJF1523', sequence: 'GGTCTCAGCTTAGAAGG' }
    const mismatched = { name: 'oJF1523', sequence: 'AGAAGGAGATATACATATC' }
    expect(withOligoTail(clipped, table).sequence).toBe('GGTCTCAGCTTAGAAGGAGATATACATATG')
    expect(withOligoTail(mismatched, table).sequence).toBe('GGTCTCAGCTTAGAAGGAGATATACATATG')
  })
  it('a map primer that already is the whole oligo stays as it is', () => {
    const p = { name: 'oJF9999', sequence: 'ACGTACGTACGTACGTACGT' }
    expect(withOligoTail(p, table)).toBe(p)
  })
})
