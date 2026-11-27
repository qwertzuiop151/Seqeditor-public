// A CDS written as join(...) is read through its EXONS (review finding cs1-02 / cs2-01, whole-app review stage 2). The Silent mutations window read start..end as ONE coding region, the intron
// included, so a proposal was "synonymous" only in a frame the gene does not have, and the window said "Protein unchanged." while the SPLICED protein changed: with a 31 nt intron 481 of 498
// removal proposals did. The expected protein of every check here is read from the exon spans and the genetic code, by a short function of this file that shares no code with the tool.
import { describe, expect, it } from 'vitest'
import { revComp } from '../../util/dna'
import { translate, AA_TO_CODONS } from '../codon/geneticCode'
import { getAllEnzymeDefs } from '../../enzymes/enzymeData'
import { applyProposals, removeMotif, verifyProteinUnchanged } from './silentMutation'
import { findMotif } from '../../enzymes/motifSearch'
import {
  codingFramesForSelection,
  frameFeaturesOf,
  frameSequence,
  isContiguousInConstruct,
  selectionWindowInFrame,
  stretchForCodingEdits,
  toConstructBase,
  toConstructPosition,
  type FrameFeature,
} from '../../util/readingFrame'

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
/** DNA that encodes `aaCount` random residues (each with a random synonymous codon), then a stop codon when `stop`. */
function codingDna(aaCount: number, rnd: () => number, stop: boolean): string {
  let dna = ''
  for (let i = 0; i < aaCount; i++) {
    const syn = AA_TO_CODONS[AMINO[Math.floor(rnd() * AMINO.length)]]
    dna += syn[Math.floor(rnd() * syn.length)]
  }
  return stop ? dna + AA_TO_CODONS['*'][0] : dna
}

/** The spliced protein of a construct, from the exon spans (0-based inclusive) and the genetic code: the exons one after the other, translated. */
const splicedProtein = (seq: string, exons: { start: number; end: number }[]) => translate(exons.map((e) => seq.slice(e.start, e.end + 1)).join('').toUpperCase())

/** exon 1 (30 codons) + intron of `intronLen` bases + exon 2 (29 codons and a stop). */
function joinedConstruct(seed: number, intronLen: number) {
  const rnd = mulberry(seed)
  const exon1 = codingDna(30, rnd, false)
  const intron = 'GT' + randomBases(intronLen - 4, rnd) + 'AG'
  const exon2 = codingDna(29, rnd, true)
  const seq = exon1 + intron + exon2
  const exons = [{ start: 0, end: exon1.length - 1 }, { start: exon1.length + intron.length, end: seq.length - 1 }]
  const feature: FrameFeature = { id: 'cds', name: 'x', type: 'CDS', start: 0, end: seq.length - 1, locations: exons }
  return { seq, exons, feature }
}

describe('the frame of a joined CDS', () => {
  const c = joinedConstruct(1, 31)
  const [frame] = codingFramesForSelection([c.feature], { start: c.exons[1].start, end: c.exons[1].end }, c.seq.length)

  it('is made of the exons: its coding length is the exons together, not the stretch from start to end', () => {
    expect(frame.segments).toEqual(c.exons)
    expect(frame.length).toBe(90 + 90)
    expect(frame.start).toBe(0)
    expect(frame.end).toBe(c.seq.length - 1)
  })

  it('reads the exons one after the other, the intron left out', () => {
    expect(frameSequence(c.seq, frame)).toBe(c.seq.slice(0, 90) + c.seq.slice(c.exons[1].start))
    expect(translate(frameSequence(c.seq, frame))).toBe(splicedProtein(c.seq, c.exons))
  })

  it('a feature with one `locations` entry, or none, is one range as before', () => {
    const [one] = codingFramesForSelection([{ ...c.feature, locations: [c.exons[0]] }], { start: 10, end: 20 }, c.seq.length)
    expect(one.segments).toBeUndefined()
    expect(one.length).toBe(c.seq.length)
    const [none] = codingFramesForSelection([{ ...c.feature, locations: undefined }], { start: 10, end: 20 }, c.seq.length)
    expect(none.segments).toBeUndefined()
  })

  it('takes the exons from the editor\'s feature object (the id-keyed object OVE keeps), in plus-strand order whatever order they are listed in', () => {
    const raw = { f1: { id: 'f1', name: 'x', type: 'CDS', start: 0, end: c.seq.length - 1, strand: 1, locations: [c.exons[1], c.exons[0]] } }
    const [f] = codingFramesForSelection(frameFeaturesOf(raw), { start: 5, end: 8 }, c.seq.length)
    expect(f.segments).toEqual(c.exons)
  })
})

