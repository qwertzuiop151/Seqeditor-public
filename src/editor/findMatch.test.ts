// FB-37 — unit tests for the PURE unified-match builder (sequence occurrences + annotation
// names in one position-ordered list). The store-bound wrappers (findMatches / navigation)
// are exercised live; only computeMatches is pure and tested here.
import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'
import { computeMatches, firstMatchFrom, matchIndexAfterEdit } from './findMatch'

describe('computeMatches (FB-37 unified find)', () => {
  it('finds every sequence occurrence of the query', () => {
    const seq = computeMatches({ sequence: 'ATGATG', circular: false }, 'ATG').filter((m) => m.kind === 'sequence')
    expect(seq.map((m) => m.start)).toEqual([0, 3])
    expect(seq[0]).toMatchObject({ start: 0, end: 2, layerIndex: 0 })
  })

  it('finds features / primers / parts by name (case-insensitive, internal spaces kept)', () => {
    const sd = {
      sequence: 'AAAAAAAAAA',
      features: { f1: { name: 'BsaI site', start: 2, end: 5 } },
      primers: [{ name: 'fwd primer', start: 0, end: 3 }],
    }
    const byName = computeMatches(sd, 'bsai').filter((m) => m.kind === 'annotation')
    expect(byName).toHaveLength(1)
    expect(byName[0]).toMatchObject({ start: 2, end: 5, label: 'BsaI site', annKind: 'feature' })
    // whitespace is NOT stripped from the NAME query (only from the sequence query)
    expect(computeMatches(sd, 'fwd p').some((m) => m.label === 'fwd primer')).toBe(true)
  })

  it('merges sequence + annotation matches ordered by start position', () => {
    // 'GGGATGGGG' has no C, so the reverse-strand search (CAT) finds nothing — the only
    // sequence hit is forward ATG at index 3; the feature name 'atgfeat' contains 'atg'.
    const sd = { sequence: 'GGGATGGGG', features: { f: { name: 'atgfeat', start: 1, end: 4 } } }
    const m = computeMatches(sd, 'ATG')
    expect(m.map((x) => x.start)).toEqual([1, 3])
    expect(m[0].kind).toBe('annotation')
    expect(m[1].kind).toBe('sequence')
  })

  it('puts a sequence hit before an annotation on an equal start (tie-break)', () => {
    const sd = { sequence: 'ATGGG', features: { f: { name: 'atg', start: 0, end: 2 } } }
    const atZero = computeMatches(sd, 'ATG').filter((x) => x.start === 0)
    expect(atZero.map((x) => x.kind)).toEqual(['sequence', 'annotation'])
  })

  it('strips whitespace from the sequence query (matches OVE)', () => {
    const seq = computeMatches({ sequence: 'ATGATG' }, 'A T G').filter((m) => m.kind === 'sequence')
    expect(seq.map((m) => m.start)).toEqual([0, 3])
  })

  it('returns nothing for an empty/whitespace query', () => {
    expect(computeMatches({ sequence: 'ATG' }, '   ')).toEqual([])
    expect(computeMatches(undefined, 'ATG')).toEqual([])
  })

  it('layerIndex is start-sorted to match OVE, even when a reverse-strand hit reorders (regression)', () => {
    // 'AAAA' matches forward at 8 and, via the reverse strand (TTTT), at 0. findSequenceMatches
    // returns them UNSORTED as [8, 0] (top strand then bottom); OVE sorts its search layers by
    // start → [0, 8]. So layerIndex (the index we hand OVE's matchNumber) MUST be the start-sorted
    // index, else navigating a hit jumps OVE to the wrong occurrence.
    const seq = computeMatches({ sequence: 'TTTTGGGGAAAA', circular: false }, 'AAAA').filter((m) => m.kind === 'sequence')
    expect(seq.map((m) => m.start)).toEqual([0, 8])
    // start-sorted, so layerIndex ascends 0,1 in lockstep with position — NOT [1,0].
    expect(seq.map((m) => m.layerIndex)).toEqual([0, 1])
  })
})

