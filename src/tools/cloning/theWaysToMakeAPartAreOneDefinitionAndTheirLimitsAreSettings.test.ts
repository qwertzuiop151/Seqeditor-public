// The three ways to make a part that no PCR makes (carried half on each neighbour, overlap extension, annealed oligos) have ONE answer to "which way applies to a part of this length in this method"
// (shortParts.ts), their limits are settings next to the other rules of the planners (CloningRules), and the rules of the lab that they keep are named with their source. This file pins those three.
import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { DEFAULT_RULES, type CloningRules } from './cloningTypes'
import { ANNEALED_TYPE_IIS_ONLY, MADE_BY_PHRASE, MADE_BY_WORDS, SHORT_PART_RULES, fixLabel, maxDuplexPart, minOverlapExtensionLength, splitPoints, waysToMake, waysToOffer } from './shortParts'

describe('the limits of the short-part ways are settings of the planners', () => {
  it('are fields of the rules, with the numbers the lab works to', () => {
    expect(DEFAULT_RULES).toMatchObject({ maxCarried: 70, maxSplitPart: 140, maxOverlapExtensionPart: 500, maxTiles: 6, tileOverlap: 20, maxPrimerLen: 120, preferredOligoLen: 100, clampGc: 3, maxDuplexCore: 110 })
  })

  it('move the answers when a setting is changed (nothing is typed into a planner)', () => {
    const wide: CloningRules = { ...DEFAULT_RULES, maxOverlapExtensionPart: 800 }
    expect(waysToMake(600, 'typeIIS', DEFAULT_RULES).overlap.ok).toBe(false)
    expect(waysToMake(600, 'typeIIS', wide).overlap.ok).toBe(true)
    expect(splitPoints(100, { ...DEFAULT_RULES, maxCarried: 40 })).toEqual([])
    expect(splitPoints(100, { ...DEFAULT_RULES, maxCarried: 60 }).every((p) => p <= 60 && 100 - p <= 60)).toBe(true)
  })
})

describe('which way applies to a part', () => {
  it('annealed oligos are planned with Type IIS only, and the refusal says why', () => {
    expect(waysToMake(80, 'typeIIS', DEFAULT_RULES).annealed).toEqual({ ok: true })
    for (const chemistry of ['gibson', 'hybrid'] as const) {
      const a = waysToMake(80, chemistry, DEFAULT_RULES).annealed
      expect(a.ok).toBe(false)
      expect(a.ok ? '' : a.reason).toBe(ANNEALED_TYPE_IIS_ONLY)
    }
    expect(ANNEALED_TYPE_IIS_ONLY).toMatch(/sticky ends/)
  })

  it('a duplex is offered from the shortest stretch that its two oligos pair and up to the part that two oligos of 120 nt make, with the number in the reason', () => {
    expect(waysToMake(19, 'typeIIS', DEFAULT_RULES).annealed.ok).toBe(false)
    expect(waysToMake(20, 'typeIIS', DEFAULT_RULES).annealed.ok).toBe(true)
    expect(maxDuplexPart(DEFAULT_RULES)).toBe(126)
    expect(waysToMake(126, 'typeIIS', DEFAULT_RULES).annealed.ok).toBe(true)
    const over = waysToMake(127, 'typeIIS', DEFAULT_RULES).annealed
    expect(over.ok ? '' : over.reason).toMatch(/127 bp.*126 bp/)
  })

  it('overlap extension is offered from the part that two outer primers and two tiles need (60 bp) up to 500 bp, in every method', () => {
    expect(minOverlapExtensionLength(DEFAULT_RULES)).toBe(60)
    for (const chemistry of ['typeIIS', 'gibson', 'hybrid'] as const) {
      expect(waysToMake(59, chemistry, DEFAULT_RULES).overlap.ok).toBe(false)
      expect(waysToMake(60, chemistry, DEFAULT_RULES).overlap.ok).toBe(true)
      expect(waysToMake(500, chemistry, DEFAULT_RULES).overlap.ok).toBe(true)
    }
    const over = waysToMake(512, 'gibson', DEFAULT_RULES).overlap
    expect(over.ok ? '' : over.reason).toMatch(/512 bp.*500 bp.*by 12 bp/)
  })

  it('the way a failure note offers first is the duplex where it applies (two oligos), else overlap extension, else none', () => {
    expect(waysToOffer(100, 'typeIIS', DEFAULT_RULES)).toBe('annealed')
    expect(waysToOffer(100, 'gibson', DEFAULT_RULES)).toBe('overlap')
    expect(waysToOffer(141, 'typeIIS', DEFAULT_RULES)).toBe('overlap')
    expect(waysToOffer(501, 'typeIIS', DEFAULT_RULES)).toBeNull()
    expect(fixLabel('overlap', 'Linker')).toBe(`Make Linker ${MADE_BY_PHRASE.overlap}`)
    expect(fixLabel('annealed', 'Linker')).toBe(`Make Linker ${MADE_BY_PHRASE.annealed}`)
    expect(MADE_BY_WORDS).toEqual({ pcr: 'PCR', annealed: 'Annealed oligos', overlap: 'Overlap extension' })
  })
})