describe('mapping the coding sequence back to the construct, through the exons', () => {
  // a 40 bp circle with a joined CDS across the origin: exons 30..39 and 0..9 (listed in coding order, as join(31..40,1..10) is), and a reverse gene of the same exons
  const circ = randomBases(40, mulberry(5))
  const exons = [{ start: 30, end: 39 }, { start: 0, end: 9 }]
  const across = (strand: number): FrameFeature => ({ id: 'a', name: 'across', type: 'CDS', start: 30, end: 9, strand, locations: exons })

  it('a forward gene across the origin: coding index i is the i-th base of exon 1 then of exon 2', () => {
    const [f] = codingFramesForSelection([across(1)], { start: 35, end: 3 }, circ.length)
    const walk = [30, 31, 32, 33, 34, 35, 36, 37, 38, 39, 0, 1, 2, 3, 4, 5, 6, 7, 8, 9]
    expect(walk.map((_, i) => toConstructPosition(f, circ.length, i))).toEqual(walk)
    expect(frameSequence(circ, f)).toBe(walk.map((p) => circ[p]).join('').toUpperCase())
  })

  it('a reverse gene: from the last base of the last exon back, and every base complemented on the way back', () => {
    const [f] = codingFramesForSelection([across(-1)], { start: 35, end: 3 }, circ.length)
    const walk = [9, 8, 7, 6, 5, 4, 3, 2, 1, 0, 39, 38, 37, 36, 35, 34, 33, 32, 31, 30]
    expect(walk.map((_, i) => toConstructPosition(f, circ.length, i))).toEqual(walk)
    const coding = frameSequence(circ, f)
    expect(coding).toBe(revComp(walk.slice().reverse().map((p) => circ[p]).join('')).toUpperCase())
    for (let i = 0; i < coding.length; i++) expect(toConstructBase(f, coding[i])).toBe(circ[toConstructPosition(f, circ.length, i)].toUpperCase())
  })

  it('round-trips every base of a forward and of a reverse gene of three exons, with codon_start 2', () => {
    const t = randomBases(200, mulberry(6))
    const three = [{ start: 20, end: 49 }, { start: 80, end: 99 }, { start: 140, end: 169 }]
    for (const strand of [1, -1]) {
      const [f] = codingFramesForSelection([{ id: 'c', name: 'c', type: 'CDS', start: 20, end: 169, strand, locations: three, codonStart: 2 }], { start: 60, end: 150 }, t.length)
      const coding = frameSequence(t, f)
      expect(coding.length).toBe(80 - 1)
      for (let i = 0; i < coding.length; i++) {
        const pos = toConstructPosition(f, t.length, i)
        expect(three.some((e) => pos >= e.start && pos <= e.end), `strand ${strand} index ${i} -> ${pos} lies in an exon`).toBe(true)
        expect(toConstructBase(f, coding[i])).toBe(t[pos].toUpperCase())
      }
    }
  })
})

