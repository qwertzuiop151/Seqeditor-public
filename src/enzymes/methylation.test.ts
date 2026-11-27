// The methylation notes are DOMAIN claims shown next to a recommendation the user acts on at the
// bench, so they are pinned: which enzyme gets which kind, and — just as important — that the
// wording never promises more than we know.
import { describe, it, expect } from 'vitest'
import { methylationNote, methylationNotes } from './methylation'
import { LAB_STOCK_CATALOG_NAMES, labStockTubeNames } from './labStockCatalog'

describe('methylationNote', () => {
  it('flags the always-blocked dam enzymes', () => {
    expect(methylationNote('MboI')?.kind).toBe('dam-blocked')
    expect(methylationNote('BclI')?.kind).toBe('dam-blocked')
  })

  it('flags ClaI as CONTEXT-dependent, not as flatly blocked', () => {
    // ClaI's site (ATCGAT) contains no GATC — it is only methylated when the flanking bases make
    // one. Calling it "blocked" would tell the user something untrue about their construct.
    const note = methylationNote('ClaI')
    expect(note?.kind).toBe('dam-context')
    expect(note?.detail).toMatch(/overlaps/i)
    expect(note?.detail).not.toMatch(/will not be cut/i)
  })

  it('flags DpnI as the INVERSE case — it needs methylation', () => {
    const note = methylationNote('DpnI')
    expect(note?.kind).toBe('dam-required')
    expect(note?.detail).toMatch(/PCR product|dam⁻/)
  })

  it('flags the dcm enzymes', () => {
    expect(methylationNote('EcoRII')?.kind).toBe('dcm-blocked')
    expect(methylationNote('SacII')?.kind).toBe('dcm-blocked')
  })

  it('returns null for ordinary enzymes', () => {
    for (const n of ['EcoRI', 'HindIII', 'BamHI', 'NotI', 'BsaI']) expect(methylationNote(n)).toBeNull()
  })

  it('is case-insensitive and tolerates junk input', () => {
    expect(methylationNote('mboi')?.kind).toBe('dam-blocked')
    expect(methylationNote('  DpnI  ')?.kind).toBe('dam-required')
    expect(methylationNote('')).toBeNull()
    expect(methylationNote(undefined as unknown as string)).toBeNull()
  })

  it('never states a certainty it cannot have — every note says what to check or do', () => {
    for (const n of ['MboI', 'BclI', 'ClaI', 'DpnI', 'EcoRII', 'SacII']) {
      const d = methylationNote(n)!.detail
      expect(d).toMatch(/strain|check|flanking|PCR/i)
    }
  })
})

describe('methylationNotes', () => {
  it('reports only the affected enzymes of a combination, in order', () => {
    const notes = methylationNotes(['EcoRI', 'MboI', 'HindIII', 'DpnI'])
    expect(notes.map((n) => n.name)).toEqual(['MboI', 'DpnI'])
  })

  it('returns an empty list when nothing in the combination is affected', () => {
    expect(methylationNotes(['EcoRI', 'HindIII'])).toEqual([])
  })
})

// Whole-app review 22.11.2026 (enzymes-data-and-logic-03): the lab's tube #508 carries two names, Bsu15I and ClaI. The digest planner
// names it Bsu15I (the sheet's first spelling), the lookup knew only ClaI, so the suggested digests showed no caveat for the very tube
// whose ClaI row is flagged.
describe('one tube, one caveat', () => {
  it('Bsu15I carries the dam caveat of ClaI, worded with the name that was asked for', () => {
    const note = methylationNote('Bsu15I')
    expect(note?.kind).toBe('dam-context')
    expect(note?.badge).toBe(methylationNote('ClaI')?.badge)
    expect(note?.detail).toMatch(/^Bsu15I /)
    expect(methylationNotes(['EcoRI', 'Bsu15I']).map((n) => n.name)).toEqual(['Bsu15I'])
  })

  it('every name on a kit tube gets the same kind of note as the other names on it', () => {
    const differing = LAB_STOCK_CATALOG_NAMES.filter((name) =>
      labStockTubeNames(name).some((mate) => methylationNote(mate)?.kind !== methylationNote(name)?.kind),
    )
    expect(differing).toEqual([])
  })

  it('an isoschizomer that is NOT on the same tube inherits nothing', () => {
    // Sau3AI reads GATC like MboI and cuts dam-methylated DNA: the same site is no reason for the same caveat.
    expect(methylationNote('Sau3AI')).toBeNull()
    expect(methylationNote('EcoRI')).toBeNull()
  })
})
