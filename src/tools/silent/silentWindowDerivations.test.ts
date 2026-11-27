// What the Silent mutations window works out from what it holds (silentWindowDerivations.ts): the frame in force, the search window, the usable enzymes and their groups, the names the map marks, the
// rows with the sites that have none, the marks on the sequence view, the caption over it, and whether the protein stays the same. They sat inside the window, which cannot be imported by a test
// (its module graph reaches the OVE store); the names the map marks are tested in silentMapEnzymes.test.ts. The expectations are worked out by hand or by a brute force over the synonymous codons, not by the code under test.
import { describe, expect, it } from 'vitest'
import { AA_TO_CODONS, CODON_TO_AA } from '../codon/geneticCode'
import type { CodingFrame } from '../../util/readingFrame'
import { applyProposals, removalsOfMotif, type SilentProposal } from './silentMutation'
import {
  absentMotifsOf,
  annotatedFrameOf,
  changeTextOf,
  enzymeGroupsOf,
  enzymesUsableHere,
  frameInForce,
  mapCaptionOf,
  previewMarksOf,
  proteinStaysTheSame,
  searchableOf,
  searchWindowOf,
  selectionNarrowsTheSearch,
  silentRows,
  type EnzymeSiteDef,
} from './silentWindowDerivations'

/** A frame over the plus-strand range start..end (0-based inclusive), `length` bases of it coding. */
const frame = (over: Partial<CodingFrame> = {}): CodingFrame => ({ id: 'f', featureName: 'x', featureType: 'CDS', start: 0, end: 11, forward: true, frameOffset: 0, length: 12, ...over })

/** Every sequence the synonymous codons of `seq` make, by brute force. */
function synonymousVariants(seq: string): string[] {
  const codons = seq.match(/.{3}/g)!
  return codons.reduce<string[]>((acc, codon) => acc.flatMap((prefix) => AA_TO_CODONS[CODON_TO_AA[codon]].map((c) => prefix + c)), [''])
}

describe('the frame in force', () => {
  const a = frame({ id: 'a' })
  const b = frame({ id: 'b', featureName: 'y' })

  it('is the annotation that was picked, and never one beyond the last', () => {
    expect(annotatedFrameOf([a, b], 0)).toBe(a)
    expect(annotatedFrameOf([a, b], 1)).toBe(b)
    expect(annotatedFrameOf([a, b], 5)).toBe(b)
    expect(annotatedFrameOf([a], 3)).toBe(a)
  })

  it('is the annotated frame itself until the user chooses another offset, then its variant at that offset', () => {
    expect(frameInForce(a, null)).toBe(a)
    for (const o of [0, 1, 2]) expect(frameInForce(a, o)).toEqual({ ...a, id: `a+${o}`, frameOffset: o })
  })
})

describe('the search window and what is searched in it', () => {
  // the coding region is the plus-strand range 10..39 of a 60 bp construct
  const forward = frame({ start: 10, end: 39, length: 30 })
  const reverse = frame({ start: 10, end: 39, length: 30, forward: false })
  const CODING = 'ATGGCTAAAGGTTCTGAATTCGGATCCCTGCAGTAA' // 36 bases: only its length and letters matter here

  it('a selection of the whole region is the whole coding sequence, and then it narrows nothing', () => {
    const w = searchWindowOf(forward, { start: 10, end: 39 }, 60)
    expect(w).toEqual({ from: 0, to: 29 })
    expect(selectionNarrowsTheSearch(w, 30)).toBe(false)
  })

  it('a selection inside it is the stretch of the coding sequence it covers: counted from the start of a forward gene, from the end of a reverse one', () => {
    const f = searchWindowOf(forward, { start: 20, end: 29 }, 60)
    expect(f).toEqual({ from: 10, to: 19 })
    expect(selectionNarrowsTheSearch(f, 30)).toBe(true)
    const r = searchWindowOf(reverse, { start: 10, end: 19 }, 60)
    expect(r).toEqual({ from: 20, to: 29 }) // the first bases of the plus strand are the last of the coding strand
    expect(selectionNarrowsTheSearch(r, 30)).toBe(true)
  })

  it('the search is narrowed as soon as one codon of the region at either end is left out', () => {
    expect(selectionNarrowsTheSearch({ from: 1, to: 29 }, 30)).toBe(true)
    expect(selectionNarrowsTheSearch({ from: 0, to: 28 }, 30)).toBe(true)
    expect(selectionNarrowsTheSearch({ from: 0, to: 29 }, 30)).toBe(false)
  })

  it('a frame offset moves the window with it: the bases skipped at the start are not coding', () => {
    expect(searchWindowOf(frame({ start: 10, end: 39, length: 30, frameOffset: 1 }), { start: 10, end: 39 }, 60)).toEqual({ from: 0, to: 28 })
  })

  it('a selection that shares no base with the coding region searches nothing: the window is empty, never the whole gene', () => {
    // a joined CDS: exons 10..19 and 30..39, an intron between; the selection lies in the intron
    const joined = frame({ start: 10, end: 39, length: 20, segments: [{ start: 10, end: 19 }, { start: 30, end: 39 }] })
    const w = searchWindowOf(joined, { start: 20, end: 29 }, 60)
    expect(w).toEqual({ from: Infinity, to: -Infinity })
    expect(searchableOf('ATGGCTAAAGGTTCTGAATT', w)).toBe('')
    expect(selectionNarrowsTheSearch(w, 20)).toBe(true)
  })

  it('what is searched is the coding sequence between the ends of the window, both included', () => {
    expect(searchableOf(CODING, { from: 3, to: 8 })).toBe('GCTAAA')
    expect(searchableOf(CODING, { from: 0, to: CODING.length - 1 })).toBe(CODING)
  })
})