// 2026-09-27: strand choice, IUPAC codes in a DNA query, qualifier text.
describe('computeMatches — strand, IUPAC, qualifiers', () => {
  // GAATTC is its own reverse complement; GGATCC too. Use an asymmetric one: AAACCC (revcomp GGGTTT).
  const sd = { sequence: 'AAACCCTTTTGGGTTTAAAA', circular: false }
  const seqHits = (q: string, strand?: 'both' | 'forward' | 'reverse') =>
    computeMatches(sd, q, { strand }).filter((m) => m.kind === 'sequence')

  it('both strands by default, one strand each when chosen', () => {
    expect(seqHits('AAACCC').map((m) => [m.start, !!m.bottomStrand])).toEqual([[0, false], [10, true]])
    expect(seqHits('AAACCC', 'forward').map((m) => m.start)).toEqual([0])
    expect(seqHits('AAACCC', 'reverse').map((m) => m.start)).toEqual([10])
  })

  it('layer indices number exactly the sequence hits shown, in order', () => {
    expect(seqHits('AAACCC').map((m) => m.layerIndex)).toEqual([0, 1])
    expect(seqHits('AAACCC', 'reverse').map((m) => m.layerIndex)).toEqual([0])
  })

  it('reads IUPAC codes in a DNA-looking query (measured case GARTTC)', () => {
    const s2 = { sequence: 'TTTTGAATTCTTTTGACTTCTTTT', circular: false }
    const hits = (q: string) => computeMatches(s2, q, { strand: 'forward' }).filter((m) => m.kind === 'sequence').map((m) => m.start)
    expect(hits('GARTTC')).toEqual([4])
    expect(hits('GAYTTC')).toEqual([14])
    expect(hits('GAATTC')).toEqual([4]) // a plain query is unchanged
  })

  it('does not read a short name as DNA ("KanR" is IUPAC-spellable)', () => {
    const s3 = { sequence: 'GAAGTACGTAAGGACTAAG'.repeat(4), features: { f: { name: 'KanR', start: 0, end: 5 } } }
    const m = computeMatches(s3, 'KanR')
    expect(m.filter((x) => x.kind === 'sequence')).toHaveLength(0)
    expect(m.filter((x) => x.kind === 'annotation').map((x) => x.label)).toEqual(['KanR'])
  })

  it('keeps a literal N run findable', () => {
    const s4 = { sequence: 'AAAAGANNTCAAAA', circular: false }
    expect(computeMatches(s4, 'GANNTC', { strand: 'forward' }).filter((m) => m.kind === 'sequence').map((m) => m.start)).toEqual([4])
  })

  it('finds an annotation by its qualifier text and says where', () => {
    const s5 = { sequence: 'A'.repeat(50), features: [{ name: 'bla', start: 3, end: 20, notes: { product: ['beta-lactamase'], note: ['confers ampicillin resistance'] } }] }
    const m = computeMatches(s5, 'ampicillin').filter((x) => x.kind === 'annotation')
    expect(m).toHaveLength(1)
    expect(m[0]).toMatchObject({ label: 'bla', matchedIn: 'note', start: 3, end: 20 })
    // a hit on the name reports no qualifier
    expect(computeMatches(s5, 'bla').find((x) => x.kind === 'annotation')?.matchedIn).toBeUndefined()
  })
})

describe('firstMatchFrom (issue #164)', () => {
  const ms = [{ start: 10 }, { start: 500 }, { start: 90000 }, { start: 120000 }]
  it('lands on the first hit at or after the caret', () => {
    expect(firstMatchFrom(ms, 100000)).toBe(3)
    expect(firstMatchFrom(ms, 500)).toBe(1)
  })
  it('wraps to the first hit past the last one', () => {
    expect(firstMatchFrom(ms, 130000)).toBe(0)
  })
  it('starts at the top without a caret or without hits', () => {
    expect(firstMatchFrom(ms, -1)).toBe(0)
    expect(firstMatchFrom([], 50)).toBe(0)
  })
})

