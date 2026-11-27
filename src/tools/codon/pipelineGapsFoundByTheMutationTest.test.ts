// Gaps in the tests of pipeline.ts that the mutation test of the codon core found (stage 2, package 6, follow-up order of 25.11.2026). Each block names the fault that no test noticed (the id of
// dev/whole-app-review/stage2/package6/mutation-test/mutations-codon-core.mjs) and fails against it.
import { describe, expect, it } from 'vitest'
import { optimizeSequence } from './pipeline'
import { builtinTable } from './codonTables'
import { forbiddenMotifConstraint } from './constraints'

const run = (sequence: string, isProtein: boolean) =>
  optimizeSequence({ sequence, isProtein, table: builtinTable('chloroplast'), strategy: 'max_cai', seed: null, constraints: { gc: null, positional: [], maxIterations: 10 }, context: 'chloroplast' })

describe('cod-23: a stop codon and an unknown codon of a DNA input are kept as they are', () => {
  it('a stop codon of the rare kind (TGA) at the end is still TGA in the result: it is not re-spelled as the best stop', () => {
    const r = run('ATGGCTGCTTGA', false)
    expect(r.optimizedDna.endsWith('TGA')).toBe(true)
    expect(run('ATGGCTGCTTAG', false).optimizedDna.endsWith('TAG')).toBe(true)
  })

  it('a codon with an ambiguity code stays as written, the codons around it are optimised', () => {
    const r = run('ATGGNNGCTGCT', false)
    expect(r.optimizedDna.slice(3, 6)).toBe('GNN')
  })
})

describe('cod-24: a protein that ends with * is given the stop TAA', () => {
  it('the output of a protein input with a trailing stop ends with TAA, and a protein without one gets none', () => {
    expect(run('MAA*', true).optimizedDna.endsWith('TAA')).toBe(true)
    expect(run('MAA*', true).optimizedDna).toHaveLength(12)
    expect(run('MAA', true).optimizedDna).toHaveLength(9)
  })
})

describe('cod-25: the fixed codons are the ones that are locked against the repair', () => {
  it('a site that includes the stop codon is removed from the codon before it, the stop stays as it was', () => {
    // Ala (GCT) and the stop TAA: the listed site GCTTAA runs over both; the stop is fixed, so only the Ala codon can be swapped
    const base = { sequence: 'ATGGCTTAA', isProtein: false, table: builtinTable('chloroplast'), strategy: 'max_cai' as const, seed: null, context: 'chloroplast' as const }
    const r = optimizeSequence({ ...base, constraints: { gc: null, positional: [forbiddenMotifConstraint(['GCTTAA'])], maxIterations: 20 } })
    expect(r.optimizedDna.endsWith('TAA')).toBe(true)
    expect(r.optimizedDna).not.toContain('GCTTAA')
    expect(r.unresolved).toEqual([])
  })
})