describe('the enzymes usable here', () => {
  const defs: EnzymeSiteDef[] = [
    { name: 'EcoRI', site: 'GAATTC' },
    { name: 'BamHI', site: 'GGATCC' },
    { name: 'PstI', site: 'CTGCAG' },
    { name: 'NoSite' }, // an entry of the database without a recognition site is never offered
  ]
  const whole = (seq: string) => ({ from: 0, to: seq.length - 1 })

  it('removing: the enzymes whose site is in the searched stretch', () => {
    const seq = 'ATGGAATTCTAA' // M E F stop: EcoRI at 3..8
    const found = enzymesUsableHere('remove', seq, { offset: 0, sequence: seq }, whole(seq), defs)
    expect([...found!]).toEqual(['ecori'])
  })

  it('removing: a site that only the other strand reads counts (a recognition site is double stranded)', () => {
    const seq = 'ATGAGACCCTAA' // GAGACC is the reverse complement of GGTCTC
    const found = enzymesUsableHere('remove', seq, { offset: 0, sequence: seq }, whole(seq), [{ name: 'BsaI', site: 'GGTCTC' }])
    expect([...found!]).toEqual(['bsai'])
  })

  it('introducing: the enzymes whose site some synonymous rewrite creates (brute force over the codons), not those that none does', () => {
    // a site that is there already is not introduced again; all the sites here are their own reverse complement, so one strand is enough
    const createdSomewhere = (seq: string, site: string) =>
      synonymousVariants(seq).some((v) => {
        for (let at = 0; at + site.length <= v.length; at++) if (v.startsWith(site, at) && !seq.startsWith(site, at)) return true
        return false
      })
    for (const seq of ['GGTTCT', 'GGTTCTGAATTT', 'ATGTGG', 'CTGCAGCTG']) {
      const expected = defs.filter((d) => d.site && createdSomewhere(seq, d.site)).map((d) => d.name.toLowerCase())
      const found = enzymesUsableHere('introduce', seq, { offset: 0, sequence: seq }, whole(seq), defs)
      expect([...found!].sort(), seq).toEqual(expected.sort())
    }
    // the cases the loop is about: Gly Ser can become GGATCC, Met Trp can become nothing (one codon each)
    expect([...enzymesUsableHere('introduce', 'GGTTCT', { offset: 0, sequence: 'GGTTCT' }, whole('GGTTCT'), defs)!]).toEqual(['bamhi'])
    expect([...enzymesUsableHere('introduce', 'ATGTGG', { offset: 0, sequence: 'ATGTGG' }, whole('ATGTGG'), defs)!]).toEqual([])
  })

  it('adjusting the GC has no enzymes at all', () => {
    expect(enzymesUsableHere('gc', 'ATGGAATTCTAA', { offset: 0, sequence: 'ATGGAATTCTAA' }, { from: 0, to: 11 }, defs)).toBeUndefined()
  })

  it('the usable enzymes are grouped as interchangeable sets, by the shared rule (site and both snip offsets): the members stay named', () => {
    const iso: EnzymeSiteDef[] = [
      { name: 'BamHI', site: 'GGATCC', topSnipOffset: 1, bottomSnipOffset: 5 },
      { name: 'BstI', site: 'GGATCC', topSnipOffset: 1, bottomSnipOffset: 5 },
      { name: 'BglII', site: 'AGATCT', topSnipOffset: 1, bottomSnipOffset: 5 },
      { name: 'EcoRI', site: 'GAATTC', topSnipOffset: 1, bottomSnipOffset: 5 },
    ]
    const groups = enzymeGroupsOf(new Set(['bamhi', 'bsti', 'bglii']), iso)
    expect(groups.map((g) => [...g.members].sort())).toEqual(expect.arrayContaining([['BamHI', 'BstI'], ['BglII']]))
    expect(groups).toHaveLength(2) // EcoRI is not usable here, so it is no group
    expect(groups.every((g) => g.members.includes(g.name))).toBe(true) // the name shown is one of the members
    expect(enzymeGroupsOf(new Set(), iso)).toEqual([])
  })
})

