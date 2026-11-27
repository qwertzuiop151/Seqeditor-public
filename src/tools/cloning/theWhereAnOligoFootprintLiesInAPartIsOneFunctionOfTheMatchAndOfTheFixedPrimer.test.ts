// Where the footprint of an oligo of the lab's tables lies in a part was worked out twice: by the match that finds an existing oligo at a part's end (existingOligos.ts) and by the use of that
// oligo as a primer (primerDesign.fixedAnnealing), each with its own copy of the rule that shares a circular template half and half between the bases before and behind the part
// (structure list, level G, G10). One function now (primerDesign.positionInPart), and one reach (OLIGO_REACH). The two must agree on every oligo, which the planners' refusal of an oligo that
// the match had offered once showed (anExistingReverseOligoOnANearFullCircularPart...test.ts).
import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { OLIGO_REACH, fixedAnnealing, positionInPart, positionOnCircle } from './primerDesign'
import { MIN_EXISTING_ANCHOR, findExistingOligos } from './existingOligos'
import { ALL_SITES, randomDna } from './cloningTestSequences'
import { revComp } from '../../util/dna'

describe('the position of a template base relative to the part', () => {
  it('is the distance from the first base of the part on a linear template', () => {
    const rel = positionInPart({ seq: 'A'.repeat(100), circular: false, offset: 30, length: 40 })
    expect(rel(30)).toBe(0)
    expect(rel(69)).toBe(39)
    expect(rel(10)).toBe(-20)
    expect(rel(95)).toBe(65)
  })

  it('is the same inside the part and before it on a circle, the bases before the first one being negative', () => {
    const rel = positionInPart({ seq: 'A'.repeat(100), circular: true, offset: 10, length: 40 })
    expect(rel(10)).toBe(0)
    expect(rel(49)).toBe(39)
    expect(rel(9)).toBe(-1)
    expect(rel(0)).toBe(-10)
    expect(rel(99)).toBe(-11) // across the origin
  })

  it('shares the rest of a circle half and half between behind the part and before it: the last base behind is at half, the next one is before the part', () => {
    // 100 bases, the part is 70 of them from 10: 30 are left, 15 behind (positions 70 to 84) and 15 before (-15 to -1)
    const rel = positionInPart({ seq: 'A'.repeat(100), circular: true, offset: 10, length: 70 })
    expect(rel(10 + 69)).toBe(69)
    expect(rel(10 + 70)).toBe(70)
    expect(rel(10 + 84)).toBe(84)
    expect(rel(10 + 85)).toBe(85)
    expect(rel(10 + 86)).toBe(-14)
    expect(rel(10 + 99)).toBe(-1)
  })

  it('puts an odd rest of the circle one base more behind the part than before it', () => {
    // 101 bases, the part is 70: 31 are left, 15 + 1 behind, 15 before
    const rel = positionInPart({ seq: 'A'.repeat(101), circular: true, offset: 0, length: 70 })
    expect(rel(70 + 14)).toBe(84)
    expect(rel(70 + 15)).toBe(85)
    expect(rel(70 + 16)).toBe(-15)
  })
})

describe('the position of a base of a circle relative to a stretch of it', () => {
  it('is the one rule of the part of a template and of the molecule of a tube (the design of a window reads it too)', () => {
    // 100 bases, the stretch is 70 of them from 10: 15 bases behind it (70 to 84), 15 before it (-15 to -1)
    expect(positionOnCircle(10, 10, 70, 100)).toBe(0)
    expect(positionOnCircle(79, 10, 70, 100)).toBe(69)
    expect(positionOnCircle(94, 10, 70, 100)).toBe(84)
    expect(positionOnCircle(95, 10, 70, 100)).toBe(85)
    expect(positionOnCircle(96, 10, 70, 100)).toBe(-14)
    expect(positionOnCircle(9, 10, 70, 100)).toBe(-1)
    // across the origin
    expect(positionOnCircle(2, 90, 30, 100)).toBe(12)
    expect(positionOnCircle(85, 90, 30, 100)).toBe(-5)
  })
})

