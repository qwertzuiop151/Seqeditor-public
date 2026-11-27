// The settings editor of a Golden Gate system: what Enter does with the name typed in the field "Add placeholder gene from the folders". Whole-app review stage 2: gg-05 (the name was
// matched by its exact upper/lower case, and a gene that is listed already was added a second time), EXTRA-1 (Enter added the commonest CDS whose name merely CONTAINS the typed text,
// not the gene of the name typed in full), ggB-07 (no folder read said "No CDS named ... translates in the folders"). The window itself cannot be mounted in the node test
// environment: this is the part of it that decides, and a source guard that the editor uses it.
import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import type { SearchRecord } from '../../search/librarySearch'
import { synonymousCodons } from '../codon/geneticCode'
import { COUNTER_SELECTION_MARKERS, annotationNameLike, cdsNamesIn, markerFromFolder, resolveTypedGene, withMarker, type CounterSelectionMarker } from './counterSelection'
import { filler } from './syntheticParts'

const PROTEIN = COUNTER_SELECTION_MARKERS[0].protein // a real protein of 101 residues
const cdsBases = 'ATG' + [...PROTEIN.slice(1)].map((aa) => synonymousCodons(aa)[0]).join('') + 'TAA'

/** A plasmid with one annotation of the given name and type that is a clean ORF. */
function plasmid(rel: string, name: string, type = 'CDS', seed = 1): SearchRecord {
  const sequence = filler(200, seed) + cdsBases + filler(200, seed + 1)
  return { folderIdx: 0, folderName: 'kit', rel, displayName: rel, comments: [], circular: true, length: sequence.length, sequence, features: [{ name, type, start: 200, end: 200 + cdsBases.length - 1, strand: 1, qualifiers: {} }] }
}
const named = (name: string): CounterSelectionMarker => ({ name, protein: PROTEIN })

describe('the annotation that a typed name stands for', () => {
  const records = [plasmid('p1.gb', 'amilCP', 'misc_feature'), plasmid('p2.gb', 'spisPink'), plasmid('p3.gb', 'AmilCP', 'misc_feature', 3), plasmid('p4.gb', 'AmilCP', 'misc_feature', 5)]

  it('is found whatever the case, with the spelling the folders use, whatever its type', () => {
    expect(annotationNameLike(records, 'spispink')).toBe('spisPink')
    expect(annotationNameLike(records, ' SPISPINK ')).toBe('spisPink')
    expect(annotationNameLike([records[0]], 'amilcp')).toBe('amilCP') // an annotation that is no CDS
  })

  it('is the exact spelling typed where the folders write it that way, else the spelling that most plasmids use', () => {
    expect(annotationNameLike(records, 'amilCP')).toBe('amilCP') // one plasmid, typed exactly
    expect(annotationNameLike(records, 'amilcp')).toBe('AmilCP') // two plasmids against one
  })

  it('is nothing for a name no annotation has, for a part of a name and for a source', () => {
    expect(annotationNameLike(records, 'amil')).toBeNull()
    expect(annotationNameLike(records, '')).toBeNull()
    expect(annotationNameLike([{ ...records[1], features: [{ name: 'kit', type: 'source', start: 0, end: 10, strand: 1, qualifiers: {} }] }], 'kit')).toBeNull()
  })
})

describe('what Enter adds for the text typed', () => {
  it('is the gene of the system that has this name, in any case: it is listed already and is not added twice', () => {
    const genes = [named('ccdB'), named('sacB')]
    expect(resolveTypedGene('ccdB', genes, [plasmid('p1.gb', 'ccdB')], undefined)).toEqual({ listed: genes[0] })
    expect(resolveTypedGene('CCDB', genes, undefined, undefined)).toEqual({ listed: genes[0] }) // no folder needed for a gene the system keeps
  })

  it('is the annotation whose name is the text typed in full, not the commonest one that contains it (EXTRA-1)', () => {
    // amilCP2 is in three plasmids and is the first suggestion for "amilCP", amilCP in one
    const records = [plasmid('p1.gb', 'amilCP'), plasmid('p2.gb', 'amilCP2', 'CDS', 3), plasmid('p3.gb', 'amilCP2', 'CDS', 5), plasmid('p4.gb', 'amilCP2', 'CDS', 7)]
    const top = cdsNamesIn(records)[0].name
    expect(top).toBe('amilCP2')
    expect(resolveTypedGene('amilCP', [], records, top)).toEqual({ name: 'amilCP' })
    expect(markerFromFolder(records, 'amilCP')?.name).toBe('amilCP')
  })

  it('is the commonest CDS that contains the text where no annotation has exactly this name (the first suggestion, as before)', () => {
    const records = [plasmid('p1.gb', 'amilCP'), plasmid('p2.gb', 'amilCP2', 'CDS', 3), plasmid('p3.gb', 'amilCP2', 'CDS', 5)]
    expect(resolveTypedGene('amil', [], records, 'amilCP2')).toEqual({ name: 'amilCP2' })
  })

  it('reads an annotation that is no CDS by a name in another case, and adds the gene with the name the folders give it (gg-05)', () => {
    const records = [plasmid('p1.gb', 'amilCP', 'misc_feature')]
    const resolved = resolveTypedGene('amilcp', [], records, undefined)
    expect(resolved).toEqual({ name: 'amilCP' })
    expect(markerFromFolder(records, 'name' in resolved ? resolved.name : '')).toEqual({ name: 'amilCP', protein: PROTEIN })
  })

  it('is the text itself where nothing of that name is in the folders or no folder is read, and reads nothing then', () => {
    expect(resolveTypedGene('nothing', [], [plasmid('p1.gb', 'amilCP')], undefined)).toEqual({ name: 'nothing' })
    expect(resolveTypedGene('amilCP', [], undefined, undefined)).toEqual({ name: 'amilCP' })
  })
})

describe('the list of placeholder genes', () => {
  it('takes a gene once, whatever the case of its name, and keeps the order', () => {
    const list = [named('ccdB')]
    expect(withMarker(list, named('ccdB'))).toBe(list)
    expect(withMarker(list, named('CCDB'))).toBe(list)
    expect(withMarker(list, named('sacB')).map((g) => g.name)).toEqual(['ccdB', 'sacB'])
  })
})

describe('the settings editor', () => {
  const view = readFileSync(new URL('./GoldenGateView.tsx', import.meta.url), 'utf8')

  it('adds a gene through withMarker and reads the typed name through resolveTypedGene', () => {
    expect(view).toMatch(/setGenes\(\(g\) => withMarker\(g, marker\)\)/)
    expect(view).toMatch(/resolveTypedGene\(/)
    expect(view).not.toMatch(/suggestions\[0\]\?\.name \?\? geneQuery/)
  })

  it('says that no folder has been read where none has, and names the condition it tested otherwise', () => {
    expect(view).toMatch(/No plasmid folder has been read/)
    expect(view).toMatch(/No CDS named \$\{label\} translates in the folders/)
  })
})