describe('the motifs of a removal that are not in the searched stretch', () => {
  const motifs = [{ motif: 'GAATTC', label: 'EcoRI' }, { motif: 'GGATCC', label: 'BamHI' }, { motif: 'GGTCTC', label: 'BsaI' }]

  it('are named: no occurrence on either strand', () => {
    expect(absentMotifsOf('remove', motifs, 'ATGGAATTCTAA').map((m) => m.label)).toEqual(['BamHI', 'BsaI'])
    expect(absentMotifsOf('remove', motifs, 'ATGAGACCCTAA').map((m) => m.label)).toEqual(['EcoRI', 'BamHI']) // GAGACC is GGTCTC on the other strand
  })

  it('nothing is said for the other goals', () => {
    expect(absentMotifsOf('introduce', motifs, 'ATGGAATTCTAA')).toEqual([])
    expect(absentMotifsOf('gc', motifs, 'ATGGAATTCTAA')).toEqual([])
  })

  it('a window with nothing in it holds no motif at all', () => {
    expect(absentMotifsOf('remove', motifs, '')).toHaveLength(3)
  })
})

describe('the rows of the table and the sites that have none', () => {
  // CAT GAC CAC GTT = H D H V. ACGT lies at 7..10 across CAC and GTT; CATG, the other listed motif, at 0..3. Of the synonymous rewrites only CAC to CAT breaks ACGT, and that puts CATG at 6..9.
  const CODING = 'CATGACCACGTT'
  const region = { offset: 0, sequence: CODING }
  const window = { from: 0, to: 11 }
  const fwd = frame({ start: 0, end: 11, length: 12 })
  const rev = frame({ start: 0, end: 11, length: 12, forward: false })
  const acgt = { motif: 'ACGT', label: 'AcgtEnzyme' }
  const catg = { motif: 'CATG', label: 'NlaIII' }

  it('a site that only a rewrite creating another listed site would remove has no row and is named, with its place on the plus strand counted from 1', () => {
    const r = silentRows({ goal: 'remove', motifs: [acgt, catg], region, gcPlan: null, window, frame: fwd, seqLen: 12 })
    expect(r.blockedSites).toEqual([{ motif: 'ACGT', label: 'AcgtEnzyme', from: 8, to: 11 }])
    expect(r.rows.map((x) => x.motifLabel).every((l) => l === 'NlaIII')).toBe(true)
    expect(r.rows.length).toBeGreaterThan(0)
  })

  it('listed alone, the same site has its row and nothing is blocked (control)', () => {
    const r = silentRows({ goal: 'remove', motifs: [acgt], region, gcPlan: null, window, frame: fwd, seqLen: 12 })
    expect(r.blockedSites).toEqual([])
    expect(r.rows).toHaveLength(1)
    expect(r.rows[0].motifLabel).toBe('AcgtEnzyme')
    expect(applyProposals(region, [r.rows[0].proposal])).toBe('CATGACCATGTT') // CAC to CAT: the bases the row says
  })

  it('on a reverse gene the place of a blocked site is mirrored: the coding strand runs against the plus strand', () => {
    // the construct is the reverse complement of the coding sequence; coding indices 7..10 are plus positions 1..4, so 2..5 counted from 1
    const r = silentRows({ goal: 'remove', motifs: [acgt, catg], region, gcPlan: null, window, frame: rev, seqLen: 12 })
    expect(r.blockedSites).toEqual([{ motif: 'ACGT', label: 'AcgtEnzyme', from: 2, to: 5 }])
  })

  it('the rows are ordered by the number of base changes first, then by place: the cheaper site is listed first although it lies further on', () => {
    // GTC GGA ATT CTT GAT CCG: GGATCC is made at 11..16 by one base (CTT to CTG) and at 4..9 by two (GGA to GGG and ATT to ATC), worked out by hand
    const seq = 'GTCGGAATTCTTGATCCG'
    const r = silentRows({ goal: 'introduce', motifs: [{ motif: 'GGATCC', label: 'BamHI' }], region: { offset: 0, sequence: seq }, gcPlan: null, window: { from: 0, to: 17 }, frame: frame({ start: 0, end: 17, length: 18 }), seqLen: 18 })
    expect(r.rows.map((x) => [x.proposal.siteStart, x.proposal.changedBases])).toEqual([[11, 1], [4, 2]])
  })

  it('the sites that have no row are ordered by their place on the plus strand, not by the order of the motifs that were listed', () => {
    // two blocked sites, each in a region of its own: TTTC at 0..3 (blocked by TTCC) and GATA at 15..18 (blocked by ATTG); the later one belongs to the motif listed first
    const coding = 'TTTCCGGTAGCT' + 'ATTGATAATAAT'
    const motifs = [{ motif: 'GATA', label: 'M1' }, { motif: 'ATTG', label: 'B1' }, { motif: 'TTTC', label: 'M2' }, { motif: 'TTCC', label: 'B2' }]
    const r = silentRows({ goal: 'remove', motifs, region: { offset: 0, sequence: coding }, gcPlan: null, window: { from: 0, to: 23 }, frame: frame({ start: 0, end: 23, length: 24 }), seqLen: 24 })
    expect(r.blockedSites).toEqual([
      { motif: 'TTTC', label: 'M2', from: 1, to: 4 },
      { motif: 'GATA', label: 'M1', from: 16, to: 19 },
    ])
  })

  it('an introduction lists at most 50 places for one motif', () => {
    const seq = 'GGTTCT'.repeat(60) // GGATCC can be made at every repeat
    const r = silentRows({ goal: 'introduce', motifs: [{ motif: 'GGATCC', label: 'BamHI' }], region: { offset: 0, sequence: seq }, gcPlan: null, window: { from: 0, to: seq.length - 1 }, frame: frame({ start: 0, end: seq.length - 1, length: seq.length }), seqLen: seq.length })
    expect(r.rows).toHaveLength(50)
  })

  it('a blocked site that runs from one exon into the next is not named either: it is no site of the construct', () => {
    // the ACGT of CAT GAC CAC GTT (7..10) is cut between its 3rd and 4th base by an intron of 5 bases; CATG, at 0..3, is whole
    const joined = frame({ start: 0, end: 16, length: 12, segments: [{ start: 0, end: 8 }, { start: 14, end: 16 }] })
    const r = silentRows({ goal: 'remove', motifs: [acgt, catg], region, gcPlan: null, window, frame: joined, seqLen: 17 })
    expect(r.blockedSites).toEqual([])
    expect(r.rows.length).toBeGreaterThan(0) // the other motif has its row
  })

  it('introducing: every row makes the site (brute force: its codons are synonymous and the motif stands in the result)', () => {
    const seq = 'GGTTCT' // Gly Ser: GGATCC is one synonymous rewrite away
    const r = silentRows({ goal: 'introduce', motifs: [{ motif: 'GGATCC', label: 'BamHI' }], region: { offset: 0, sequence: seq }, gcPlan: null, window: { from: 0, to: 5 }, frame: frame({ start: 0, end: 5, length: 6 }), seqLen: 6 })
    expect(r.blockedSites).toEqual([])
    expect(r.rows.length).toBeGreaterThan(0)
    for (const row of r.rows) expect(applyProposals({ offset: 0, sequence: seq }, [row.proposal])).toContain('GGATCC')
  })

  it('the GC goal lists the proposals of its plan under the label GC, whatever motifs are listed, and blocks nothing', () => {
    const proposal = removalsOfMotif(region, 'ACGT').proposals[0]
    const r = silentRows({ goal: 'gc', motifs: [acgt, catg], region, gcPlan: { proposals: [proposal] }, window, frame: fwd, seqLen: 12 })
    expect(r).toEqual({ rows: [{ proposal, motifLabel: 'GC' }], blockedSites: [] })
    expect(silentRows({ goal: 'gc', motifs: [], region, gcPlan: null, window, frame: fwd, seqLen: 12 })).toEqual({ rows: [], blockedSites: [] })
  })

  it('a site that runs from one exon into the next is no site of the construct: it has no row, where the same coding sequence in one piece has one', () => {
    // coding ATGGAA + TTCTAA: GAATTC at 3..8 across the join. In the construct an intron of 12 bases lies between the exons, so its bases are not next to each other there.
    const coding = 'ATGGAATTCTAA'
    const joined = frame({ start: 0, end: 23, length: 12, segments: [{ start: 0, end: 5 }, { start: 18, end: 23 }] })
    const args = { goal: 'remove' as const, motifs: [{ motif: 'GAATTC', label: 'EcoRI' }], region: { offset: 0, sequence: coding }, gcPlan: null, window: { from: 0, to: 11 } }
    expect(silentRows({ ...args, frame: joined, seqLen: 24 })).toEqual({ rows: [], blockedSites: [] })
    expect(silentRows({ ...args, frame: frame({ start: 0, end: 11, length: 12 }), seqLen: 12 }).rows.length).toBeGreaterThan(0)
  })
})

