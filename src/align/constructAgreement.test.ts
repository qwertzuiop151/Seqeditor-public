// Issue #108.1 — the per-read agreement LABEL.
//
// The load-bearing assertion here is a NEGATIVE one, and it is the whole point of the feature: this
// module has no way to reject a read. SeqMan Pro drops what fails its join criteria; this module does
// the opposite (every read is shown, and the user decides whether to keep it
// ), and measured, SeqMan's own rule would have discarded four of eight real test reads.
// If a filter is ever added here, `alignReads` will start losing reads silently — so the shape of
// the module is pinned, not only its numbers.
import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import {
  readAgreement,
  describeAgreement,
  AGREEMENT_WINDOW,
  LOW_AGREEMENT_PCT,
  MIN_MATCH_RUN,
} from './constructAgreement'

const rep = (s: string, n: number) => s.repeat(n)

describe('readAgreement', () => {
  it('a clean read: no worst region, the whole overlap is one agreeing run', () => {
    const ref = rep('ACGT', 50)
    const a = readAgreement(ref, ref)!
    expect(a.overlap).toBe(200)
    expect(a.worstWindow).toBe(100)
    expect(a.longestMatchRun).toBe(200)
    expect(a.gapsPerKb).toBe(0)
    expect(a.worstRegion).toBeNull()
    expect(describeAgreement(a)).toBeNull() // nothing to say about a clean read
  })

  it('END GAPS ARE NOT DISAGREEMENT — a short read is judged on what it covers', () => {
    const ref = rep('ACGT', 50)
    const read = rep('-', 40) + ref.slice(40, 120) + rep('-', 80)
    const a = readAgreement(ref, read)!
    expect(a.overlap).toBe(80)
    expect(a.worstWindow).toBe(100)
    expect(a.worstRegion).toBeNull()
  })

  it('a diverged STRETCH is reported as one region, not as many separate differences', () => {
    // 200 clean, 60 scrambled, 200 clean — the shape of the real reads KFI558-561.
    const clean = rep('ACGT', 50)
    const ref = clean + rep('ACGT', 15) + clean
    const read = clean + rep('TGCA', 15) + clean
    const a = readAgreement(ref, read)!
    expect(a.worstWindow).toBeLessThan(LOW_AGREEMENT_PCT)
    expect(a.worstRegion).not.toBeNull()
    // ONE region covering the scrambled stretch, rather than 60 findings.
    expect(a.worstRegion!.from).toBeGreaterThanOrEqual(200 - AGREEMENT_WINDOW)
    expect(a.worstRegion!.to).toBeLessThanOrEqual(260 + AGREEMENT_WINDOW)
    // The sentence names the stretch in CONSTRUCT positions (audit 2026-10-10), not a column count.
    expect(describeAgreement(a)).toMatch(/^differs from the construct between [\d,]+ and [\d,]+ \(worst 50 bp: [\d.]+ % agree\)$/)
    // ...and it is NOT called "not this construct": the flanks still agree over hundreds of bases.
    expect(a.longestMatchRun).toBeGreaterThan(MIN_MATCH_RUN)
  })

  it('COLUMNS THAT ARE A GAP IN BOTH ROWS ARE NOT DISAGREEMENT (an insertion of another read)', () => {
    // A clean read inside a multi-read alignment: 30 columns exist only because ANOTHER read has an
    // insertion there, so both the construct and this read show '-'. Measured on the real KFI set
    // before the fix: 99.9 % reads got "matches except across 169 columns (44 %)".
    const clean = rep('ACGT', 50)
    const ref = clean + rep('-', 30) + clean
    const read = clean + rep('-', 30) + clean
    const a = readAgreement(ref, read)!
    expect(a.overlap).toBe(400)
    expect(a.worstWindow).toBe(100)
    expect(a.worstRegion).toBeNull()
    expect(describeAgreement(a)).toBeNull()
  })

  it('the worst region is reported in construct positions, skipping inserted columns', () => {
    // 200 clean, 10 columns inserted by another read, 60 scrambled, 200 clean.
    const clean = rep('ACGT', 50)
    const ref = clean + rep('-', 10) + rep('ACGT', 15) + clean
    const read = clean + rep('-', 10) + rep('TGCA', 15) + clean
    const a = readAgreement(ref, read)!
    expect(a.worstRegionRef).not.toBeNull()
    // The scrambled bases are construct positions 201-260; the region must sit around them and
    // never be shifted by the 10 inserted columns.
    expect(a.worstRegionRef!.from).toBeGreaterThanOrEqual(201 - AGREEMENT_WINDOW)
    expect(a.worstRegionRef!.from).toBeLessThanOrEqual(201)
    expect(a.worstRegionRef!.to).toBeGreaterThanOrEqual(260)
    expect(a.worstRegionRef!.to).toBeLessThanOrEqual(260 + AGREEMENT_WINDOW)
  })

  it('an unrelated sequence is NAMED as such — the case nothing rejected before', () => {
    const ref = rep('ACGTACGGTA', 40)
    // Deterministic junk with no long agreeing run against that reference.
    let seed = 7
    const rnd = () => ((seed = (seed * 1103515245 + 12345) & 0x7fffffff), (seed >>> 9) & 3)
    let read = ''
    for (let i = 0; i < 400; i++) read += 'ACGT'[rnd()]
    const a = readAgreement(ref, read)!
    expect(a.longestMatchRun).toBeLessThan(MIN_MATCH_RUN)
    expect(describeAgreement(a)).toMatch(/does not match this construct/)
  })

  it('reports nothing at all for a read that covers nothing', () => {
    expect(readAgreement(rep('ACGT', 10), rep('-', 40))).toBeNull()
    expect(describeAgreement(null)).toBeNull()
  })

  it('counts gap columns per kb of overlap, on either strand', () => {
    const ref = rep('ACGT', 25) + rep('-', 10) + rep('ACGT', 25)
    const read = rep('ACGT', 25) + rep('T', 10) + rep('ACGT', 25)
    const a = readAgreement(ref, read)!
    expect(a.gapsPerKb).toBeCloseTo((10 / (210 / 1000)), 1)
  })
})

describe('the module cannot drop a read, by construction', () => {
  const src = readFileSync(resolve(__dirname, 'constructAgreement.ts'), 'utf8')

  it('exports no filter and returns no verdict a caller could act on as a reject', () => {
    // Nothing here may hand a caller a boolean or a shortened list of reads. The thresholds exist to
    // WORD a sentence; a `filter`, an `accept`, a `reject` or a `.filter(` over reads would mean the
    // decision had moved out of the user's hands, which is what the design rules out.
    expect(src).not.toMatch(/export function (accept|reject|filterReads|shouldKeep)/)
    expect(src).not.toMatch(/\.filter\(\s*\(?r(ead)?\b/)
  })

  it('alignReads attaches it to every read and removes none', () => {
    const align = readFileSync(resolve(__dirname, 'alignReads.ts'), 'utf8')
    expect(align).toContain('agreement: readAgreement(')
    // The reads array is built by mapping over the inputs -- one out for one in.
    expect(align).toContain('const readsOut: ReadAlignment[] = reads.map(')
    expect(align).not.toMatch(/readsOut\s*=\s*readsOut\.filter/)
  })
})
