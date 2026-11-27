// The four corrections of the OVE audit (2026-10-26, .planning/BACKLOG.md "ERGEBNIS OVE-Pruefung"), made in the fork's source
// (vendor/ove/index.es.js). Where a correction is a function of its own, it is extracted from the bundle and RUN; where it is a line
// inside a large method, the line is checked.
import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { appColorFor, APPEARANCE_PALETTE } from '../editor/appearance'
import { movedAnnotationNames, annotationsMovedMessage } from '../io/parseSequenceFile'

const root = resolve(__dirname, '../..')
const js = readFileSync(resolve(root, 'vendor/ove/index.es.js'), 'utf8')

/** A top-level function's source, from `function NAME(` to the closing brace in column 0. */
function extract(name: string): string {
  const start = js.indexOf('function ' + name + '(')
  if (start < 0) throw new Error('the fork carries no ' + name)
  const end = js.indexOf('\n}\n', start)
  return js.slice(start, end + 2)
}
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const load = (name: string): any => new Function(extract(name) + '; return ' + name + ';')()

describe('F2: pasted text', () => {
  const basesOf = load('seqEditorBasesFromPastedText')
  it('a FASTA header is a name, not bases (OVE pasted "sGcnstructAAAA")', () => {
    expect(basesOf('>seq1 GFP construct\nAAAA')).toEqual({ bases: 'AAAA' })
    expect(basesOf('>seq1 GFP construct\r\nAAAA')).toEqual({ bases: 'AAAA' })
  })
  it('white space and numbering are layout', () => {
    expect(basesOf('        1 acgtacgtac gtacgt\n       17 aaaa')).toEqual({ bases: 'acgtacgtacgtacgtaaaa' })
  })
  it('any other character refuses the paste and is named, U included', () => {
    expect(basesOf('ACGT-ACGT*')).toEqual({ rejected: ['-', '*'] })
    expect(basesOf('ACGU')).toEqual({ rejected: ['U'] })
  })
  it('IUPAC codes are bases', () => {
    expect(basesOf('acgtnrykmswbdhv')).toEqual({ bases: 'acgtnrykmswbdhv' })
  })
  it('handlePaste uses it for plain text only (an internal copy brings its annotations as JSON)', () => {
    expect(js).toMatch(/if \(!jsonData && !sequenceData2\.isProtein\) \{\s*const parsed = seqEditorBasesFromPastedText\(seqDataToInsert\.sequence\)/)
  })
})

describe('F3: the annotation dialog keeps the colour', () => {
  it('no longer indexes the colour-map FUNCTION', () => {
    expect(js).not.toMatch(/=\s*getFeatureToColorMap\[/)
  })
  it('recolours only on a type or strand change, with the app colour first', () => {
    expect(js).toMatch(/const lookChanged = !prev\.id \|\| prev\.type !== updatedData\.type \|\| strandOf\(prev\) !== strandOf\(updatedData\);/)
    expect(js).toMatch(/window\.__seqEditorAnnotationColor\(updatedData, annotationTypePlural\)/)
  })
  it('the app colour the bridge answers with', () => {
    expect(appColorFor({ type: 'PCR_primer', strand: -1 }, 'features')).toBe(APPEARANCE_PALETTE.primerReverse)
    expect(appColorFor({ type: 'primer_bind', strand: 1 }, 'primers')).toBe(APPEARANCE_PALETTE.primerForward)
    expect(appColorFor({ type: 'CDS', color: '#000000' }, 'features')).toBe(APPEARANCE_PALETTE.cds)
    expect(appColorFor({ type: 'misc_feature' }, 'features')).toBeUndefined()
  })
  it('main.tsx installs the bridge', () => {
    expect(readFileSync(resolve(root, 'src/main.tsx'), 'utf8')).toMatch(/^installAppearanceColorBridge\(\)/m)
  })
})

describe('F4: annotations outside the sequence are named, not trimmed in silence', () => {
  const outOfRange = load('seqEditorAnnotationsOutOfRange')
  it('finds start or end outside 0..size-1, in every bucket and in joined locations', () => {
    const sd = {
      features: { a: { name: 'inside', start: 0, end: 9 }, b: { name: 'past the end', start: 5, end: 12 }, c: { name: 'joined', start: 1, end: 3, locations: [{ start: 1, end: 2 }, { start: 3, end: 10 }] } },
      primers: [{ name: 'negative', start: -1, end: 4 }],
      parts: {},
    }
    expect(outOfRange(sd, 10)).toEqual(['past the end', 'joined', 'negative'])
  })
  it('a FILE is already moved by the parser: its messages are read on open (2 of 181 GenBank files here)', () => {
    const msgs = ['Invalid feature start: -1 detected for standby site and set to 1', 'something else', 'Invalid feature end:  4475 detected for LB T-DNA repeat and set to 4476']
    expect(movedAnnotationNames(msgs)).toEqual(['standby site', 'LB T-DNA repeat'])
    expect(movedAnnotationNames(undefined)).toEqual([])
    expect(annotationsMovedMessage(['standby site'], 4476)).toBe('1 annotation lay outside the 4,476 bp sequence and was moved into it: standby site.')
    expect(readFileSync(resolve(root, 'src/io/openFile.ts'), 'utf8')).toMatch(/annotationsMovedOnOpen\(sequenceData\)/)
  })
  it('the fork says the same, not "past the end" (a start below 1 is outside too)', () => {
    expect(js).toMatch(/lay outside the \$\{size\.toLocaleString\("en-US"\)\} bp sequence and/)
    expect(js).not.toMatch(/extended past the end of the/)
  })
  it('updateEditor warns before the tidy-up clamps', () => {
    expect(js).toMatch(/if \(sequenceData2 && !justPassingPartialSeqData && !convertAnnotationsFromAAIndices\) seqEditorWarnAnnotationsOutOfRange\(sequenceData2\);/)
  })
})

describe('F5: /codon_start counts from the 5\' end on both strands', () => {
  it('both translation paths shorten a minus-strand translation at its END', () => {
    const calls = js.match(/expandOrContractRangeByLength\(\s*translation,\s*-codonStart,[\s\S]{0,400}?translation\.forward !== false,/g) || []
    expect(calls.length).toBe(2)
    expect(js).not.toMatch(/expandOrContractRangeByLength\(\s*translation,\s*-codonStart,\s*true,/)
  })
  it('the shortening itself: forward moves start, reverse moves end', () => {
    // expandOrContractRangeByLength(range, shiftBy, shiftStart): start -= shiftBy, or end += shiftBy (normalizeRange aside)
    const shift = (r: { start: number; end: number; forward: boolean }, codonStart: number) =>
      r.forward !== false ? { ...r, start: r.start + codonStart } : { ...r, end: r.end - codonStart }
    expect(shift({ start: 10, end: 30, forward: true }, 1)).toMatchObject({ start: 11, end: 30 })
    expect(shift({ start: 10, end: 30, forward: false }, 2)).toMatchObject({ start: 10, end: 28 })
    expect(extract('expandOrContractRangeByLength')).toMatch(/if \(shiftStart\) \{\s*rangeToReturn\.start -= shiftBy;\s*\} else \{\s*rangeToReturn\.end \+= shiftBy;/)
  })
})
