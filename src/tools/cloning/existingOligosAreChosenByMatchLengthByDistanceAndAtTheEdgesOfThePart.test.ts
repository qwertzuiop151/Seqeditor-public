// Which oligo of the tables is the outer primer of a part (existingOligos.ts findExistingOligos): one whose 3' end matches the template over 18 bases or more and over ONE place only, whose footprint
// begins at or before the first base of the part (forward) or reaches its last base (reverse), the longest match first and, of equal matches, the nearest. Found by the mutation test of the Custom
// cloning core (stage 2, level D): the shortest anchor, the edges of the part, the shortest match winning, a second binding site not excluding an oligo, and the share of a circular source behind a
// part, each moved by one or turned round, were seen by no unit test.
import { describe, expect, it } from 'vitest'
import { findExistingOligos, MIN_EXISTING_ANCHOR } from './existingOligos'
import { randomDna } from './cloningTestSequences'
import type { CloningPart } from './cloningTypes'
import { revComp } from '../../util/dna'

const tail = 'ACGTACGTAC' // five prime bases that do not match any template of these tests (they are tested against random templates: a chance match would only lengthen the footprint by a base)
const forwardOf = (part: CloningPart, oligos: { name: string; sequence: string }[]) => findExistingOligos(part, oligos).forward?.name
const reverseOf = (part: CloningPart, oligos: { name: string; sequence: string }[]) => findExistingOligos(part, oligos).reverse?.name

describe('a part that is its own template', () => {
  const sequence = randomDna(120, 1)
  const part: CloningPart = { id: 'p', name: 'p', sequence }
  // the base before the first base of the part does not exist, so the footprint of an oligo at the start is exactly its matching stretch

  it('an oligo anneals from 18 bases on (the floor of the lab rules) and not from 17', () => {
    expect(MIN_EXISTING_ANCHOR).toBe(18)
    expect(forwardOf(part, [{ name: 'o', sequence: tail + sequence.slice(0, 18) }])).toBe('o')
    expect(forwardOf(part, [{ name: 'o', sequence: tail + sequence.slice(0, 17) }])).toBeUndefined()
  })

  it('a forward oligo that begins exactly at the first base of the part is the primer of its start', () => {
    expect(forwardOf(part, [{ name: 'at', sequence: sequence.slice(0, 30) }])).toBe('at')
  })

  it('a reverse oligo that reaches exactly the last base of the part is the primer of its end, one that stops a base short is not', () => {
    expect(reverseOf(part, [{ name: 'r', sequence: tail + revComp(sequence.slice(100, 120)) }])).toBe('r')
    expect(reverseOf(part, [{ name: 'r', sequence: tail + revComp(sequence.slice(99, 119)) }])).toBeUndefined()
  })

  it('of two oligos the longer match is the primer, whichever comes first', () => {
    const short = { name: 'short', sequence: tail + sequence.slice(0, 18) }
    const long = { name: 'long', sequence: tail + sequence.slice(0, 25) }
    expect(forwardOf(part, [short, long])).toBe('long')
    expect(forwardOf(part, [long, short])).toBe('long')
  })

  it('an oligo that binds the template at a second place is no primer (it would make a second product)', () => {
    const repeat = randomDna(20, 2)
    const twice: CloningPart = { id: 't', name: 't', sequence: repeat + randomDna(100, 3) + repeat + randomDna(100, 4) }
    expect(forwardOf(twice, [{ name: 'o', sequence: tail + repeat }])).toBeUndefined()
    expect(forwardOf({ ...twice, sequence: repeat + twice.sequence.slice(20, 120) + twice.sequence.slice(120).replace(repeat, randomDna(20, 5)) }, [{ name: 'o', sequence: tail + repeat }])).toBe('o')
  })
})

describe('a part inside a longer linear source', () => {
  const source = randomDna(400, 6)
  const part: CloningPart = { id: 'p', name: 'p', sequence: source.slice(100, 220), template: { sequence: source, circular: false, start: 100 } }

  it('an oligo at the first base of the part is found by its place in the source, counted from the start of the part', () => {
    expect(forwardOf(part, [{ name: 'o', sequence: tail + source.slice(100, 120) }])).toBe('o')
    expect(forwardOf(part, [{ name: 'out', sequence: tail + source.slice(101, 121) }])).toBeUndefined()
  })

  it('of two oligos of one length the nearer to the part wins: the one whose 3\' end lies closer to its first base', () => {
    const far = { name: 'far', sequence: tail + source.slice(95, 115) } // footprint 95..115: 15 bases into the part
    const near = { name: 'near', sequence: tail + source.slice(81, 101) } // footprint 81..101: ends right at the part
    expect(forwardOf(part, [far, near])).toBe('near')
    expect(forwardOf(part, [near, far])).toBe('near')
  })
})

describe('a part in a circular source: the rest of the circle is shared before and behind the part', () => {
  const N = 101 // the part has 40 bases, the 61 behind it are shared: 30 behind the part, 31 before it
  const source = randomDna(N, 7)
  const part: CloningPart = { id: 'p', name: 'p', sequence: source.slice(0, 40), template: { sequence: source, circular: true, start: 0 } }
  const at = (x: number) => ({ name: `at${x}`, sequence: tail + source.slice(x, x + 20) })

  it('a footprint that begins up to 30 bases behind the part is behind it (no forward primer), the next base counts as before the part', () => {
    expect(forwardOf(part, [at(70)])).toBeUndefined()
    expect(forwardOf(part, [at(71)])).toBe('at71')
  })
})
