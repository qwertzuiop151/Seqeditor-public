// Where does a read sit on a CIRCULAR reference, and does it cross the origin?
//
// NOT USED BY THE ALIGNER SINCE 2026-11-03. The anchor-chain core (anchorChain.ts, anchoredAlign.ts)
// chains a read in doubled coordinates and lays it onto the construct's axis itself; the majority
// vote below picked a start off by the indel size whenever a whole-plasmid read carried a large
// indel (review §7, 3 of 5 start points wrong). Kept because two measuring instruments
// (dev/align-verify/origin-spanning-read-coverage.mjs, real-sanger-archive-census.mjs) use it to say
// whether a read crosses the origin, and its own tests stay as the record of what it does.
//
// A plasmid has no natural first base. An assembler cuts the circle wherever its algorithm ends up;
// the map was cut somewhere else. Aligned linearly, the two then disagree spectacularly while being
// the same molecule — measured on pDC011: a whole-plasmid assembly and the map are both 10896 bp and
// 100 % identical, yet the linear alignment reported 72.9 % identity and hung 2948 bases off the end.
//
// Finding the offset does NOT need another alignment. Laying the reference out twice and aligning
// against that is the textbook move and it is unaffordable here: 10896 x 21792 cells is ~712 MB of
// traceback for ONE read. Exact k-mer anchors answer the same question in milliseconds, and when
// they find nothing the caller simply keeps the old behaviour.

/** Sample this many probes along the read, each of this length. */
const PROBES = 9
const PROBE_LEN = 25

/** How many probes must agree on the same offset before it is believed. */
const MIN_AGREEING = 3

export interface OriginFit {
  /** Read base index that lands on reference position 0 — i.e. rotate the read left by this much. */
  rotation: number
  /** Reference position (0-based) the UNROTATED read starts at. */
  startsAt: number
  /** How many probes agreed. */
  support: number
}

/**
 * Find where `read` starts on the circular `reference`, using exact anchors.
 *
 * Returns null when the anchors do not agree — an honest "cannot tell", which the caller must treat
 * as "leave the read alone" rather than guessing. A read with too many differences (a bad Sanger
 * read, a genuinely different construct) lands here, and that is correct: rotating on a coincidence
 * would be worse than not rotating at all.
 */
export function findCircularOffset(reference: string, read: string): OriginFit | null {
  const refLen = reference.length
  if (refLen === 0 || read.length < PROBE_LEN) return null

  const votes = new Map<number, number>()
  for (let p = 0; p < PROBES; p++) {
    const at = Math.floor((read.length - PROBE_LEN) * (p / (PROBES - 1 || 1)))
    const probe = read.slice(at, at + PROBE_LEN)
    if (probe.length < PROBE_LEN) continue
    const hit = reference.indexOf(probe)
    if (hit < 0) continue
    // A second occurrence means the probe is in a repeat — it cannot pin an offset, so drop it.
    if (reference.indexOf(probe, hit + 1) >= 0) continue
    // Offset of the read's FIRST base, wrapped into the circle.
    const start = ((hit - at) % refLen + refLen) % refLen
    votes.set(start, (votes.get(start) ?? 0) + 1)
  }

  let best = -1
  let bestVotes = 0
  for (const [start, n] of votes) {
    if (n > bestVotes) {
      bestVotes = n
      best = start
    }
  }
  if (best < 0 || bestVotes < MIN_AGREEING) return null

  return { rotation: (refLen - best) % refLen, startsAt: best, support: bestVotes }
}

/**
 * How far a rotated alignment's START is from where the read really begins, read off the alignment
 * itself (issue #145). Leading columns where the REFERENCE is a gap are read bases hanging off the
 * front: the true start lies that many bases EARLIER (negative). Leading columns where the READ is a
 * gap are reference bases the read never reached: the true start lies that many bases LATER
 * (positive). 0 when the alignment starts on a matched column.
 */
export function startMisplacement(refAligned: string, queryAligned: string): number {
  let i = 0
  if (refAligned[0] === '-') {
    while (i < refAligned.length && refAligned[i] === '-') i++
    return -i
  }
  if (queryAligned[0] === '-') {
    while (i < queryAligned.length && queryAligned[i] === '-') i++
    return i
  }
  return 0
}

/** Rotate a string left by `n` — the read re-cut so that it starts where the reference does. */
export function rotate(seq: string, n: number): string {
  if (!seq.length) return seq
  const k = ((n % seq.length) + seq.length) % seq.length
  return seq.slice(k) + seq.slice(0, k)
}

/**
 * Does this read need re-cutting? Only when it would otherwise run past the end of the reference,
 * i.e. it crosses the origin. A read sitting comfortably inside the reference is left EXACTLY as it
 * was — that is what keeps every Sanger result identical to what the Python backend produced.
 */
export function crossesOrigin(fit: OriginFit, readLength: number, refLength: number): boolean {
  return fit.startsAt + readLength > refLength
}

/**
 * Re-express a pairwise alignment that was computed against a ROTATED reference in the reference's
 * OWN frame, by cutting it at the origin.
 *
 * The rule (2026-08-18, issue #106): "an origin-spanning read should be split exactly where
 * the origin splits it in the real plasmid — and the cut is made AFTER aligning, so everything is
 * cut along one line." That is what this does, and the order is the whole point:
 *
 *  1. the read is aligned against the reference rotated to the read's own start, so it is
 *     CONTIGUOUS and costs no gaps (rotating the READ instead put its two halves at opposite ends
 *     of a linear reference, and the aligner bought its way out with 87 gap columns — issue #106);
 *  2. the finished alignment is then cut at the one column where the rotated reference passes the
 *     origin, and the two pieces are swapped back into reference order.
 *
 * The result: the read's bases sit at both ends of the axis with the untouched middle between
 * them, every read is cut along the SAME line, and the reference row still spells the whole
 * construct exactly once.
 *
 * `refBasesBeforeOrigin` is how many reference bases the rotated frame holds before it wraps, i.e.
 * `reference.length - fit.startsAt`. `rotation` comes back because the display order of the read's
 * bases is rotated by exactly the number of its bases that ended up in the trailing piece, and
 * `baseIndices` has to undo that to point at the right trace base.
 */
export function cutAlignmentAtOrigin(
  refAligned: string,
  queryAligned: string,
  refBasesBeforeOrigin: number,
): { refAligned: string; queryAligned: string; rotation: number } {
  if (refBasesBeforeOrigin <= 0) return { refAligned, queryAligned, rotation: 0 }
  let seen = 0
  let cut = -1
  for (let i = 0; i < refAligned.length; i++) {
    if (refAligned[i] === '-') continue
    seen++
    if (seen === refBasesBeforeOrigin) { cut = i + 1; break }
  }
  if (cut < 0) return { refAligned, queryAligned, rotation: 0 }
  // An insertion column sitting ON the seam belongs to the piece BEFORE it: those bases were read
  // before the origin was crossed. Leaving them on the other side would move them across the whole
  // construct.
  while (cut < refAligned.length && refAligned[cut] === '-') cut++

  let rotation = 0
  for (let i = 0; i < cut; i++) if (queryAligned[i] !== '-') rotation++

  return {
    refAligned: refAligned.slice(cut) + refAligned.slice(0, cut),
    queryAligned: queryAligned.slice(cut) + queryAligned.slice(0, cut),
    rotation,
  }
}
