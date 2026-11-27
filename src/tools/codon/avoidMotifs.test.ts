// "Avoid these sites" — resolving user input into motifs, and remembering the list.
import { describe, it, expect } from 'vitest'
import type { Enzyme } from '../../enzymes/enzymeTypes'
import {
  isValidMotif,
  resolveAvoidToken,
  mergeAvoidMotifs,
  labelMap,
  loadAvoidMotifs,
  saveAvoidMotifs,
  AVOID_MOTIFS_KEY,
} from './avoidMotifs'

const enz = (name: string, site: string): Enzyme =>
  ({ name, site, forwardRegex: site, reverseRegex: site, topSnipOffset: 1, bottomSnipOffset: 5 }) as Enzyme

// Real sites: BsaI GGTCTC, BsmBI CGTCTC (both Type IIS, non-palindromic), EcoRI GAATTC (palindromic).
const DB = [enz('BsaI', 'ggtctc'), enz('BsmBI', 'cgtctc'), enz('EcoRI', 'gaattc'), enz('Weird', 'gg')]

describe('isValidMotif', () => {
  it('accepts IUPAC of usable length', () => {
    expect(isValidMotif('GGTCTC')).toBe(true)
    expect(isValidMotif('gaattc')).toBe(true)
    expect(isValidMotif('GGWCC')).toBe(true) // degenerate is fine — the constraint expands IUPAC
  })
  it('rejects too short, non-DNA, and empty', () => {
    expect(isValidMotif('GG')).toBe(false)
    expect(isValidMotif('BsaI')).toBe(false) // has an I but also 's','a' — not IUPAC
    expect(isValidMotif('')).toBe(false)
    expect(isValidMotif('   ')).toBe(false)
  })
})

describe('resolveAvoidToken', () => {
  it('resolves an enzyme NAME to its recognition site, upper-cased and labelled', () => {
    expect(resolveAvoidToken('BsaI', DB)).toEqual({ motif: 'GGTCTC', label: 'BsaI', fromEnzyme: true })
    expect(resolveAvoidToken('bsmbi', DB)).toEqual({ motif: 'CGTCTC', label: 'BsmBI', fromEnzyme: true })
  })
  it('resolves a raw motif when it is not an enzyme name', () => {
    expect(resolveAvoidToken('ggtctc', DB.slice(2))).toEqual({ motif: 'GGTCTC', label: 'GGTCTC', fromEnzyme: false })
  })
  it('returns null for something that is neither — never a chip that matches nothing', () => {
    expect(resolveAvoidToken('NotAnEnzyme', DB)).toBeNull()
    expect(resolveAvoidToken('GG', DB)).toBeNull()
    expect(resolveAvoidToken('', DB)).toBeNull()
    // A database entry whose site is unusably short is rejected too, rather than silently added.
    expect(resolveAvoidToken('Weird', DB)).toBeNull()
  })
})

describe('mergeAvoidMotifs / labelMap', () => {
  it('de-duplicates by motif, keeping the first label', () => {
    const merged = mergeAvoidMotifs([
      { motif: 'GGTCTC', label: 'BsaI', fromEnzyme: true },
      { motif: 'GGTCTC', label: 'Eco31I', fromEnzyme: true }, // isoschizomer, same site
      { motif: 'CGTCTC', label: 'BsmBI', fromEnzyme: true },
    ])
    expect(merged.map((m) => m.label)).toEqual(['BsaI', 'BsmBI'])
  })
  it('maps motif → label for the constraint', () => {
    expect(labelMap([{ motif: 'GGTCTC', label: 'BsaI', fromEnzyme: true }])).toEqual({ GGTCTC: 'BsaI' })
  })
})

describe('persistence', () => {
  const mem = () => {
    const store = new Map<string, string>()
    return {
      getItem: (k: string) => store.get(k) ?? null,
      setItem: (k: string, v: string) => void store.set(k, v),
      raw: store,
    }
  }

  it('round-trips the list', () => {
    const s = mem()
    const list = [{ motif: 'GGTCTC', label: 'BsaI', fromEnzyme: true }]
    saveAvoidMotifs(list, s)
    expect(s.raw.has(AVOID_MOTIFS_KEY)).toBe(true)
    expect(loadAvoidMotifs(s)).toEqual(list)
  })

  it('survives garbage instead of throwing (a broken preference must not break the tool)', () => {
    const s = mem()
    s.setItem(AVOID_MOTIFS_KEY, '{not json')
    expect(loadAvoidMotifs(s)).toEqual([])
    s.setItem(AVOID_MOTIFS_KEY, JSON.stringify([{ motif: 'GG' }, { label: 'x' }, 42]))
    expect(loadAvoidMotifs(s)).toEqual([]) // each entry is validated, not trusted
  })

  it('returns an empty list when nothing is stored', () => {
    expect(loadAvoidMotifs(mem())).toEqual([])
    expect(loadAvoidMotifs(undefined)).toEqual([])
  })
})