describe('the points where a part is cut to be carried half on each neighbour', () => {
  it('keep both pieces within the limit of one side, the middle first', () => {
    const points = splitPoints(100, DEFAULT_RULES)
    expect(points[0]).toBe(50)
    for (const p of points) expect(p <= DEFAULT_RULES.maxCarried && 100 - p <= DEFAULT_RULES.maxCarried).toBe(true)
    const distance = points.map((p) => Math.abs(p - 50))
    expect(distance).toEqual([...distance].sort((a, b) => a - b))
  })

  it('give the one point of a part of exactly twice the limit and none beyond it', () => {
    expect(splitPoints(140, DEFAULT_RULES)).toEqual([70])
    expect(splitPoints(141, DEFAULT_RULES)).toEqual([])
    expect(splitPoints(70, DEFAULT_RULES).length).toBeGreaterThan(0)
  })

  it('offer every point where the range is narrow, a grid of 5 round the middle where it is wide', () => {
    expect(splitPoints(137, DEFAULT_RULES).sort((a, b) => a - b)).toEqual([67, 68, 69, 70])
    const wide = splitPoints(100, DEFAULT_RULES)
    expect(wide).toContain(45)
    expect(wide).not.toContain(46)
  })
})

describe('the rules of the lab that the ways keep are named, each with its source and the setting that holds its number', () => {
  it('are six, each with a sentence, a source and settings that exist', () => {
    expect(SHORT_PART_RULES.map((r) => r.id).sort()).toEqual(['clamp', 'no-tm', 'oligo-length', 'one-direction-per-sequence', 'part-never-shortened', 'short-overlaps'])
    for (const r of SHORT_PART_RULES) {
      expect(r.rule.length).toBeGreaterThan(20)
      expect(r.source.length).toBeGreaterThan(20)
      for (const s of r.settings) expect(Object.keys(DEFAULT_RULES), `${r.id} names the setting ${s}`).toContain(s)
    }
  })

  it('name the numbers they carry: 120 and 100, 3 of 5, 20 and 10 G/C', () => {
    const byId = Object.fromEntries(SHORT_PART_RULES.map((r) => [r.id, r]))
    expect(byId['oligo-length'].rule).toMatch(/120 nt.*100 nt/)
    expect(byId.clamp.rule).toMatch(/last five nt.*3 G\/C/)
    expect(byId['short-overlaps'].rule).toMatch(/20 nt.*at least 10 G\/C/)
    expect(byId['oligo-length'].settings).toEqual(['maxPrimerLen', 'preferredOligoLen'])
  })

  it('the designers of the ways never read a melting temperature: no design decision rests on a Tm', () => {
    // the rule "no Tm in a design decision": the modules that design tiles and duplexes, and the file that chooses between the ways, do not even import the Tm model
    for (const file of ['overlapExtension.ts', 'annealedDuplex.ts', 'madeParts.ts', 'shortParts.ts']) {
      const source = readFileSync(new URL(`./${file}`, import.meta.url), 'utf8')
      expect(source.includes('primerTm'), `${file} must not read a melting temperature`).toBe(false)
      expect(/\.tm\b/.test(source.replace(/\/\/.*$/gm, '').replace(/\/\*[\s\S]*?\*\//g, '')), `${file} must not read the tm of an oligo`).toBe(false)
    }
  })
})
