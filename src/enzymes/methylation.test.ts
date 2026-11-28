// The methylation notes are DOMAIN claims shown next to a recommendation the user acts on at the
// bench, so they are pinned: which enzyme gets which kind, and — just as important — that the
// wording never promises more than we know.
import { describe, it, expect } from 'vitest'
import fs from 'node:fs'
import path from 'node:path'
import { methylationNote, methylationNotes } from './methylation'
import { LAB_STOCK_CATALOG_NAMES, labStockNumber, labStockTubeNames } from './labStockCatalog'

// The manufacturer's table of the kit (one row per tube, source per value). The notes must say what it says.
const TABLE = path.resolve(__dirname, '..', 'fixtures', 'enzymes', 'FastDigest_ThermoFisher_methylation-sensitivity.csv')
const rows = fs
  .readFileSync(TABLE, 'utf8')
  .split(/\r?\n/)
  .filter((l) => l && !l.startsWith('#') && !l.startsWith('tube;'))
  .map((l) => {
    const [tube, names, , dam, dcm] = l.split(';')
    return { tube: Number(tube), names: names.split('/'), dam, dcm }
  })
const expectedKind = (r: (typeof rows)[number]) =>
  r.dam.startsWith('requires') ? 'dam-required'
    : r.dam.includes('in site') ? 'dam-blocked'
      : r.dam.includes('overlapping') ? 'dam-context'
        : r.dcm.includes('blocked') || r.dcm.includes('impaired') ? 'dcm-blocked'
          : null

describe('the notes follow the manufacturer table of the kit', () => {
  it('covers every tube of the kit, once', () => {
    const tubes = new Set(LAB_STOCK_CATALOG_NAMES.map((n) => labStockNumber(n)))
    expect(rows.map((r) => r.tube).sort()).toEqual([...tubes].sort())
  })

  it('every name of every tube gets exactly the kind of note its row states', () => {
    const wrong = rows.flatMap((r) =>
      r.names.filter((n) => isKitName(n)).filter((n) => (methylationNote(n)?.kind ?? null) !== expectedKind(r)).map((n) => `${r.tube} ${n}`),
    )
    expect(wrong).toEqual([])
  })

  it('the corrected entries of 28.11.2026: StuI, ApaI, BspHI, NruI flagged, SacII and other enzymes outside the kit not', () => {
    expect(methylationNote('StuI')?.kind).toBe('dcm-blocked')
    expect(methylationNote('Eco147I')?.kind).toBe('dcm-blocked')
    expect(methylationNote('ApaI')?.kind).toBe('dcm-blocked')
    expect(methylationNote('BspHI')?.kind).toBe('dam-context')
    expect(methylationNote('PagI')?.kind).toBe('dam-context')
    expect(methylationNote('NruI')?.kind).toBe('dam-context')
    for (const n of ['SacII', 'EcoRII', 'MboI', 'TaqI', 'MboII', 'HphI']) expect(methylationNote(n)).toBeNull()
  })
})

function isKitName(n: string): boolean {
  return LAB_STOCK_CATALOG_NAMES.some((k) => k.toLowerCase() === n.toLowerCase())
}

describe('methylationNote', () => {
  it('flags the always-blocked dam enzyme', () => {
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
    expect(methylationNote('Acc65I')?.kind).toBe('dcm-blocked')
    expect(methylationNote('KpnI')).toBeNull() // same site as Acc65I, but Thermo names no Dcm effect for it
  })

  it('returns null for ordinary enzymes', () => {
    for (const n of ['EcoRI', 'HindIII', 'BamHI', 'NotI', 'Bsp143I']) expect(methylationNote(n)).toBeNull()
  })

  it('is case-insensitive and tolerates junk input', () => {
    expect(methylationNote('bcli')?.kind).toBe('dam-blocked')
    expect(methylationNote('  DpnI  ')?.kind).toBe('dam-required')
    expect(methylationNote('')).toBeNull()
    expect(methylationNote(undefined as unknown as string)).toBeNull()
  })

  it('never states a certainty it cannot have — every note says what to check or do', () => {
    for (const n of ['BclI', 'ClaI', 'DpnI', 'StuI', 'ApaI', 'NruI']) {
      const d = methylationNote(n)!.detail
      expect(d).toMatch(/strain|check|flanking|PCR/i)
    }
  })
})

describe('methylationNotes', () => {
  it('reports only the affected enzymes of a combination, in order', () => {
    const notes = methylationNotes(['EcoRI', 'BclI', 'HindIII', 'DpnI'])
    expect(notes.map((n) => n.name)).toEqual(['BclI', 'DpnI'])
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
    // Acc65I and KpnI read the same GGTACC on different tubes; only Acc65I is Dcm-sensitive.
    expect(methylationNote('Acc65I')?.kind).toBe('dcm-blocked')
    expect(methylationNote('KpnI')).toBeNull()
    expect(methylationNote('EcoRI')).toBeNull()
  })
})
