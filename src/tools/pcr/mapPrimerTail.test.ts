import { describe, it, expect } from 'vitest'
import { withOligoTail } from './mapPrimerTail'

// An oligo as ordered, with a 5' tail that the map does not hold: 11 nt of tail (the cell mixes cases, as lab tables do), then 19 nt that pair with the construct. Invented bases.
const TAIL = 'aggccgtCGAC'
const BINDING = 'taccatcaatgtaatcctg'
const FULL = (TAIL + BINDING).toUpperCase() // 30 nt
const table = [
  { name: 'oTail1', sequence: TAIL + BINDING }, // 11 nt tail + binding part
  { name: 'oPlain1', sequence: 'ACGTACGTACGTACGTACGT' },
]

describe('withOligoTail (issue #142)', () => {
  it('a map primer that is the 3′ end of a table oligo of the same name gets the whole oligo', () => {
    const p = withOligoTail({ name: 'oTail1', sequence: BINDING }, table)
    expect(p.sequence).toBe(FULL)
    expect(p.sequence).toBe('AGGCCGTCGACTACCATCAATGTAATCCTG')
  })
  it('name matching is case- and space-insensitive', () => {
    expect(withOligoTail({ name: ' OTAIL1 ', sequence: BINDING.toUpperCase() }, table).sequence.length).toBe(30)
  })
  it('leaves the primer alone when the name is in no table', () => {
    const p = { name: 'M13 fwd', sequence: 'GTAAAACGACGGCCAGT' }
    expect(withOligoTail(p, table)).toBe(p)
  })
  // 14.10.2026: in the table = the table oligo, whatever the map holds (an edited or clipped
  // annotation included); in no table = what the map holds.
  it('a map primer named like a table oligo takes the table sequence even when its bases differ', () => {
    const clipped = { name: 'oTail1', sequence: FULL.slice(0, 17) } // the 5' part only
    const mismatched = { name: 'oTail1', sequence: BINDING.slice(0, -1).toUpperCase() + 'C' } // the last base is another one
    expect(mismatched.sequence).not.toBe(BINDING.toUpperCase())
    expect(withOligoTail(clipped, table).sequence).toBe(FULL)
    expect(withOligoTail(mismatched, table).sequence).toBe(FULL)
  })
  it('a map primer that already is the whole oligo stays as it is', () => {
    const p = { name: 'oPlain1', sequence: 'ACGTACGTACGTACGTACGT' }
    expect(withOligoTail(p, table)).toBe(p)
  })
})
