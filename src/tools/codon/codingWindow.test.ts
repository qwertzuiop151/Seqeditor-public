// The Codon window reads the selection through the CDS annotation (review finding cs2-02, whole-app review stage 2). It took the selected PLUS-strand bases and read them in frame 0: for a CDS on the
// minus strand, or a selection that begins one base inside the CDS, that is a reading frame the gene does not have, and "Replace selection" rewrote the real protein (70 of 123 residues in the
// review's minus-strand case) without a word. The real protein of every check below is translated from the gene's OWN strand and exons, by a short function of this file.
import { describe, expect, it } from 'vitest'
import { revComp } from '../../util/dna'
import { selectedBases, spliceRange } from '../../util/rangeGeometry'
import { translate, AA_TO_CODONS } from './geneticCode'
import { optimizeSequence } from './pipeline'
import { builtinTable } from './codonTables'
import { defaultConstraintSet } from './constraints'
import { codingReadOfSelection, replacementFor, type CodingRead } from './codingWindow'

function mulberry(seed: number) {
  let a = seed >>> 0
  return () => {
    a = (a + 0x6d2b79f5) >>> 0
    let t = a
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}
const AMINO = 'ACDEFGHIKLMNPQRSTVWY'
const randomBases = (n: number, rnd: () => number) => Array.from({ length: n }, () => 'ACGT'[Math.floor(rnd() * 4)]).join('')
function codingDna(aaCount: number, rnd: () => number): string {
  let dna = AA_TO_CODONS.M[0]
  for (let i = 1; i < aaCount; i++) {
    const syn = AA_TO_CODONS[AMINO[Math.floor(rnd() * AMINO.length)]]
    dna += syn[Math.floor(rnd() * syn.length)]
  }
  return dna + AA_TO_CODONS['*'][0]
}

/** The optimizer exactly as the window runs it (Tobacco chloroplast, Max. CAI, no sites to avoid). */
const optimize = (input: string) =>
  optimizeSequence({ sequence: input, isProtein: false, table: builtinTable('chloroplast'), strategy: 'max_cai', seed: null, constraints: defaultConstraintSet('chloroplast'), context: 'chloroplast' })

const rnd = mulberry(44)
const cds = codingDna(122, rnd) // 123 codons with the stop
const flankL = randomBases(40, rnd)
const flankR = randomBases(40, rnd)
const START = flankL.length
const END = START + cds.length - 1
const protein = translate(cds)

type Payload = Parameters<typeof replacementFor>[0]
/** What CodonView does on "Replace selection": read through the frame, optimize, write back. Returns the construct afterwards and what changed in it. */
function replaceLikeTheWindow(construct: string, selection: { start: number; end: number }, features: Record<string, unknown>) {
  const read = codingReadOfSelection(construct, selection, features) as CodingRead
  const payload: Payload = { inputSequence: read.inputSequence, selection, coding: read.coding }
  const result = optimize(read.inputSequence)
  const write = replacementFor(payload, result.optimizedDna)!
  const after = spliceRange(construct, write.start, write.end, write.newSeq)!
  return { read, result, write, after, changedBases: [...construct].filter((c, i) => c.toUpperCase() !== after[i].toUpperCase()).length }
}

describe('a CDS on the minus strand', () => {
  const construct = flankL + revComp(cds) + flankR
  const features = { f1: { id: 'f1', name: 'x', type: 'CDS', start: START, end: END, strand: -1 } }
  const real = (seq: string) => translate(revComp(seq.slice(START, END + 1)).toUpperCase())

  it('is read on its own strand: the optimizer gets the coding sequence, not the plus-strand bases', () => {
    const read = codingReadOfSelection(construct, { start: START, end: END }, features)!
    expect(read.inputSequence).toBe(cds)
    expect(read.coding.frame.forward).toBe(false)
    expect(real(construct)).toBe(protein) // control: the construct does encode the protein on the strand the annotation names
  })

  it('and Replace selection leaves the real protein as it is, changes only inside the CDS, and writes the bases the gene\'s strand needs', () => {
    const r = replaceLikeTheWindow(construct, { start: START, end: END }, features)
    expect(r.changedBases).toBeGreaterThan(20) // the optimizer did change codons: the check is not vacuous
    expect(real(r.after)).toBe(protein)
    expect(r.after.slice(0, START)).toBe(flankL)
    expect(r.after.slice(END + 1)).toBe(flankR)
    // the optimized coding sequence is what is on the gene's strand afterwards
    expect(revComp(r.after.slice(START, END + 1)).toUpperCase()).toBe(r.result.optimizedDna)
    expect(r.write.expected).toBe(selectedBases(construct, { start: r.write.start, end: r.write.end }))
  })

  it('the plus-strand reading of the same selection is a different sequence (what the window used to hand the optimizer)', () => {
    const wrong = translate(construct.slice(START, END + 1))
    expect(wrong).not.toBe(protein)
    expect((wrong.slice(0, -1).match(/\*/g) ?? []).length).toBeGreaterThan(0) // in-frame stops of a frame the gene does not have
  })
})

describe('a selection that begins inside the CDS, not at its start', () => {
  const construct = flankL + cds + flankR
  const features = { f1: { id: 'f1', name: 'x', type: 'CDS', start: START, end: END, strand: 1 } }

  it('one base late: only the whole codons of the CDS are read, the first codon is left as it is', () => {
    const read = codingReadOfSelection(construct, { start: START + 1, end: END }, features)!
    expect(read.inputSequence).toBe(cds.slice(3))
    expect(read.coding.from).toBe(3)
  })

  it('and Replace selection keeps the protein, leaves every base outside the whole codons alone, and ends at the stop', () => {
    const r = replaceLikeTheWindow(construct, { start: START + 1, end: END }, features)
    expect(r.changedBases).toBeGreaterThan(20)
    expect(translate(r.after.slice(START, END + 1))).toBe(protein)
    expect(r.after.slice(0, START + 3)).toBe(construct.slice(0, START + 3)) // flank and the first codon
    expect(r.after.slice(END + 1)).toBe(flankR)
  })

  it('a selection that ends inside a codon stops at the last whole codon', () => {
    const read = codingReadOfSelection(construct, { start: START, end: START + 3 * 40 + 1 }, features)!
    expect(read.inputSequence).toBe(cds.slice(0, 3 * 40))
  })

  it('a selection bigger than the CDS reads only the CDS: the flanks are not codons', () => {
    const read = codingReadOfSelection(construct, { start: 0, end: construct.length - 1 }, features)!
    expect(read.inputSequence).toBe(cds)
    const r = replaceLikeTheWindow(construct, { start: 0, end: construct.length - 1 }, features)
    expect(r.after.slice(0, START)).toBe(flankL)
    expect(r.after.slice(END + 1)).toBe(flankR)
    expect(translate(r.after.slice(START, END + 1))).toBe(protein)
  })

  it('holds no whole codon: nothing to optimize', () => {
    expect(codingReadOfSelection(construct, { start: START + 1, end: START + 4 }, features)!.inputSequence).toBe('') // bases 2..5 of the CDS: no codon is inside
  })
})

describe('two CDS annotations that overlap the selection', () => {
  it('the one the selection covers most is read, not a shorter neighbour that holds the first base of the selection (genes overlap)', () => {
    const construct = flankL + cds + flankR
    const features = {
      neighbour: { id: 'n', name: 'neighbour', type: 'CDS', start: START - 30, end: START + 8, strand: -1 }, // 39 bp, reaches 9 bases into the selected gene, on the other strand
      selected: { id: 's', name: 'selected', type: 'CDS', start: START, end: END, strand: 1 },
    }
    const read = codingReadOfSelection(construct, { start: START, end: END }, features)!
    expect(read.coding.frame.featureName).toBe('selected')
    expect(read.inputSequence).toBe(cds)
  })
})

describe('a CDS with codon_start 2 (a partial CDS)', () => {
  it('begins its first whole codon after the skipped base', () => {
    const body = 'GC' + cds.slice(0, 3 * 30) // one base that belongs to a codon cut off at the start of the annotation, then 30 codons
    const construct = flankL + body + flankR
    const features = { f1: { id: 'f1', name: 'x', type: 'CDS', start: START, end: START + body.length - 1, strand: 1, notes: { codon_start: ['3'] } } }
    const read = codingReadOfSelection(construct, { start: START, end: START + body.length - 1 }, features)!
    expect(read.coding.frame.frameOffset).toBe(2)
    expect(read.inputSequence).toBe(cds.slice(0, 3 * 30))
  })
})

describe('a joined CDS (exons)', () => {
  const rnd2 = mulberry(9)
  const exon1 = codingDna(40, rnd2).slice(0, 120) // 40 codons without the stop
  const intron33 = 'GT' + randomBases(29, rnd2) + 'AG' // a multiple of three: exon 2 stays in the frame of exon 1
  const intron31 = 'GT' + randomBases(27, rnd2) + 'AG' // not a multiple of three: the frame of exon 2 is not the frame of the stretch from start to end
  const exon2 = codingDna(30, rnd2)
  const build = (intronSeq: string) => {
    const construct = flankL + exon1 + intronSeq + exon2 + flankR
    const e1 = { start: START, end: START + exon1.length - 1 }
    const e2 = { start: e1.end + 1 + intronSeq.length, end: e1.end + intronSeq.length + exon2.length }
    return { construct, e1, e2, features: { f1: { id: 'f1', name: 'x', type: 'CDS', start: e1.start, end: e2.end, strand: 1, locations: [e1, e2] } } }
  }
  const splicedProtein = (seq: string, e1: { start: number; end: number }, e2: { start: number; end: number }) => translate((seq.slice(e1.start, e1.end + 1) + seq.slice(e2.start, e2.end + 1)).toUpperCase())

  for (const introns of [intron33, intron31]) {
    it(`reads the exons one after the other and keeps the spliced protein (intron of ${introns.length} nt)`, () => {
      const { construct, e1, e2, features } = build(introns)
      const sel = { start: e1.start, end: e2.end }
      const read = codingReadOfSelection(construct, sel, features)!
      expect(read.inputSequence).toBe(exon1 + exon2)
      const r = replaceLikeTheWindow(construct, sel, features)
      expect(r.changedBases).toBeGreaterThan(10)
      expect(splicedProtein(r.after, e1, e2)).toBe(splicedProtein(construct, e1, e2))
      expect(r.after.slice(e1.end + 1, e2.start)).toBe(introns) // the intron is not touched
      expect(r.after.slice(0, START)).toBe(flankL)
    })
  }
})

describe('without a CDS annotation the selection is the open reading frame, as it always was', () => {
  const construct = flankL + cds + flankR
  const selection = { start: START, end: END }

  it('no annotation, or a gene annotation alone (it may include untranslated bases): no frame is read', () => {
    expect(codingReadOfSelection(construct, selection, {})).toBeNull()
    expect(codingReadOfSelection(construct, selection, undefined)).toBeNull()
    expect(codingReadOfSelection(construct, selection, { g: { id: 'g', name: 'x', type: 'gene', start: START, end: END, strand: -1 } })).toBeNull()
    expect(codingReadOfSelection(construct, selection, { p: { id: 'p', name: 'x', type: 'promoter', start: START, end: END } })).toBeNull()
  })

  it('then the result replaces the selection, and the bases the optimizer read are what the write expects', () => {
    const payload = { inputSequence: cds, selection }
    const result = optimize(cds)
    const write = replacementFor(payload, result.optimizedDna)!
    expect(write).toEqual({ start: START, end: END, newSeq: result.optimizedDna, expected: cds })
  })

  it('and without a selection there is nothing to write', () => {
    expect(replacementFor({ inputSequence: cds, selection: null }, cds)).toBeNull()
  })
})

describe('an optimized result that changes nothing', () => {
  it('writes the selection as it is (the dialog then says that no base changes)', () => {
    const construct = flankL + cds + flankR
    const features = { f1: { id: 'f1', name: 'x', type: 'CDS', start: START, end: END, strand: 1 } }
    const read = codingReadOfSelection(construct, { start: START, end: END }, features)!
    const write = replacementFor({ inputSequence: read.inputSequence, selection: { start: START, end: END }, coding: read.coding }, read.inputSequence)!
    expect(write.newSeq).toBe(cds)
    expect(write.expected).toBe(cds)
    expect([write.start, write.end]).toEqual([START, END])
  })
})