describe('the marks on the sequence view', () => {
  const CODING = 'CATGACCACGTT'
  const region = { offset: 0, sequence: CODING }
  const fwd = frame({ start: 0, end: 11, length: 12 })
  const rev = frame({ start: 0, end: 11, length: 12, forward: false })
  const rowsOf = (f: CodingFrame) => silentRows({ goal: 'remove', motifs: [{ motif: 'ACGT', label: 'AcgtEnzyme' }], region, gcPlan: null, window: { from: 0, to: 11 }, frame: f, seqLen: 12 }).rows
  const BLUE = '#6b8cbe'
  const AMBER = '#d97706'

  it('the site of a removal in blue, named by its motif, and each base that would change in amber, one base wide, named by the change', () => {
    const marks = previewMarksOf(rowsOf(fwd), 'remove', fwd, 12)
    // ACGT at 7..10; the one edit is CAC to CAT, the base at 8 (C to T)
    expect(marks).toEqual([
      { start: 7, end: 10, name: 'AcgtEnzyme', color: BLUE },
      { start: 8, end: 8, name: 'C→T', color: AMBER },
    ])
  })

  it('on a reverse gene the positions are the plus strand\'s and the letters are its complement', () => {
    const marks = previewMarksOf(rowsOf(rev), 'remove', rev, 12)
    // coding 7..10 is plus 4..1, so the stretch runs 1..4 on the plus strand; the base at coding 8 is plus 3, and C to T there is G to A on the plus strand
    expect(marks).toEqual([
      { start: 1, end: 4, name: 'AcgtEnzyme', color: BLUE },
      { start: 3, end: 3, name: 'G→A', color: AMBER },
    ])
  })

  it('adjusting the GC has no site to mark: only the bases', () => {
    const rows = rowsOf(fwd)
    const marks = previewMarksOf(rows, 'gc', fwd, 12)
    expect(marks.every((m) => m.color === AMBER)).toBe(true)
    expect(marks).toHaveLength(rows.reduce((n, r) => n + r.proposal.edits.length, 0))
  })

  it('a site across the origin is one range that begins after it ends, not the stretch between its two ends', () => {
    // a circular construct of 12 bases whose gene begins at 6 and wraps (start > end): coding index i is at plus position (6 + i) mod 12
    const wrapped = frame({ start: 6, end: 5, length: 12 })
    const coding = 'ATGGAATTCTAA' // GAATTC at coding 3..8: plus 9..11 then 0..2
    const rows = silentRows({ goal: 'remove', motifs: [{ motif: 'GAATTC', label: 'EcoRI' }], region: { offset: 0, sequence: coding }, gcPlan: null, window: { from: 0, to: 11 }, frame: wrapped, seqLen: 12 }).rows
    expect(rows).toHaveLength(1)
    const marks = previewMarksOf(rows, 'remove', wrapped, 12)
    expect(marks[0]).toEqual({ start: 9, end: 2, name: 'EcoRI', color: BLUE })
    for (const [i, e] of rows[0].proposal.edits.entries()) expect(marks[1 + i].start).toBe((6 + e.position) % 12)
  })

  it('no rows, no marks', () => {
    expect(previewMarksOf([], 'remove', fwd, 12)).toEqual([])
  })

  it('a base change as the plus strand reads it', () => {
    expect(changeTextOf(fwd, { from: 'C', to: 't' })).toBe('C→T')
    expect(changeTextOf(rev, { from: 'A', to: 'C' })).toBe('T→G')
    expect(changeTextOf(rev, { from: 'N', to: 'G' })).toBe('N→C')
  })
})

