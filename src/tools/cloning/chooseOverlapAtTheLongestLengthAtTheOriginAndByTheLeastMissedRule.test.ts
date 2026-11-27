// The choice of a Gibson overlap at the edges of what the rules allow (gibsonPlan.ts): the longest length a molecule can give, the junction at the origin of the construct, the overlap that
// misses the rules least, the copies of an overlap on both strands, and how many mismatches make a "near copy". Found by the mutation test of the Custom cloning core (stage 2, level D):
// each of these edges moved by one base, or turned round, was seen by no unit test and not by the gate against pydna.
import { describe, expect, it } from 'vitest'
import { chooseOverlap, linearCopies, planGibson } from './gibsonPlan'
import { randomDna } from './cloningTestSequences'
import { DEFAULT_RULES, isFailure, type CloningPart } from './cloningTypes'
import { revComp } from '../../util/dna'
import { gcCount } from '../../util/dna'

const molecule = (name: string, start: number, length: number) => ({ id: name, name, start, length })

describe('the longest overlap a molecule can give', () => {
  it('a molecule as short as the shortest unique overlap gives it whole', () => {
    // 25 bases are all the left molecule has: the overlap of exactly 25 is the only one that is unique, and only the left carrier can offer it
    const target = randomDna(100, 3, [], 0.7)
    const onlyTheLeftEnd = target.slice(0, 25)
    const res = chooseOverlap(target, molecule('left', 0, 25), molecule('right', 25, 75), (s) => (s === onlyTheLeftEnd ? 1 : 2), DEFAULT_RULES)
    expect(typeof res).toBe('object')
    if (typeof res === 'string') return
    expect({ carrier: res.carrier, length: res.length, sequence: res.sequence }).toEqual({ carrier: 'left', length: 25, sequence: onlyTheLeftEnd })
  })
})

describe('an overlap that begins before the origin of the construct', () => {
  it('is told from the start of the construct: the junction of the last molecule with the first one', () => {
    const target = randomDna(100, 4, [], 0.8)
    const lastBases = target.slice(-20)
    expect(gcCount(lastBases)).toBeGreaterThanOrEqual(DEFAULT_RULES.minOverlapGc) // set-up
    const res = chooseOverlap(target, molecule('last', 50, 50), molecule('first', 0, 50), (s) => (s === lastBases ? 1 : 2), DEFAULT_RULES)
    expect(typeof res).toBe('object')
    if (typeof res === 'string') return
    expect({ carrier: res.carrier, length: res.length, start: res.start }).toEqual({ carrier: 'left', length: 20, start: 80 })
  })
})

describe('where no overlap passes the rules', () => {
  it('the unique one that misses them least is taken: the length rule counts beside the G/C rule', () => {
    // nothing but A and T: no length passes the G/C rule; 20 nt is the shortest length the rules allow, so shorter overlaps miss one rule more
    const target = randomDna(200, 5, [], 0)
    const res = chooseOverlap(target, molecule('left', 0, 100), molecule('right', 100, 100), () => 1, { ...DEFAULT_RULES, allowRuleMisses: true })
    expect(typeof res).toBe('object')
    if (typeof res === 'string') return
    expect(res.length).toBe(DEFAULT_RULES.minOverlapLen)
    expect(res.notes?.join(' ')).toMatch(/G\/C/)
  })
})

describe('the copies of an overlap in a linear pool', () => {
  it('count both strands: a copy of the reverse complement is a copy, and a palindrome is counted once per place', () => {
    expect(linearCopies('TTTTAAACCCGGGTTTTT', 'AAACCC')).toBe(2) // AAACCC at 4, GGGTTT (its reverse complement) at 10
    expect(linearCopies('TTTTGAATTCTTTTTGAATTCTT', 'GAATTC')).toBe(2) // a palindrome: two places, two copies
    expect(linearCopies('TTTTAAACCCTTTT', 'AAACCC')).toBe(1)
  })
})

describe('a near copy of an overlap', () => {
  const part = (name: string, seed: number): CloningPart => ({ id: name, name, sequence: randomDna(600, seed) })
  const plain = [part('P1', 11), part('P2', 12), part('P3', 13), part('P4', 14)]
  const junction = (parts: CloningPart[]) => {
    const plan = planGibson(parts, { stages: 'single' })
    if (isFailure(plan)) throw new Error(`no plan: ${plan.reason} | ${plan.details.join(' | ')}`)
    return plan
  }
  const first = junction(plain)
  const overlap = first.junctions.find((j) => j.leftPart === 'P2')!.sequence
  const allowed = Math.floor(DEFAULT_RULES.nearCopyMismatch * overlap.length)

  /** P4 with a copy of the overlap of P2 | P3 in the middle, `mismatches` of its bases substituted. */
  const withNearCopy = (mismatches: number): CloningPart[] => {
    const copy = overlap.split('')
    for (let k = 0; k < mismatches; k++) {
      const at = 2 + k * Math.floor((copy.length - 4) / Math.max(1, mismatches))
      copy[at] = copy[at] === 'A' ? 'C' : 'A'
    }
    const seq = plain[3].sequence
    return [...plain.slice(0, 3), { ...plain[3], sequence: seq.slice(0, 280) + copy.join('') + seq.slice(280 + copy.length) }]
  }
  const noted = (parts: CloningPart[]) => junction(parts).warnings.some((w) => /^Junction P2 \| P3:.*near cop/.test(w))

  it('set-up: the overlap has a length at which the allowance is not a whole number, and the plan of the plain parts notes nothing', () => {
    expect(Number.isInteger(DEFAULT_RULES.nearCopyMismatch * overlap.length)).toBe(false)
    expect(allowed).toBeGreaterThanOrEqual(1)
    expect(noted(plain)).toBe(false)
  })

  it('a copy with as many mismatches as the allowance is noted, one more is not (the copy is not near enough to pair)', () => {
    expect(junction(withNearCopy(allowed)).junctions.find((j) => j.leftPart === 'P2')!.sequence).toBe(overlap) // set-up: the overlap stays
    expect(noted(withNearCopy(allowed))).toBe(true)
    expect(noted(withNearCopy(allowed + 1))).toBe(false)
  })

  it('the reverse complement of the near copy is noted as well', () => {
    const parts = withNearCopy(allowed)
    const p = parts[3].sequence
    const copy = p.slice(280, 280 + overlap.length)
    parts[3] = { ...parts[3], sequence: p.slice(0, 280) + revComp(copy) + p.slice(280 + overlap.length) }
    expect(noted(parts)).toBe(true)
  })
})
