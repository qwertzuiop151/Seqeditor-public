// Which stretch of a PCR product is the molecule's own (originStretch.ts moleculeStretch): it is followed outwards while the bases agree, but never past the bounds the outer parts of the two tails
// give it, and of two equally long stretches (the molecule twice in the product) the first is the one. Found by the mutation test of the Custom cloning core (stage 2, level D): both bounds
// moved by one base and a tie going to the later copy were seen by no unit test.
import { describe, expect, it } from 'vitest'
import { moleculeStretch } from './originStretch'
import { randomDna } from './cloningTestSequences'

const molecule = randomDna(60, 1)
/** A base that differs from `x`: the bases round the molecule in the product are made to differ from the ones the stretch would take next. */
const around = (x: string) => (x === 'A' ? 'G' : 'A')

describe('the stretch of a molecule in its product', () => {
  const full = around(molecule[0]).repeat(10) + molecule + around(molecule[molecule.length - 1]).repeat(10)

  it('is the whole molecule where the product has it whole', () => {
    expect(moleculeStretch(full, molecule)).toEqual({ start: 10, end: 70, shift: 10 })
  })

  it('does not begin before the lower bound: a stretch that could grow to it reaches it, not one base short', () => {
    // the product has the molecule from base 10; a bound at 14 keeps the first four bases of it to the tail
    expect(moleculeStretch(full, molecule, 14)).toEqual({ start: 14, end: 70, shift: 10 })
    expect(moleculeStretch(full, molecule, 10)?.start).toBe(10)
  })

  it('does not end behind the upper bound: it ends at the bound, not one base past it', () => {
    expect(moleculeStretch(full, molecule, 0, 60)).toEqual({ start: 10, end: 60, shift: 10 })
  })

  it('of the molecule twice in the product it is the first copy that is the molecule\'s own', () => {
    const twice = molecule + around(molecule[molecule.length - 1]).repeat(6) + molecule
    expect(moleculeStretch(twice, molecule)).toEqual({ start: 0, end: 60, shift: 0 })
  })
})