describe('an open search after the document changed (whole-app review 22.11.2026)', () => {
  it('the hits are found where the bases are NOW, and "next" goes to the first hit behind the edit', () => {
    const before = 'AAAAGAATTCAAAAAAAAAAGAATTCAAAAAAAAAAGAATTCAAAA'
    const hitsBefore = computeMatches({ sequence: before, circular: false }, 'GAATTC', { strand: 'forward' })
    expect(hitsBefore.map((m) => m.start)).toEqual([4, 20, 36])
    // five bases typed at position 12: the second and third hit move, the list from before the edit is stale
    const after = before.slice(0, 12) + 'CCCCC' + before.slice(12)
    const hitsAfter = computeMatches({ sequence: after, circular: false }, 'GAATTC', { strand: 'forward' })
    expect(hitsAfter.map((m) => m.start)).toEqual([4, 25, 41])
    // the caret stands behind the typed bases (17): current = the hit before it, next = the hit at 25
    const idx = matchIndexAfterEdit(hitsAfter, 17)
    expect(idx).toBe(0)
    expect(hitsAfter[(idx + 1) % hitsAfter.length].start).toBe(25)
  })

  it('a destroyed hit is gone from the list; no hits and a caret behind the last hit are handled', () => {
    const cut = 'AAAAGAATTCAAAAAAAAAAGATTCAAAAAAAAAAGAATTCAAAA' // one base of the second hit deleted
    const hits = computeMatches({ sequence: cut, circular: false }, 'GAATTC', { strand: 'forward' })
    expect(hits).toHaveLength(2)
    expect(matchIndexAfterEdit([], 10)).toBe(0)
    expect(matchIndexAfterEdit(hits, 1000)).toBe(1) // behind the last: next wraps to the first
    expect(matchIndexAfterEdit(hits, -1)).toBe(1)
  })

  it('the find bar subscribes to the document and makes its list again', () => {
    const src = readFileSync(new URL('./FindPopup.tsx', import.meta.url), 'utf8')
    expect(src).toMatch(/useOveSelector\(\(root\) => root\.VectorEditor\?\.\[editorName\]\?\.sequenceData\?\.sequence/)
    expect(src).toMatch(/setIdx\(matchIndexAfterEdit\(ms, searchOrigin\(editorName\)\)\)/)
  })
})

// Whole-app review packet 3 (seqview-and-editor-03/04): a DNA-looking query with U and an IUPAC
// code was expanded with every U dropped (sequence-utils has no U in its ambiguity table), so
// UGUANAUA searched GA[ACGT]AA and reported 8-base ranges that do not match the query.
describe('IUPAC query containing U', () => {
  const CODES: Record<string, string> = { A: 'A', C: 'C', G: 'G', T: 'T', U: 'T', R: 'AG', Y: 'CT', S: 'CG', W: 'AT', K: 'GT', M: 'AC', B: 'CGT', D: 'AGT', H: 'ACT', V: 'ACG', N: 'ACGT' }
  const fits = (bases: string, q: string) => bases.length === q.length && q.split('').every((c, i) => CODES[c.toUpperCase()].includes(bases[i]))
  const seq = 'CCCCC' + 'TGTACATA' + 'CCCCC' + 'GAGAACCCCCCCC' + 'GATAAGGGGGGGG' + 'CCCCCATGAAACCCCCC' + 'AGCTTCCC'
  for (const [q, site] of [['UGUANAUA', 5], ['AUGNNNCCC', 49]] as const) {
    it(`reads U as T: ${q} finds exactly its site at ${site}`, () => {
      const hits = computeMatches({ sequence: seq, circular: false }, q, { strand: 'forward' }).filter((m) => m.kind === 'sequence')
      expect(hits.filter((h) => !fits(seq.slice(h.start, h.end + 1), q))).toEqual([])
      expect(hits.map((h) => h.start)).toEqual([site])
    })
  }
})