describe('the selection as a search window in the coding sequence', () => {
  // the window of a selection, found base by base: every selected construct position that lies in an exon gives the coding index it has
  function windowByWalking(frame: ReturnType<typeof codingFramesForSelection>[number], selection: { start: number; end: number }, seqLen: number) {
    const frameLen = frame.length - frame.frameOffset
    const idxOf = new Map<number, number>()
    for (let i = 0; i < frameLen; i++) idxOf.set(toConstructPosition(frame, seqLen, i), i)
    let lo = Infinity
    let hi = -Infinity
    const n = selection.end >= selection.start ? selection.end - selection.start + 1 : seqLen - selection.start + selection.end + 1
    for (let k = 0; k < n; k++) {
      const idx = idxOf.get((selection.start + k) % seqLen)
      if (idx === undefined) continue
      lo = Math.min(lo, idx)
      hi = Math.max(hi, idx)
    }
    return hi < lo ? null : { from: lo, to: hi }
  }

  it('agrees with walking the selection base by base, for forward and reverse genes, plain and joined, across the origin', () => {
    const rnd = mulberry(77)
    for (let round = 0; round < 300; round++) {
      const N = 60 + Math.floor(rnd() * 140)
      const joined = rnd() < 0.6
      const reverse = rnd() < 0.5
      const s = Math.floor(rnd() * N)
      let feature: FrameFeature
      if (joined) {
        const a = 5 + Math.floor(rnd() * 20)
        const gap = 3 + Math.floor(rnd() * 25)
        const b = 5 + Math.floor(rnd() * 20)
        const e1 = { start: s, end: (s + a - 1) % N }
        const e2 = { start: (s + a + gap) % N, end: (s + a + gap + b - 1) % N }
        // an exon that would itself run over the origin is cut: keep each exon inside the molecule
        if (e1.end < e1.start || e2.end < e2.start) continue
        feature = { id: 'f', name: 'f', type: 'CDS', start: s, end: e2.end, strand: reverse ? -1 : 1, locations: [e1, e2], codonStart: 1 + Math.floor(rnd() * 3) }
      } else {
        const len = 12 + Math.floor(rnd() * 50)
        feature = { id: 'f', name: 'f', type: 'CDS', start: s, end: (s + len - 1) % N, strand: reverse ? -1 : 1, codonStart: 1 + Math.floor(rnd() * 3) }
      }
      const selStart = Math.floor(rnd() * N)
      const selection = { start: selStart, end: (selStart + Math.floor(rnd() * 70)) % N }
      const frames = codingFramesForSelection([feature], selection, N)
      if (!frames.length) continue
      expect(selectionWindowInFrame(frames[0], selection, N), `round ${round}: ${JSON.stringify({ feature, selection, N })}`).toEqual(windowByWalking(frames[0], selection, N))
    }
  })

  it('a selection inside the intron shares no base with the coding region', () => {
    const c = joinedConstruct(2, 31)
    const [frame] = codingFramesForSelection([c.feature], { start: 95, end: 110 }, c.seq.length)
    expect(selectionWindowInFrame(frame, { start: 95, end: 110 }, c.seq.length)).toBeNull()
  })

  it('a selection in exon 2 is the window of its bases in the coding sequence (exon 1 comes before it)', () => {
    const c = joinedConstruct(3, 31)
    const sel = { start: c.exons[1].start + 6, end: c.exons[1].start + 17 }
    const [frame] = codingFramesForSelection([c.feature], sel, c.seq.length)
    expect(selectionWindowInFrame(frame, sel, c.seq.length)).toEqual({ from: 90 + 6, to: 90 + 17 })
  })
})

