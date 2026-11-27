// issue #54 — detect primers that became a fragment of their oligo (e.g. after a feature swap truncated
// them). Covers: complete primer left alone, truncated fragment flagged, reverse strand, circular
// wrap, and a primer unrelated to the table left untouched.
import { describe, it, expect } from 'vitest'
import { collectAnnotations, findIncompletePrimers, primerSequence, type PrimerLike } from './incompletePrimers'
import type { Oligo } from './oligoMatch'

//               0         1         2         3
//               0123456789012345678901234567890123456789
const CONSTRUCT = 'AAACGTGACCTTGGAACCTTAGGCATGCATTTTTGGGCCC'
const RC = (s: string) => s.split('').reverse().map((b) => ({ A: 'T', T: 'A', G: 'C', C: 'G' }[b])).join('')

// A full oligo that sits at index 6: GACCTTGGAACCTTAGG (17bp)
const OLIGO_FWD = 'GACCTTGGAACCTTAGG'
const oligos: Oligo[] = [
  { name: 'oFULL', sequence: OLIGO_FWD },
  { name: 'oREV', sequence: RC('CATGCATTTTTGGG') }, // a reverse oligo, 5'->3'
]

describe('primerSequence — reads the primer 5\'→3\' on its own strand', () => {
  it('forward primer', () => {
    expect(primerSequence(CONSTRUCT, false, { id: 'p', start: 6, end: 22, forward: true })).toBe(OLIGO_FWD)
  })
  it('reverse primer returns the reverse complement', () => {
    const p: PrimerLike = { id: 'p', start: 6, end: 22, forward: false }
    expect(primerSequence(CONSTRUCT, false, p)).toBe(RC(OLIGO_FWD))
  })
  it('origin-spanning primer on a circular construct', () => {
    const wrap = CONSTRUCT.slice(-4) + CONSTRUCT.slice(0, 5) // last 4 + first 5
    expect(primerSequence(CONSTRUCT, true, { id: 'p', start: CONSTRUCT.length - 4, end: 4, forward: true })).toBe(wrap)
  })
})

describe('findIncompletePrimers', () => {
  it('leaves a complete primer alone', () => {
    const primers: PrimerLike[] = [{ id: 'p1', name: 'oFULL', start: 6, end: 22, forward: true }]
    expect(findIncompletePrimers(CONSTRUCT, false, primers, oligos)).toEqual([])
  })

  it('flags a truncated primer (a fragment of its named oligo)', () => {
    // Only the first 10 bases of oFULL remain (index 6..15) — a feature swap ate the tail.
    const primers: PrimerLike[] = [{ id: 'p1', name: 'oFULL', start: 6, end: 15, forward: true }]
    const res = findIncompletePrimers(CONSTRUCT, false, primers, oligos)
    expect(res).toHaveLength(1)
    expect(res[0]).toMatchObject({ id: 'p1', name: 'oFULL', currentLen: 10, oligoLen: 17, oligoName: 'oFULL' })
  })

  // CHANGED 2026-08-03 with the requirement: the fixture now DECLARES itself a primer.
  // Containment without a name match is weak evidence, so it is no longer applied to an annotation
  // of unknown type — a short misc_feature can sit inside a 25-mer by coincidence. Everything the
  // collector takes from the `.primers` bucket carries kind 'primer', so real primers still qualify.
  it('flags a truncated fragment even without a name match (by sequence containment)', () => {
    const primers: PrimerLike[] = [{ id: 'p1', name: 'renamed', start: 6, end: 15, forward: true, kind: 'primer' }]
    const res = findIncompletePrimers(CONSTRUCT, false, primers, oligos)
    expect(res).toHaveLength(1)
    expect(res[0]).toMatchObject({ id: 'p1', oligoName: 'oFULL', currentLen: 10 })
  })

  it('does NOT flag a primer unrelated to any oligo', () => {
    const primers: PrimerLike[] = [{ id: 'p1', name: 'foreign', start: 0, end: 5, forward: true }] // AAACGT — not in any oligo
    expect(findIncompletePrimers(CONSTRUCT, false, primers, oligos)).toEqual([])
  })

  // issue #92 — the flagged primer has to say WHICH bucket it came from, or the removal deletes
  // from `.primers` an annotation that lives among the features and silently does nothing.
  it('carries the bucket through to the result', () => {
    const primers: PrimerLike[] = [{ id: 'p1', name: 'oFULL', start: 6, end: 15, forward: true, bucket: 'features' }]
    expect(findIncompletePrimers(CONSTRUCT, false, primers, oligos)[0].bucket).toBe('features')
  })

  it('handles a reverse-strand truncated primer', () => {
    // oREV full = RC('CATGCATTTTTGGG'); a fragment: reverse primer covering a shorter stretch.
    const full = 'CATGCATTTTTGGG'
    const fragTop = full.slice(0, 8) // 'CATGCATT' — first 8 of the top-strand region at index 23
    const start = CONSTRUCT.indexOf(fragTop)
    const primers: PrimerLike[] = [{ id: 'p1', name: 'oREV', start, end: start + fragTop.length - 1, forward: false }]
    const res = findIncompletePrimers(CONSTRUCT, false, primers, oligos)
    expect(res).toHaveLength(1)
    expect(res[0]).toMatchObject({ id: 'p1', oligoName: 'oREV' })
  })
})

