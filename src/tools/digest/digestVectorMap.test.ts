// Issue #245: Digest window vector map helpers and Variant B layout wiring.
import { describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { activePlasmidIndex, digestMapAnnotations, digestMapHeaderSummary } from './DigestVectorMap'

describe('DigestVectorMap helpers (issue #245)', () => {
  it('clamps active plasmid index safely when the plasmid list changes', () => {
    expect(activePlasmidIndex(0, 3)).toBe(0)
    expect(activePlasmidIndex(2, 3)).toBe(2)
    expect(activePlasmidIndex(4, 2)).toBe(1)
    expect(activePlasmidIndex(-1, 2)).toBe(0)
    expect(activePlasmidIndex(1, 0)).toBe(0)
  })

  it('formats the vector map header summary with enzyme names and cut count', () => {
    expect(digestMapHeaderSummary([], 0)).toBe('No enzymes selected')
    expect(digestMapHeaderSummary(['EcoRI'], 1)).toMatch(/EcoRI.*1 cut$/)
    expect(digestMapHeaderSummary(['EcoRI', 'HindIII'], 3)).toMatch(/EcoRI.*HindIII.*3 cuts$/)
  })

  it('excludes primers (both buckets and oligo-named misc_features), source spans, and tiny micro-notes while keeping plasmid features', () => {
    const anns = digestMapAnnotations(
      {
        sequence: 'A'.repeat(2000),
        features: [
          { id: 's1', name: 'pUC19', type: 'source', start: 0, end: 1999, strand: 1 },
          { id: 'f1', name: 'AmpR', type: 'CDS', start: 100, end: 900, strand: 1 },
          { id: 'f2', name: 'ori', type: 'rep_origin', start: 1000, end: 1580, strand: 1 },
          { id: 'p2', name: 'L4440', type: 'primer_bind', start: 1600, end: 1620, strand: 1 },
          { id: 'p3', name: 'oAB210', type: 'misc_feature', start: 1650, end: 1700, strand: 1 },
          { id: 'm1', name: 'overhang', type: 'misc_feature', start: 1750, end: 1753, strand: 1 },
        ],
        primers: [{ id: 'p1', name: 'oTest01', type: 'primer_bind', start: 120, end: 140, strand: 1 }],
      },
      { features: true, primers: true },
      2000,
    )
    expect(anns.map((a) => a.name)).toEqual(['AmpR', 'ori'])
  })

  it('DigestWorkbenchView wires Variant B with a draggable SplitHandle and full-height DigestVectorMap', () => {
    const src = readFileSync(resolve(__dirname, 'DigestWorkbenchView.tsx'), 'utf8')
    expect(src).toContain("useStoredShare('seqeditor.digest.mapSplit.v1'")
    expect(src).toContain('<SplitHandle')
    expect(src).toContain('<DigestVectorMap')
    expect(src).toContain('onActiveEnzymesChange={onSuggestedEnzymes}')
  })
})
