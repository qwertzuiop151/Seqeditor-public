// Which bases of a selection the Codon optimizer reads as codons, and how its result goes back into the construct (review finding cs2-02, whole-app review stage 2).
//
// The window took the selected PLUS-strand bases and read them in frame 0. For a CDS on the minus strand, or a selection that begins one or two bases inside the CDS, that is a reading frame
// the gene does not have: the optimizer kept the in-frame stop codons of that wrong frame as fixed codons without a word, and "Replace selection" rewrote the real gene so that its protein
// changed (70 of 123 residues, in the review's minus-strand case). The Silent mutations window takes strand and frame from the annotation; this does the same for the codons of a CDS:
// the strand, `codon_start` and the exons of the CDS annotation the selection lies in (util/readingFrame.ts, the one reading of them), and only the WHOLE codons the selection covers.
// Where no CDS annotation overlaps the selection the user's selection is the open reading frame, as it always was (plus strand, frame 0).
import { codingFramesForSelection, describeFrame, frameFeaturesOf, frameSequence, selectionWindowInFrame, sitePlusSpan, stretchForCodingEdits, type CodingFrame } from '../../util/readingFrame'
import { selectedBases } from '../../util/rangeGeometry'

/** What the window keeps of the CDS it read the selection through: enough to put every changed base back where it came from. */
export interface CodingWindow {
  /** The whole construct (upper case) as it was when the window opened: the stretch to write is built from it and its bases there are what the write expects. */
  sequence: string
  /** The reading frame of the CDS: strand, codon_start, exons. */
  frame: CodingFrame
  /** Index in the frame's coding sequence of the first optimized base: the first base of a codon. */
  from: number
}

export interface CodingRead {
  /** The coding-strand bases of the whole codons the selection covers: what the optimizer reads (empty when the selection covers no whole codon of the CDS). */
  inputSequence: string
  coding: CodingWindow
}

/**
 * The CDS annotation the selection lies in, and the whole codons of it that the selection covers. null when no CDS annotation overlaps the selection (a gene annotation alone
 * does not give a frame: it may include untranslated bases). `rawFeatures` is the editor's feature object as OVE keeps it.
 */
export function codingReadOfSelection(sequence: string, selection: { start: number; end: number }, rawFeatures: Record<string, unknown> | undefined): CodingRead | null {
  const cds = frameFeaturesOf(rawFeatures).filter((f) => (f.type ?? '').toLowerCase() === 'cds')
  // Which CDS: there is no frame picker here, so the one the selection covers most (a gene that overlaps the selection by a few bases is not the gene that was selected: genes
  // overlap, atpE and atpB by four bases); a tie goes to the order of codingFramesForSelection (containing the selection start, then the shorter).
  let frame: CodingFrame | undefined
  let inFrame: { from: number; to: number } | null = null
  let shared = -1
  for (const f of codingFramesForSelection(cds, selection, sequence.length)) {
    const w = selectionWindowInFrame(f, selection, sequence.length)
    const covered = w ? w.to - w.from + 1 : 0
    if (covered > shared) {
      frame = f
      inFrame = w
      shared = covered
    }
  }
  if (!frame) return null
  // whole codons only: from the first codon that starts inside the selection to the last one that ends inside it
  const from = inFrame ? Math.ceil(inFrame.from / 3) * 3 : 0
  const to = inFrame ? Math.floor((inFrame.to + 1) / 3) * 3 : 0
  const inputSequence = to > from ? frameSequence(sequence, frame).slice(from, to) : ''
  return { inputSequence, coding: { sequence: sequence.toUpperCase(), frame, from } }
}

/**
 * Where in the construct a stretch of the optimizer's input lies, as the 0-based position of its first base in plus-strand order. `start` and `end` are indices into the input (`end`
 * exclusive, as a violation holds them). Through a CDS frame the input is the coding sequence of its codons, read backwards for a minus-strand gene and through its exons; without one it is the
 * selection itself, from `selection.start` on, round the origin when the selection spans it (`seqLen`). The window printed the index in the input ("at 151") for a site at 2,151 of a selection
 * that begins at 2,001 (review finding cs1-14).
 */
export function constructPositionOf(
  payload: { selection: { start: number; end: number } | null; seqLen?: number; coding?: CodingWindow },
  start: number,
  end: number,
): number {
  if (payload.coding) {
    const { frame, sequence, from } = payload.coding
    return sitePlusSpan(frame, sequence.length, from + start, from + end - 1).from
  }
  const at = (payload.selection?.start ?? 0) + start
  return payload.seqLen ? at % payload.seqLen : at
}

/**
 * The reading frame the optimizer reads, as the window states it: the CDS the selection lies in (feature, range, strand, length), or, where no CDS annotation overlaps, the selection (or the
 * whole sequence) read on the plus strand from its first base. A wrong frame changes the wrong bases without a word, so the window says which one it is.
 */
export function readingFrameLine(payload: { selection: { start: number; end: number } | null; coding?: CodingWindow }): string {
  if (payload.coding) return describeFrame(payload.coding.frame)
  return `${payload.selection ? 'the selection' : 'the whole sequence'}, forward strand, frame +0`
}

/**
 * What `replaceRange` is given for the optimizer's result: the stretch to write, the bases to write, and the bases the optimizer read there (`expected`, so that a construct that changed
 * since is not written over). Through a CDS frame only the bases that changed are written, at their places on the plus strand (complemented for a minus-strand gene, the exons only);
 * without one the result replaces the selection. null without a selection.
 */
export function replacementFor(
  payload: { inputSequence: string; selection: { start: number; end: number } | null; coding?: CodingWindow },
  optimizedDna: string,
): { start: number; end: number; newSeq: string; expected: string } | null {
  const sel = payload.selection
  if (!sel) return null
  if (!payload.coding) return { start: sel.start, end: sel.end, newSeq: optimizedDna, expected: payload.inputSequence }
  const edits: { position: number; to: string }[] = []
  for (let i = 0; i < optimizedDna.length; i++) if (optimizedDna[i] !== payload.inputSequence[i]) edits.push({ position: payload.coding.from + i, to: optimizedDna[i] })
  const stretch = stretchForCodingEdits(payload.coding.sequence, payload.coding.frame, edits)
  if (stretch) return stretch
  // nothing changed: the selection as it is (the dialog then says that no base changes)
  const same = selectedBases(payload.coding.sequence, sel)
  return { start: sel.start, end: sel.end, newSeq: same, expected: same }
}