describe('the caption over the sequence view', () => {
  const base = { selection: { start: 0, end: 99 }, marks: 0, proposals: 0, picked: 0, marked: 0 }

  it('the range, from 1, with thousands separated', () => {
    expect(mapCaptionOf(base)).toBe('1-100 · no sites marked')
    expect(mapCaptionOf({ ...base, selection: { start: 1999, end: 3499 } })).toBe('2,000-3,500 · no sites marked')
  })

  it('the proposals are counted while something is drawn, in the singular for one', () => {
    expect(mapCaptionOf({ ...base, marks: 3, proposals: 1 })).toBe('1-100 · 1 proposal · no sites marked')
    expect(mapCaptionOf({ ...base, marks: 3, proposals: 2 })).toBe('1-100 · 2 proposals · no sites marked')
    expect(mapCaptionOf({ ...base, marks: 0, proposals: 2 })).toBe('1-100 · no sites marked') // nothing drawn: no count
  })

  it('what is marked: all of it removable when nothing is picked', () => {
    expect(mapCaptionOf({ ...base, marked: 1 })).toBe('1-100 · 1 enzyme with a removable site')
    expect(mapCaptionOf({ ...base, marked: 12 })).toBe('1-100 · 12 enzymes with a removable site')
  })

  it('what is marked: only the picked ones, or the picked ones and the others, in two counts', () => {
    expect(mapCaptionOf({ ...base, picked: 1, marked: 1 })).toBe('1-100 · 1 selected enzyme')
    expect(mapCaptionOf({ ...base, picked: 2, marked: 2 })).toBe('1-100 · 2 selected enzymes')
    expect(mapCaptionOf({ ...base, picked: 1, marked: 2 })).toBe('1-100 · 1 selected, 1 further enzyme with a removable site')
    expect(mapCaptionOf({ ...base, picked: 1, marked: 4 })).toBe('1-100 · 1 selected, 3 further enzymes with a removable site')
  })

  it('all the parts together', () => {
    expect(mapCaptionOf({ selection: { start: 9, end: 1008 }, marks: 6, proposals: 4, picked: 2, marked: 5 })).toBe('10-1,009 · 4 proposals · 2 selected, 3 further enzymes with a removable site')
  })
})

