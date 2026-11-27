// The data shapes SeqAligner's alignment components read, lifted verbatim out of its
// `frontend/src/store.ts` so the components can be dropped in here without a Zustand store.
// Spike only — if the port becomes real, these types get reconciled with our own document model.
import type { ReadAlignment } from '../alignReads'

export interface TraceData {
  A: number[]
  T: number[]
  G: number[]
  C: number[]
  peaks: number[]
  preTrimPeaks?: number[]
  postTrimPeaks?: number[]
  traceTrimStart?: number
  traceTrimEnd?: number
}

export interface Feature {
  type: string
  label: string
  start: number // 1-based, original coords
  end: number
  strand: number // 1 or -1
}

export interface Sequence {
  id: string
  name: string
  sequence: string
  fileType: 'fasta' | 'ab1' | 'genbank' | 'sbd'
  quality: number[] | null
  traceData: TraceData | null
  features: Feature[]
  rawLength?: number
  trimStart?: number
  trimEnd?: number
}

export interface AlignmentRow {
  id: string
  name: string
  fileType: string
  features: Feature[]
  alignedSeq: string
  score?: number
  identity?: number
  gaps?: number
  mismatches?: number
  isReversed?: boolean
  baseIndices?: number[]
  /** Issue #106 — displayed bases before the origin seam of a read cut at the origin. */
  originSplitAfterBase?: number
  /** Structural stretches (inverted / matching elsewhere), displayed-base ranges: see ReadAlignment. */
  segments?: ReadAlignment['segments']
  /** Other places the whole read fits as well. */
  alternatives?: ReadAlignment['alternatives']
}

export interface Alignment {
  id: string
  label: string
  referenceAligned: string
  ref: AlignmentRow
  queries: AlignmentRow[]
}
