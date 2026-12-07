// The differences of one aligned read from its reference, listed one by one: the harness's reading of the columns of an alignment (the alignment itself is the app's: align/alignReads.ts).
// Columns are walked once; a run of inserted or deleted bases is one entry; a stretch of the reference that lies between the two pieces of a read that crosses the origin is not reached,
// not deleted. Positions are 1-based positions on the reference.

export interface ReadVariant {
  type: 'mismatch' | 'insertion' | 'deletion'
  /** mismatch: the position on the reference. insertion: the reference position the inserted bases follow (0 = before the first base). deletion: the first deleted position. */
  position: number
  /** deletion: the last deleted position. Equal to `position` for the other types. */
  endPosition: number
  /** mismatch: the reference base. insertion: empty. deletion: the deleted reference bases. */
  referenceBases: string
  /** mismatch: the read's base as aligned. insertion: the inserted bases. deletion: empty. */
  readBases: string
  /** Index (0-based) of the first base of the entry among the bases of the read as it was given to the aligner; for a deletion the base after it. */
  readIndex: number | null
}

export interface ReadVariants {
  variants: ReadVariant[]
  /** Reference positions (1-based) covered by this read: aligned to a base, or deleted inside the stretch the read spans. */
  covered: Uint8Array
}

/**
 * `referenceAligned` and `readAligned`: the two rows of the alignment, equal in length, '-' for a gap. `baseIndices`: for the k-th base of the read row, its index in the read as given.
 * `originSplitAfterBase`: how many bases of the read lie before the seam where a read that crosses the origin is cut (undefined for a read that does not).
 */
export function variantsOfRead(referenceAligned: string, readAligned: string, baseIndices: readonly number[], originSplitAfterBase: number | undefined, referenceLength: number): ReadVariants {
  const q = readAligned
  const firstCol = [...q].findIndex((c) => c !== '-')
  const lastCol = q.length - 1 - [...q].reverse().findIndex((c) => c !== '-')
  const variants: ReadVariant[] = []
  const covered = new Uint8Array(referenceLength + 2)
  if (firstCol < 0) return { variants, covered }
  let refPos = 0
  let k = 0 // bases of the read seen so far
  let inOriginGap = false
  let open: ReadVariant | null = null
  const flush = () => {
    if (open) variants.push(open)
    open = null
  }
  for (let c = 0; c < q.length; c++) {
    const rc = referenceAligned[c]
    const qc = q[c]
    const inside = c >= firstCol && c <= lastCol
    if (rc !== '-') refPos++
    if (qc !== '-') {
      k++
      inOriginGap = false
    } else if (originSplitAfterBase !== undefined && k === originSplitAfterBase && inside) inOriginGap = true
    if (qc !== '-' && rc !== '-') covered[refPos] = 1
    if (qc === '-' && rc !== '-' && inside && !inOriginGap) covered[refPos] = 1
    if (rc !== '-' && qc !== '-' && rc !== qc && rc !== 'N') {
      flush()
      if (qc === 'N') continue
      variants.push({ type: 'mismatch', position: refPos, endPosition: refPos, referenceBases: rc, readBases: qc, readIndex: baseIndices[k - 1] ?? null })
    } else if (rc === '-' && qc !== '-') {
      const cur = open as ReadVariant | null
      if (cur?.type === 'insertion' && cur.position === refPos) cur.readBases += qc
      else {
        flush()
        open = { type: 'insertion', position: refPos, endPosition: refPos, referenceBases: '', readBases: qc, readIndex: baseIndices[k - 1] ?? null }
      }
    } else if (rc !== '-' && qc === '-' && inside && !inOriginGap) {
      const cur = open as ReadVariant | null
      if (cur?.type === 'deletion' && cur.endPosition === refPos - 1) {
        cur.endPosition = refPos
        cur.referenceBases += rc
      } else {
        flush()
        open = { type: 'deletion', position: refPos, endPosition: refPos, referenceBases: rc, readBases: '', readIndex: baseIndices[k] ?? null }
      }
    } else flush()
  }
  flush()
  return { variants, covered }
}
