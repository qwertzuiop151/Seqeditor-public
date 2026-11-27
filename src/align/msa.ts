// Turning per-read pairwise alignments into ONE multiple alignment, and pruning the insertion
// columns nobody supports. Ported from SeqAligner's `backend/main.py` (`merge_to_msa`,
// `filter_weak_insertions`) — deliberately as a transcription, not an improvement.
//
// WHY A TRANSCRIPTION. Both functions have behaviour that looks like a rough edge and is load
// bearing, and "fixing" either would make this app's answer differ from the tool the lab has been
// using, silently. They are pinned against a golden master taken from that backend
// (`src/align/alignReads.goldenMaster.test.ts`).

/**
 * Star merge: thread every pairwise alignment onto ONE column axis defined by the reference.
 *
 * INSERTIONS STACK LEFT-ALIGNED, and that is the surprising part. Read A inserting `GG` and read B
 * inserting `TT` at the same reference position land in the SAME two columns and therefore read as
 * mismatches against each other, not as two separate insertions. That is what the original does.
 * SINCE 16.11.2026 it applies only where no event is shared: at a position where two or more reads
 * carry the same insertion, alignReads merges on an AUGMENTED reference that has the inserted bases
 * as columns of their own, and every read's inserted bases there are aligned to them
 * (haplotypeRealign.ts). This function is unchanged; it is handed the augmented reference.
 *
 * @param reference ungapped reference
 * @param pairwise  per read: [referenceWithGaps, readWithGaps], both the same length
 */
export function mergeToMsa(
  reference: string,
  pairwise: [string, string][],
): { mergedRef: string; mergedQueries: string[] } {
  const refLen = reference.length

  // Step 1 — per alignment, the longest gap run that sits BEFORE each reference base.
  const allPairGaps: number[][] = []
  for (const [refAl] of pairwise) {
    const gaps = new Array<number>(refLen + 1).fill(0)
    let orig = 0
    let consec = 0
    for (const ch of refAl) {
      if (ch === '-') {
        consec++
        if (consec > gaps[orig]) gaps[orig] = consec
      } else {
        consec = 0
        orig++
      }
    }
    allPairGaps.push(gaps)
  }

  // Step 2 — the merged axis takes the widest gap seen at each position.
  const mergedGaps = new Array<number>(refLen + 1).fill(0)
  for (const gaps of allPairGaps) {
    for (let i = 0; i <= refLen; i++) if (gaps[i] > mergedGaps[i]) mergedGaps[i] = gaps[i]
  }

  // Step 3 — the reference on that axis.
  const parts: string[] = []
  for (let i = 0; i < refLen; i++) {
    if (mergedGaps[i]) parts.push('-'.repeat(mergedGaps[i]))
    parts.push(reference[i])
  }
  if (mergedGaps[refLen]) parts.push('-'.repeat(mergedGaps[refLen]))
  const mergedRef = parts.join('')

  // Step 4 — re-thread each read through the merged columns.
  const mergedQueries: string[] = []
  for (let p = 0; p < pairwise.length; p++) {
    const qryAl = pairwise[p][1]
    const pairGaps = allPairGaps[p]
    const out: string[] = []
    let qryIdx = 0
    for (let i = 0; i <= refLen; i++) {
      const pairG = pairGaps[i]
      const extra = mergedGaps[i] - pairG
      for (let k = 0; k < pairG; k++) out.push(qryAl[qryIdx++]) // read bases opposite a reference gap
      if (extra > 0) out.push('-'.repeat(extra)) // columns other reads opened
      if (i < refLen) out.push(qryAl[qryIdx++]) // the base opposite reference[i]
    }
    mergedQueries.push(out.join(''))
  }

  return { mergedRef, mergedQueries }
}

/**
 * Drop insertion columns that the reads covering them do not support.
 *
 * Three details are exact, because each changes the result:
 *  - a column no read COVERS is dropped (`covering === 0` → false), even though nothing voted
 *    against it;
 *  - the threshold is `>=`, so at exactly half support the column SURVIVES;
 *  - an internal deletion still COUNTS as covering — a read spanning the position votes against
 *    the insertion rather than abstaining.
 *
 * Returns the `keep` mask over the PRE-filter columns as well, because the per-read base mapping
 * (`baseIndices`) is built from it.
 */
export function filterWeakInsertions(
  mergedRef: string,
  mergedQueries: string[],
  minSupport = 0.5,
): { ref: string; queries: string[]; keep: boolean[] } {
  const msaLen = mergedRef.length

  // Each read's covered span [firstBase … lastBase]; outside it the read is simply absent.
  const ranges: [number, number][] = mergedQueries.map((q) => {
    let first = msaLen
    for (let i = 0; i < msaLen; i++)
      if (q[i] !== '-') {
        first = i
        break
      }
    let last = -1
    for (let i = msaLen - 1; i >= 0; i--)
      if (q[i] !== '-') {
        last = i
        break
      }
    return [first, last]
  })

  const keep: boolean[] = new Array(msaLen)
  for (let col = 0; col < msaLen; col++) {
    if (mergedRef[col] !== '-') {
      keep[col] = true
      continue
    }
    let covering = 0
    let supporting = 0
    for (let qi = 0; qi < mergedQueries.length; qi++) {
      const [f, l] = ranges[qi]
      if (f <= col && col <= l) {
        covering++
        if (mergedQueries[qi][col] !== '-') supporting++
      }
    }
    keep[col] = covering === 0 ? false : supporting / covering >= minSupport
  }

  const take = (s: string) => {
    const out: string[] = []
    for (let c = 0; c < msaLen; c++) if (keep[c]) out.push(s[c])
    return out.join('')
  }

  return { ref: take(mergedRef), queries: mergedQueries.map(take), keep }
}