// issue #92 — "Remove incomplete" appeared to work only on primers that Annotate primers had just
// added. Measured cause: it read `sequenceData.primers` only. bio-parsers buckets `primer_bind`
// there, but `PCR_primer` — the type this app writes, the type SeqBuilder writes, and therefore the
// type every primer has after a save/reopen — stays among the FEATURES. So the whole class of
// primers users make themselves was never even considered.
describe('collectAnnotations — both buckets (issue #92)', () => {
  const seqData = {
    primers: { b1: { id: 'b1', name: 'bind', type: 'primer_bind', start: 6, end: 22 } },
    features: {
      f1: { id: 'f1', name: 'my primer', type: 'PCR_primer', start: 6, end: 15 },
      f2: { id: 'f2', name: 'a CDS', type: 'CDS', start: 0, end: 30 },
    },
  }

  it('reads BOTH buckets and tags each entry with its own', () => {
    const all = collectAnnotations(seqData)
    expect(all.map((p) => p.id).sort()).toEqual(['b1', 'f1', 'f2'])
    expect(all.find((p) => p.id === 'f1')?.bucket).toBe('features')
    expect(all.find((p) => p.id === 'b1')?.bucket).toBe('primers')
  })

  it('a truncated PCR_primer among the features IS flagged now', () => {
    const res = findIncompletePrimers(CONSTRUCT, false, collectAnnotations(seqData), oligos)
    expect(res.map((r) => r.id)).toEqual(['f1'])
    expect(res[0].bucket).toBe('features')
  })

  // The CDS is collected but must not be flagged: it shares no name with an oligo, and a project rule
  // (containment) only applies to something that declares itself a primer.
  it('does not flag an unrelated feature that happens to be collected', () => {
    const res = findIncompletePrimers(CONSTRUCT, false, collectAnnotations(seqData), oligos)
    expect(res.some((r) => r.id === 'f2')).toBe(false)
  })

  it('survives a missing or array-shaped bucket', () => {
    expect(collectAnnotations(null)).toEqual([])
    expect(collectAnnotations({ features: [] })).toEqual([])
    expect(
      collectAnnotations({ primers: [{ id: 'x', type: 'primer_bind', start: 1, end: 5 }] }).map((p) => p.id),
    ).toEqual(['x'])
  })
})

// issue #92, second round (2026-08-03: partial primers can be removed by matching the names
// in the oligo table against the feature names). The TYPE WORD is not the question. A primer
// reaches a construct as primer_bind, PCR_primer or a bare misc_feature depending on which program
// wrote the file; what says "this is a truncated oDC112" is the NAME plus the length.
describe('name match beats the type word', () => {
  const truncated = { id: 'm1', name: 'oFULL', start: 6, end: 15, forward: true }

  it('flags a misc_feature named like an oligo', () => {
    const res = findIncompletePrimers(CONSTRUCT, false, [{ ...truncated, type: 'misc_feature', kind: 'feature', bucket: 'features' as const }], oligos)
    expect(res.map((r) => r.oligoName)).toEqual(['oFULL'])
  })

  it('flags it whatever the type word says — even a type nobody would call a primer', () => {
    for (const type of ['misc_feature', 'gene', 'CDS', 'source', '']) {
      const res = findIncompletePrimers(CONSTRUCT, false, [{ ...truncated, type, kind: 'feature' }], oligos)
      expect(res).toHaveLength(1)
    }
  })

  it('matches the name case- and whitespace-insensitively', () => {
    const res = findIncompletePrimers(CONSTRUCT, false, [{ ...truncated, name: '  ofull ', type: 'misc_feature' }], oligos)
    expect(res.map((r) => r.oligoName)).toEqual(['oFULL'])
  })

  it('leaves a COMPLETE misc_feature named like an oligo alone', () => {
    const res = findIncompletePrimers(CONSTRUCT, false, [{ id: 'm2', name: 'oFULL', start: 6, end: 22, forward: true, type: 'misc_feature' }], oligos)
    expect(res).toEqual([])
  })

  // A project rule stays narrow on purpose: bases sitting inside some oligo is weak evidence, and a short
  // misc_feature can do that by coincidence. Without a name match it must declare itself a primer.
  it('does NOT flag an unnamed misc_feature merely contained in an oligo', () => {
    const frag = { id: 'm3', name: 'something else', start: 6, end: 15, forward: true }
    expect(findIncompletePrimers(CONSTRUCT, false, [{ ...frag, type: 'misc_feature' }], oligos)).toEqual([])
    expect(findIncompletePrimers(CONSTRUCT, false, [{ ...frag, type: 'PCR_primer' }], oligos)).toHaveLength(1)
    expect(findIncompletePrimers(CONSTRUCT, false, [{ ...frag, kind: 'primer' }], oligos)).toHaveLength(1)
  })
})
