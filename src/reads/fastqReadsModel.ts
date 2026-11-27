// The reads window of a FASTQ file (11.11.2026): everything it computes, without a window.
// What a read is listed by (length, mean quality), the order of the list, and which reads a typed
// query keeps. Pure, so it is tested here and checked against Biopython in dev/fastq/.
import type { FastqRecord } from '../io/fastq'
import { revComp } from '../util/dna'

/** Per-read figures, index-aligned with the records of the file. */
export interface ReadStats {
  length: Int32Array
  /** Arithmetic mean of the read's Phred scores (0 for a read without bases). */
  meanQ: Float32Array
  /** The highest Phred score in the file: the scale the quality bars are drawn to. */
  maxQ: number
  /** The longest read: the width of the window's base grid. */
  maxLength: number
  bases: number
}

export function readStats(records: FastqRecord[]): ReadStats {
  const length = new Int32Array(records.length)
  const meanQ = new Float32Array(records.length)
  let maxQ = 0
  let maxLength = 0
  let bases = 0
  for (let i = 0; i < records.length; i++) {
    const q = records[i].quality
    const n = q.length
    let sum = 0
    for (let k = 0; k < n; k++) {
      const s = q.charCodeAt(k) - 33
      sum += s
      if (s > maxQ) maxQ = s
    }
    length[i] = n
    meanQ[i] = n ? sum / n : 0
    bases += n
    if (n > maxLength) maxLength = n
  }
  return { length, meanQ, maxQ, maxLength, bases }
}

export type ReadSortKey = 'file' | 'length' | 'meanQ'
export interface ReadSort {
  key: ReadSortKey
  /** true = ascending. File order ascending is the order of the file. */
  ascending: boolean
}

/** What a query was read as, so the window can say what it filtered by. */
export type ReadQueryKind = 'none' | 'bases' | 'name'

// A query of nucleotide letters only, four or more, is read as BASES; anything else as part of a
// read's name. Four, because a shorter run of bases is in nearly every read and filters nothing.
const BASES_QUERY = /^[ACGTUN]{4,}$/i

export function readQueryKind(query: string): ReadQueryKind {
  const q = query.trim()
  if (!q) return 'none'
  return BASES_QUERY.test(q) ? 'bases' : 'name'
}

/**
 * The selected read as far as the shown list is concerned: a read the filter hides is not selected, so Open as sequence, Copy
 * sequence, Enter and Ctrl+C cannot act on a read nobody sees (whole-app review, search-reads-designer-08). The choice itself is
 * kept, so clearing the filter brings it back. `kept` is in file order (filterReads), so the lookup is a binary search.
 */
export function shownSelection(selected: number | null, kept: readonly number[] | null): number | null {
  if (selected == null || kept == null) return selected
  let lo = 0
  let hi = kept.length - 1
  while (lo <= hi) {
    const mid = (lo + hi) >> 1
    if (kept[mid] === selected) return selected
    if (kept[mid] < selected) lo = mid + 1
    else hi = mid - 1
  }
  return null
}

/**
 * The reads a query keeps, as indices into the file, in file order; null = every read.
 * Bases are looked for on BOTH strands (a read is one strand of its molecule, and which one is
 * chance), literally, in either case, U read as T. A name query is a case-insensitive part of the
 * header line.
 */
export function filterReads(records: FastqRecord[], query: string): number[] | null {
  const kind = readQueryKind(query)
  if (kind === 'none') return null
  const out: number[] = []
  if (kind === 'bases') {
    const fwd = query.trim().toUpperCase().replace(/U/g, 'T')
    const rev = revComp(fwd).toUpperCase()
    for (let i = 0; i < records.length; i++) {
      const s = records[i].sequence.toUpperCase().replace(/U/g, 'T')
      if (s.includes(fwd) || s.includes(rev)) out.push(i)
    }
    return out
  }
  const q = query.trim().toLowerCase()
  for (let i = 0; i < records.length; i++) if (records[i].name.toLowerCase().includes(q)) out.push(i)
  return out
}

/**
 * The list as shown: the kept reads in the chosen order. Reads that tie keep their file order, in
 * both directions, so the same sort always gives the same list.
 */
export function orderReads(stats: ReadStats, kept: number[] | null, sort: ReadSort): Int32Array {
  const n = kept ? kept.length : stats.length.length
  const order = new Int32Array(n)
  for (let i = 0; i < n; i++) order[i] = kept ? kept[i] : i
  if (sort.key === 'file') {
    if (!sort.ascending) order.reverse()
    return order
  }
  const value = sort.key === 'length' ? stats.length : stats.meanQ
  const dir = sort.ascending ? 1 : -1
  return order.sort((a, b) => (value[a] - value[b]) * dir || a - b)
}

/**
 * Where a read carries a bases query: EVERY occurrence, on the read as given, as [start, end) with
 * the strand the query was found on (overlapping occurrences included). Empty for a name query.
 */
export function basesHitsInRead(sequence: string, query: string): { start: number; end: number; strand: 1 | -1 }[] {
  if (readQueryKind(query) !== 'bases') return []
  const fwd = query.trim().toUpperCase().replace(/U/g, 'T')
  const rev = revComp(fwd).toUpperCase()
  const s = sequence.toUpperCase().replace(/U/g, 'T')
  const out: { start: number; end: number; strand: 1 | -1 }[] = []
  for (let at = s.indexOf(fwd); at >= 0; at = s.indexOf(fwd, at + 1)) out.push({ start: at, end: at + fwd.length, strand: 1 })
  // a palindromic query is its own reverse complement: one list, not the same hits twice
  if (rev !== fwd) for (let at = s.indexOf(rev); at >= 0; at = s.indexOf(rev, at + 1)) out.push({ start: at, end: at + rev.length, strand: -1 })
  return out.sort((a, b) => a.start - b.start)
}

/** One read as FASTA text, for "Open as sequence" (the header line is the read's own name). */
export function readAsFasta(rec: FastqRecord): string {
  return `>${rec.name}\n${rec.sequence}\n`
}

/** A file name for a read opened on its own: the FASTQ's name without its extension, and the read's number in the file. */
export function readFileName(fastqFileName: string, indexInFile: number): string {
  return `${fastqFileName.replace(/\.(fastq|fq)$/i, '')}_read${indexInFile + 1}.fasta`
}
