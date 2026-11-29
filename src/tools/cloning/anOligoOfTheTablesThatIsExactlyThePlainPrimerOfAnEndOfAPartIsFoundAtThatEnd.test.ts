// The plain primer of an end of a part (existingOligos.ts findExistingOligos, plainForward / plainReverse): an oligo of the tables whose WHOLE sequence is the part's first bases (forward) or the
// reverse complement of its last bases (reverse), 18 bases or more, binding the template at ONE place. A PCR with such an oligo makes exactly the part, which is what an end needs where the
// other primer of its junction carries the overlap. Found 29.11.2026: a stretch that two oligos of a lab's list amplify exactly (one at its first base, one at its last) was planned with two new
// primers, and the oligo `findExistingOligos` offered at the last base was a THIRD one, which lies just past the part (the pick of the outer primer of a chain is not the plain primer).
import { describe, expect, it } from 'vitest'
import { findExistingOligos } from './existingOligos'
import { randomDna } from './cloningTestSequences'
import type { CloningPart } from './cloningTypes'
import { revComp } from '../../util/dna'

const tail = 'ACGTACGTAC' // five prime bases that match no template of these tests (random templates)
const source = randomDna(600, 31)
// the part is source 100..399 (300 bases), a stretch of a longer linear source
const part: CloningPart = { id: 'p', name: 'p', sequence: source.slice(100, 400), template: { sequence: source, circular: false, start: 100 } }
type O = { name: string; sequence: string }
const plainOf = (oligos: O[], p: CloningPart = part) => {
  const e = findExistingOligos(p, oligos)
  return { forward: e.plainForward?.name, reverse: e.plainReverse?.name }
}

describe('the plain primer of the first base of a part', () => {
  it('an oligo that is the first bases of the part and nothing else is its plain forward primer, and the primer of its outer end as well', () => {
    const exact: O = { name: 'exact', sequence: source.slice(100, 136) }
    expect(plainOf([exact]).forward).toBe('exact')
    expect(findExistingOligos(part, [exact]).forward?.name).toBe('exact')
  })

  it('an oligo with a 5′ tail the template does not hold is a primer of the outer end but no plain primer: its product would carry the tail', () => {
    const tailed: O = { name: 'tailed', sequence: tail + source.slice(100, 125) }
    expect(findExistingOligos(part, [tailed]).forward?.name).toBe('tailed')
    expect(plainOf([tailed]).forward).toBeUndefined()
  })

  it('an oligo that starts before the part is no plain primer either: its product would reach into the neighbour', () => {
    const early: O = { name: 'early', sequence: source.slice(90, 130) }
    expect(findExistingOligos(part, [early]).forward?.name).toBe('early')
    expect(plainOf([early]).forward).toBeUndefined()
  })

  it('an oligo that starts one base inside the part is no primer of its first base', () => {
    expect(plainOf([{ name: 'late', sequence: source.slice(101, 140) }]).forward).toBeUndefined()
  })

  it('of two exact oligos the longer match is the plain primer, whichever comes first (the rule of the outer primer)', () => {
    const short: O = { name: 'short', sequence: source.slice(100, 120) }
    const long: O = { name: 'long', sequence: source.slice(100, 140) }
    expect(plainOf([short, long]).forward).toBe('long')
    expect(plainOf([long, short]).forward).toBe('long')
  })

  it('an oligo shorter than the 18 bases an existing oligo needs is none', () => {
    expect(plainOf([{ name: 'short', sequence: source.slice(100, 117) }]).forward).toBeUndefined()
    expect(plainOf([{ name: 'ok', sequence: source.slice(100, 118) }]).forward).toBe('ok')
  })

  it('an oligo that binds the template at a second place is none (it would make a second product)', () => {
    const repeat = randomDna(24, 32)
    const twice = randomDna(60, 33) + repeat + randomDna(200, 34) + repeat + randomDna(100, 35)
    const p: CloningPart = { id: 't', name: 't', sequence: twice.slice(60, 260), template: { sequence: twice, circular: false, start: 60 } }
    expect(plainOf([{ name: 'o', sequence: repeat }], p).forward).toBeUndefined()
  })
})

describe('the plain primer of the last base of a part', () => {
  it('an oligo that is the reverse complement of the last bases of the part and nothing else is its plain reverse primer', () => {
    const exact: O = { name: 'exact', sequence: revComp(source.slice(364, 400)) }
    expect(plainOf([exact]).reverse).toBe('exact')
    expect(findExistingOligos(part, [exact]).reverse?.name).toBe('exact')
  })

  it('an oligo with a 5′ tail, one that stops a base short of the last base and one that lies behind the part are no plain primers', () => {
    expect(plainOf([{ name: 'tailed', sequence: tail + revComp(source.slice(380, 400)) }]).reverse).toBeUndefined()
    expect(plainOf([{ name: 'short', sequence: revComp(source.slice(379, 399)) }]).reverse).toBeUndefined()
    expect(plainOf([{ name: 'behind', sequence: revComp(source.slice(402, 440)) }]).reverse).toBeUndefined()
  })

  it('the oligo that lies just behind the part is the primer of the outer end, and the exact oligo beside it is the plain one (the case found on a lab list)', () => {
    const exact: O = { name: 'exact', sequence: revComp(source.slice(380, 400)) }
    const behind: O = { name: 'behind', sequence: revComp(source.slice(402, 422)) }
    for (const list of [[exact, behind], [behind, exact]]) {
      const e = findExistingOligos(part, list)
      expect(e.reverse?.name).toBe('behind')
      expect(e.plainReverse?.name).toBe('exact')
    }
  })
})

describe('a part that is its own template and a part across the origin of a circular source', () => {
  it('a part without a template has plain primers at both ends', () => {
    const own: CloningPart = { id: 'o', name: 'o', sequence: source.slice(0, 250) }
    const e = findExistingOligos(own, [
      { name: 'f', sequence: source.slice(0, 30) },
      { name: 'r', sequence: revComp(source.slice(220, 250)) },
    ])
    expect([e.plainForward?.name, e.plainReverse?.name]).toEqual(['f', 'r'])
  })

  it('across the origin the first and the last bases are those of the part, not of the source', () => {
    const circle = randomDna(500, 36)
    const across = circle.slice(450) + circle.slice(0, 150) // 200 bases, from 450 round the origin
    const p: CloningPart = { id: 'c', name: 'c', sequence: across, template: { sequence: circle, circular: true, start: 450 } }
    const e = findExistingOligos(p, [
      { name: 'f', sequence: across.slice(0, 32) },
      { name: 'r', sequence: revComp(across.slice(-32)) },
      { name: 'inside', sequence: across.slice(10, 50) },
    ])
    expect([e.plainForward?.name, e.plainReverse?.name]).toEqual(['f', 'r'])
  })
})
