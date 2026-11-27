// Issue #73: a GenBank file downloaded from NCBI arrives named `.seq`, and bio-parsers routes that
// extension to the JBEI XML parser. These pin the content sniff that redirects it, and — the part
// that actually proves the bug is gone — run the real parse path end to end.

import { describe, it, expect } from 'vitest'
import {
  sniffSequenceFormat,
  correctedFileName,
  fileExtension,
  AMBIGUOUS_TEXT_EXTENSIONS,
} from './sniffSequenceFormat'
import { parseSequenceFile } from './parseSequenceFile'

// Shape of an NCBI "Send to → File → GenBank" download, trimmed to two features.
const NCBI_SEQ = `LOCUS       NC_001284               2500 bp    DNA     circular PLN 01-JAN-2020
DEFINITION  Arabidopsis thaliana mitochondrion, complete genome.
ACCESSION   NC_001284
VERSION     NC_001284.2
FEATURES             Location/Qualifiers
     source          1..2500
                     /organism="Arabidopsis thaliana"
     gene            10..60
                     /gene="nad1"
ORIGIN
        1 ${'atgc'.repeat(15)}
       61 ${'ggtt'.repeat(15)}
//
`

const JBEI_SEQ = `<?xml version="1.0" encoding="UTF-8"?>
<seq:seq xmlns:seq="http://jbei.org/sequence">
  <seq:name>pTest</seq:name>
</seq:seq>
`

describe('sniffSequenceFormat', () => {
  it('reads GenBank out of an NCBI .seq download', () => {
    expect(sniffSequenceFormat(NCBI_SEQ)).toBe('genbank')
  })

  it('still recognises a genuine JBEI file', () => {
    expect(sniffSequenceFormat(JBEI_SEQ)).toBe('jbei')
  })

  it('distinguishes other XML from JBEI', () => {
    expect(sniffSequenceFormat('<?xml version="1.0"?><rdf:RDF></rdf:RDF>')).toBe('xml')
  })

  it('reads FASTA past a leading BOM and blank lines', () => {
    expect(sniffSequenceFormat('\uFEFF\n\n>seq1\nACGT\n')).toBe('fasta')
  })

  it('gives up rather than guessing on a bare base dump', () => {
    expect(sniffSequenceFormat('ACGTACGTACGT')).toBe('unknown')
    expect(sniffSequenceFormat('   ')).toBe('unknown')
  })
})

describe('correctedFileName', () => {
  it('re-points an NCBI .seq at the GenBank parser', () => {
    expect(correctedFileName('NC_001284.2.seq', NCBI_SEQ)).toBe('NC_001284.2.gb')
  })

  it('leaves a real JBEI .seq alone', () => {
    expect(correctedFileName('pTest.seq', JBEI_SEQ)).toBeNull()
  })

  it('drops the extension when nothing matches, so bio-parsers uses its own fallbacks', () => {
    expect(correctedFileName('mystery.seq', 'ACGTACGT')).toBe('mystery')
  })

  it('never touches an extension that already identifies the format', () => {
    // A .gb whose content is XML stays a .gb — this layer fixes dispatch, it does not second-guess
    // extensions that work.
    expect(correctedFileName('plasmid.gb', JBEI_SEQ)).toBeNull()
    expect(correctedFileName('reads.fasta', NCBI_SEQ)).toBeNull()
  })

  it('only claims the extensions it actually handles', () => {
    expect([...AMBIGUOUS_TEXT_EXTENSIONS]).toEqual(['seq'])
  })
})

describe('fileExtension', () => {
  it('takes the last extension, lower-cased', () => {
    expect(fileExtension('NC_001284.2.SEQ')).toBe('seq')
    expect(fileExtension('C:/lab/constructs/pDC126f.gb')).toBe('gb')
  })

  it('reports none for a dotless name or a dotfile', () => {
    expect(fileExtension('README')).toBe('')
    expect(fileExtension('.gitignore')).toBe('')
  })
})

describe('parseSequenceFile on the reported file type (#73)', () => {
  it('opens an NCBI GenBank download named .seq instead of failing as invalid JBEI', async () => {
    const parsed = await parseSequenceFile(new File([NCBI_SEQ], 'NC_001284.2.seq'))
    expect(parsed.sequence).toHaveLength(120)
    expect(parsed.circular).toBe(true)
    // The features survived — i.e. it really went through the GenBank parser, not a base salvage.
    const features = (parsed as { features?: unknown[] }).features ?? []
    expect(features.length).toBeGreaterThanOrEqual(2)
  })

  it('opens a FASTA named .seq too', async () => {
    const parsed = await parseSequenceFile(new File(['>s1\nACGTACGTAC\n'], 'reads.seq'))
    expect(parsed.sequence?.toUpperCase()).toBe('ACGTACGTAC')
  })
})
