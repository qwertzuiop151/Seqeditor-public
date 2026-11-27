// Issues #176/#177: Geneious states every feature name in `/standard_name`, which the parser does not
// use as a name, so 23 of 36 annotations of one real construct opened as "Untitled Feature" and 10 more
// as the note text "Geneious type: promoter". These pin where `/standard_name` ranks.
import { describe, it, expect } from 'vitest'
import { applyStandardNames, standardNameOf, type NamableAnnotation } from './dnasTitleName'

const ann = (name: string | undefined, notes?: Record<string, unknown>): NamableAnnotation => ({ name, notes })
const noLabel = () => false

describe('standardNameOf', () => {
  it('reads the qualifier as a string or as a folded one-element array', () => {
    expect(standardNameOf(ann('', { standard_name: 'repA' }))).toBe('repA')
    expect(standardNameOf(ann('', { standard_name: ['inverted repeat'] }))).toBe('inverted repeat')
  })

  it('treats an empty or missing qualifier as no name', () => {
    expect(standardNameOf(ann('', { standard_name: '' }))).toBeNull()
    expect(standardNameOf(ann('', { standard_name: '  ' }))).toBeNull()
    expect(standardNameOf(ann('', {}))).toBeNull()
    expect(standardNameOf(ann(''))).toBeNull()
  })
})

describe('applyStandardNames', () => {
  it('names an annotation the parser left unnamed', () => {
    const a = ann('Untitled Feature', { standard_name: ['par region'] })
    expect(applyStandardNames([a], noLabel)).toBe(1)
    expect(a.name).toBe('par region')
  })

  it('beats the note the parser fell back to ("Geneious type: promoter" is a type label)', () => {
    const a = ann('Geneious type: promoter', { note: ['Geneious type: promoter'], standard_name: ['BBa_J72163 GlpT Promoter'] })
    expect(applyStandardNames([a], noLabel)).toBe(1)
    expect(a.name).toBe('BBa_J72163 GlpT Promoter')
  })

  it('beats /product, as decided for the CDS "beta-lactamase" / "AmpR"', () => {
    const a = ann('beta-lactamase', { product: ['beta-lactamase'], standard_name: ['AmpR'] })
    expect(applyStandardNames([a], noLabel)).toBe(1)
    expect(a.name).toBe('AmpR')
  })

  it('never overrules what the file names more explicitly: /label, /gene, /ApEinfo_label, /name', () => {
    const viaLabel = ann('KanR', { product: ['KanR'], standard_name: ['kanamycin resistance'] })
    expect(applyStandardNames([viaLabel], () => true)).toBe(0)
    expect(viaLabel.name).toBe('KanR')
    for (const q of ['gene', 'ApEinfo_label', 'name']) {
      const a = ann('lacZ', { [q]: ['lacZ'], standard_name: ['beta-galactosidase alpha'] })
      expect(applyStandardNames([a], noLabel)).toBe(0)
      expect(a.name).toBe('lacZ')
    }
  })

  it('leaves an annotation without the qualifier exactly as it is — nothing is invented', () => {
    const anns = [ann('Untitled Feature', {}), ann('Geneious type: RBS', { note: ['Geneious type: RBS'] })]
    expect(applyStandardNames(anns, noLabel)).toBe(0)
    expect(anns.map((a) => a.name)).toEqual(['Untitled Feature', 'Geneious type: RBS'])
  })

  it('KEEPS the qualifier in the notes — it is what the file says, and saving writes the file back', () => {
    const a = ann('Untitled Feature', { standard_name: ['Tn3 integration site'] })
    applyStandardNames([a], noLabel)
    expect(a.notes?.standard_name).toEqual(['Tn3 integration site'])
  })

  it('counts only real changes (a name that already equals the qualifier is not a rename)', () => {
    const a = ann('mScarlet-I', { product: ['mScarlet-I'], standard_name: ['mScarlet-I'] })
    expect(applyStandardNames([a], noLabel)).toBe(0)
  })
})