describe('the match at the end of a part and the use of the oligo as a primer', () => {
  const source = randomDna(400, 901, ALL_SITES)
  const start = 120
  const len = 150
  const part = { id: 'p', name: 'p', sequence: source.slice(start, start + len), template: { sequence: source, circular: true, start } }
  const tpl = { seq: source, circular: true, offset: start, length: len }

  it('agree on an oligo whose 3 end is the first base of the part, one inside it and one a little before it', () => {
    for (const into of [0, 3, -5, -40]) {
      const oligo = source.slice(start + into - 24 + 1, start + into + 1)
      const found = findExistingOligos(part, [{ name: 'o', sequence: oligo }])
      expect(!!found.forward, `3' end ${into} bases into the part`).toBe(!!fixedAnnealing(tpl, oligo, 'forward'))
    }
  })

  it('agree on a reverse oligo whose footprint reaches the last base of the part, or stops one base short of it', () => {
    for (const reach of [0, 1, -1, 30]) {
      const from = start + len - 1 + reach
      const oligo = revComp(source.slice(from, from + 24))
      const found = findExistingOligos(part, [{ name: 'o', sequence: oligo }])
      expect(!!found.reverse, `footprint from the last base${reach >= 0 ? ' +' : ' '}${reach}`).toBe(!!fixedAnnealing(tpl, oligo, 'reverse'))
    }
  })

  it('share the reach: an oligo whose footprint ends 300 bases before the first base is used, one base further is not', () => {
    // a circle with room: 1500 bases, the part 150 of them, so that 300 bases before the part are before it and not behind it
    const circle = randomDna(1500, 902, ALL_SITES)
    const first = 600
    const roomy = { id: 'p', name: 'p', sequence: circle.slice(first, first + 150), template: { sequence: circle, circular: true, start: first } }
    const roomyTpl = { seq: circle, circular: true, offset: first, length: 150 }
    const endingAt = (into: number) => circle.slice(first + into - 24 + 1, first + into + 1) // 24 bases whose last base is `into` bases from the first base of the part
    // the numbers are written out: a test that read the constant could not tell that it had been changed
    expect(OLIGO_REACH).toBe(300)
    expect(fixedAnnealing(roomyTpl, endingAt(-300), 'forward')).not.toBeNull()
    expect(fixedAnnealing(roomyTpl, endingAt(-301), 'forward')).toBeNull()
    expect(!!findExistingOligos(roomy, [{ name: 'o', sequence: endingAt(-300) }]).forward).toBe(true)
    expect(!!findExistingOligos(roomy, [{ name: 'o', sequence: endingAt(-301) }]).forward).toBe(false)
    expect(MIN_EXISTING_ANCHOR).toBeLessThanOrEqual(24)
  })
})

describe('the sources of the two', () => {
  const existing = readFileSync(new URL('./existingOligos.ts', import.meta.url), 'utf8')
  const design = readFileSync(new URL('./primerDesign.ts', import.meta.url), 'utf8')

  const primers = readFileSync(new URL('./typeIISPrimers.ts', import.meta.url), 'utf8')

  it('hold no copy of the rule between them, nor does the design of a window, and no number of their own for the reach', () => {
    expect(primers).toMatch(/positionOnCircle\(g, m\.start, m\.length, n\)/)
    expect(primers).not.toMatch(/Math\.floor\(\(n - m\.length\)/)
    expect(design.match(/Math\.floor\(\(size - length\) \/ 2\)/g)).toHaveLength(1)
    expect(existing).toMatch(/positionInPart\(/)
    expect(design).toMatch(/positionInPart\(t\)/)
    expect(existing).not.toMatch(/\bbehind\b/)
    expect(design).not.toMatch(/\bconst behind\b/)
    expect(existing).not.toMatch(/\bREACH\s*=/)
    expect(design).not.toMatch(/[-+] 300\b/)
  })
})