describe('what the window offers on a joined CDS keeps the SPLICED protein', () => {
  const enzymes = getAllEnzymeDefs({}).filter((e) => e.site && /^[ACGT]+$/i.test(e.site) && e.site.length >= 4)

  // every removal proposal of every enzyme with a site in exon 2, as the window offers it (the coding sequence of the frame, the window of the selection), applied to the construct
  function census(intronLen: number, constructs: number, firstSeed: number, asOneRange = false) {
    let proposals = 0
    let changed = 0
    for (let k = 0; k < constructs; k++) {
      const c = joinedConstruct(firstSeed + k, intronLen)
      const sel = { start: c.exons[1].start, end: c.exons[1].end }
      const [exonFrame] = codingFramesForSelection([c.feature], sel, c.seq.length)
      // the way the window read the CDS before (the control that shows this census can see the defect): the stretch start..end as one range, the intron inside it
      const frame = asOneRange ? { ...exonFrame, segments: undefined, length: c.seq.length } : exonFrame
      const coding = frameSequence(c.seq, frame)
      const region = { offset: 0, sequence: coding }
      const win = selectionWindowInFrame(frame, sel, c.seq.length)!
      const before = splicedProtein(c.seq, c.exons)
      for (const e of enzymes) {
        const site = e.site!.toUpperCase()
        if (!findMotif(coding.slice(win.from, win.to + 1), site).length) continue
        for (const p of removeMotif(region, site, win)) {
          proposals++
          if (!verifyProteinUnchanged(coding, applyProposals(region, [p]))) continue // the window would not call it silent
          const stretch = stretchForCodingEdits(c.seq.toUpperCase(), frame, p.edits)!
          const after = c.seq.toUpperCase().slice(0, stretch.start) + stretch.newSeq + c.seq.toUpperCase().slice(stretch.end + 1)
          if (splicedProtein(after, c.exons) !== before) changed++
        }
      }
    }
    return { proposals, changed }
  }

  it('with a 31 nt intron (not a multiple of three) no proposal that the window calls silent changes the spliced protein', () => {
    const r = census(31, 12, 200)
    expect(r.proposals).toBeGreaterThan(100)
    expect(r.changed).toBe(0)
  })

  it('CONTROL: read as one range, intron included (the old way), the same census finds proposals that change it, so the census sees the defect', () => {
    const r = census(31, 12, 200, true)
    expect(r.proposals).toBeGreaterThan(100)
    expect(r.changed).toBeGreaterThan(r.proposals / 2) // the review measured 481 of 498
  })

  it('with a 33 nt intron it is the same (the control the review used: exon 2 stays in the frame of exon 1)', () => {
    const r = census(33, 12, 100)
    expect(r.proposals).toBeGreaterThan(100)
    expect(r.changed).toBe(0)
  })

  it('the stretch written for a proposal carries the construct\'s own bases, so the intron stays what it is', () => {
    const c = joinedConstruct(4, 31)
    const sel = { start: 0, end: c.seq.length - 1 }
    const [frame] = codingFramesForSelection([c.feature], sel, c.seq.length)
    const coding = frameSequence(c.seq, frame)
    // one base of exon 1 and one of exon 2 changed: the stretch spans the intron between them
    const stretch = stretchForCodingEdits(c.seq.toUpperCase(), frame, [{ position: 5, to: 'A' }, { position: 150, to: 'A' }])!
    expect([stretch.start, stretch.end]).toEqual([toConstructPosition(frame, c.seq.length, 5), toConstructPosition(frame, c.seq.length, 150)])
    expect(stretch.expected).toBe(c.seq.toUpperCase().slice(stretch.start, stretch.end + 1))
    const intronInStretch = stretch.newSeq.slice(c.exons[0].end + 1 - stretch.start, c.exons[1].start - stretch.start)
    expect(intronInStretch).toBe(c.seq.toUpperCase().slice(c.exons[0].end + 1, c.exons[1].start))
    expect(coding.length).toBe(180)
  })
})

describe('a site that runs from one exon into the next is no site of the construct', () => {
  it('is told apart from a site inside an exon', () => {
    const c = joinedConstruct(5, 31)
    const [frame] = codingFramesForSelection([c.feature], { start: 0, end: c.seq.length - 1 }, c.seq.length)
    expect(isContiguousInConstruct(frame, c.seq.length, 10, 15)).toBe(true) // inside exon 1
    expect(isContiguousInConstruct(frame, c.seq.length, 100, 105)).toBe(true) // inside exon 2 (coding indices 90..179)
    expect(isContiguousInConstruct(frame, c.seq.length, 87, 92)).toBe(false) // 87..89 end exon 1, 90..92 begin exon 2: the intron lies between
    // and on a reverse gene, read from the other end
    const [rev] = codingFramesForSelection([{ ...c.feature, strand: -1 }], { start: 0, end: c.seq.length - 1 }, c.seq.length)
    expect(isContiguousInConstruct(rev, c.seq.length, 100, 105)).toBe(true)
    expect(isContiguousInConstruct(rev, c.seq.length, 87, 92)).toBe(false)
  })

  it('and a single-range frame has no such site at all', () => {
    const [frame] = codingFramesForSelection([{ id: 'p', name: 'p', type: 'CDS', start: 10, end: 99 }], { start: 20, end: 30 }, 200)
    expect(isContiguousInConstruct(frame, 200, 0, 5)).toBe(true)
    expect(isContiguousInConstruct(frame, 200, 40, 70)).toBe(true)
  })
})