describe('whether the protein stays the same', () => {
  // GCT GCT = A A. Two ways to change the SAME site, the second not silent: GCT>GCC (Ala) and GCT>GAT (Asp); written together they make GAC, which is Asp.
  const coding = 'GCTGCT'
  const region = { offset: 0, sequence: coding }
  const edit = (position: number, from: string, to: string) => ({ position, from, to })
  const proposal = (edits: ReturnType<typeof edit>[]): SilentProposal => ({
    codonIndices: [0],
    edits,
    codonChanges: [],
    changedBases: edits.length,
    siteStart: 0,
    siteEnd: 2,
    strand: '+',
  })
  const silent = proposal([edit(2, 'T', 'C')]) // GCC
  const notSilent = proposal([edit(1, 'C', 'A')]) // GAT
  const rows = [silent, notSilent].map((p) => ({ proposal: p, motifLabel: 'x' }))

  it('is judged over what would be written: the ticked proposal, not every row (alternatives of a site overlap)', () => {
    expect(proteinStaysTheSame(coding, region, 'remove', rows, [silent])).toBe(true)
    expect(proteinStaysTheSame(coding, region, 'remove', rows, [notSilent])).toBe(false)
    expect(proteinStaysTheSame(coding, region, 'introduce', rows, [silent])).toBe(true)
    expect(proteinStaysTheSame(coding, region, 'remove', rows, [])).toBe(true) // nothing written
  })

  it('for the GC goal the rows are one plan, so all of them are written', () => {
    expect(proteinStaysTheSame(coding, region, 'gc', rows, [silent])).toBe(false) // the second row is in the plan
    expect(proteinStaysTheSame(coding, region, 'gc', [rows[0]], [])).toBe(true)
  })
})
