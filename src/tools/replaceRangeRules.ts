// The pure rules behind ToolResultApi.replaceRange (the write path of the Codon optimization and Silent mutations windows, Workspace.tsx): what a tool window may write back into the construct
// it was made from, and which primer annotations such a write takes with it. Kept out of Workspace.tsx so that they are tested without a window.
//
// Three review findings (whole-app review stage 2, 24.11. and 25.11.2026) are closed here:
//  - cs1-04 / cs2-03: a window computes its proposal from the bases the construct held when the window opened and writes it at the coordinates stored then. Tool windows are never invalidated
//    when their construct changes, so after an edit upstream (3 bases deleted) the same click wrote the old bases at the old place over a different gene: an extra Met, a lost stop.
//    A write carries the bases it was computed from (`expected`) and is refused when the construct no longer holds them there.
//  - cs1-06 / cs2-07: Apply hands over ONE stretch from the first to the last edit, so every primer annotation between two distant edits was named in the dialog and dropped although no changed
//    base lay under it. A primer is dropped only when a base that really changes lies under it.
//  - cs1-16 / cs2-08: both windows work on an upper-cased copy of the construct and hand back upper-case bases. Written as they came, a lower-case file (NCBI style) had the whole selection of
//    Codon "Replace selection" turned to upper case and Silent "Apply" every base from the first to the last edit, while the dialog said "Change 2 bases?". The case of a file is information
//    (it is kept and saved): a written base takes the case of the base at its place, per position.
// `planReplacement` is the ONE function behind a write: Workspace.replaceRange and the headless review runner (dev/whole-app-review/stage2/codon-silent) both ask it, so that no copy of these
// steps can drift from the app's own (three finding scripts used to decide on source text of Workspace.tsx for exactly that reason).
import { selectedBases, spliceRange } from '../util/rangeGeometry'
import { findInvalidatedPrimers, type AnnotationLike, type InvalidatedPrimers } from '../editor/invalidatedPrimers'

/**
 * The first base of the range [start, end] (0-based inclusive, may span the origin) that is not the base the caller expected there, as a construct position, or null when the
 * construct holds exactly the `expected` bases (case does not count). A different length counts as different at `start`.
 */
export function firstStalePosition(sequence: string, start: number, end: number, expected: string): number | null {
  // a range that no longer lies in the construct (it became shorter) holds none of the expected bases
  if (start < 0 || end < 0 || start >= sequence.length || end >= sequence.length) return start
  const live = selectedBases(sequence, { start, end }).toUpperCase()
  const want = expected.toUpperCase()
  if (live.length !== want.length) return start
  for (let i = 0; i < live.length; i++) if (live[i] !== want[i]) return (start + i) % sequence.length
  return null
}

/** The runs of consecutive bases that differ between two sequences of one length (case does not count), as 0-based inclusive ranges in ascending order. */
export function changedRuns(before: string, after: string): { start: number; end: number }[] {
  const runs: { start: number; end: number }[] = []
  let open = -1
  const n = Math.min(before.length, after.length)
  for (let i = 0; i < n; i++) {
    const differs = before[i].toUpperCase() !== after[i].toUpperCase()
    if (differs && open < 0) open = i
    if (!differs && open >= 0) {
      runs.push({ start: open, end: i - 1 })
      open = -1
    }
  }
  if (open >= 0) runs.push({ start: open, end: n - 1 })
  return runs
}

type Bucket = Record<string, AnnotationLike> | undefined

/**
 * The primer annotations that have a CHANGED base under them: those of `findInvalidatedPrimers` for each run of changed bases, together, each once. Primers over bases that stay
 * as they are, between two distant changes, stay.
 */
export function primersOverChangedBases(features: Bucket, primers: Bucket, runs: { start: number; end: number }[], seqLen: number): InvalidatedPrimers {
  const out: InvalidatedPrimers = { primerIds: [], featureIds: [], names: [] }
  const seenPrimer = new Set<string>()
  const seenFeature = new Set<string>()
  for (const run of runs) {
    const hit = findInvalidatedPrimers(features, primers, run.start, run.end, seqLen)
    // findInvalidatedPrimers lists the primers bucket first, then the features bucket, and one name per id in that order
    hit.primerIds.forEach((id, i) => {
      if (seenPrimer.has(id)) return
      seenPrimer.add(id)
      out.primerIds.push(id)
      out.names.push(hit.names[i])
    })
    hit.featureIds.forEach((id, i) => {
      if (seenFeature.has(id)) return
      seenFeature.add(id)
      out.featureIds.push(id)
      out.names.push(hit.names[hit.primerIds.length + i])
    })
  }
  return out
}

/**
 * `replacement` written in the letter case of the bases it replaces: a base written over an upper-case base is upper case, over a lower-case base lower case. A replacement of another length is
 * returned as it is (the splice refuses it).
 */
export function withCaseOfReplacedBases(replaced: string, replacement: string): string {
  if (replaced.length !== replacement.length) return replacement
  let out = ''
  for (let i = 0; i < replacement.length; i++) out += replaced[i] !== replaced[i].toUpperCase() ? replacement[i].toLowerCase() : replacement[i].toUpperCase()
  return out
}

/**
 * The construct with [start, end] (0-based inclusive, may span the origin) replaced by `replacement` in the case of the bases it replaces; null exactly where `spliceRange` says null: a range
 * outside the construct, a replacement of another length.
 */
export function spliceKeepingCase(sequence: string, start: number, end: number, replacement: string): string | null {
  return spliceRange(sequence, start, end, withCaseOfReplacedBases(selectedBases(sequence, { start, end }), replacement))
}

/** The construct a write is made against: its bases and its annotation buckets. */
export interface ReplaceTarget {
  sequence: string
  features?: Bucket
  primers?: Bucket
}

/** What a write does: the new construct, the runs of bases that really change, how many that are, and the primer annotations a changed base lies under. */
export interface ReplacementPlan {
  refused?: undefined
  next: string
  runs: { start: number; end: number }[]
  changed: number
  invalid: InvalidatedPrimers
}

/** Why a write is not done: the construct no longer holds the bases the window was made from (`position` = the first difference, 0-based), a range outside the construct, a replacement of another length. */
export type ReplacementRefusal = { refused: 'stale'; position: number } | { refused: 'outside' } | { refused: 'length' }

/**
 * Everything a write over [start, end] needs to know before it asks the user, in one place: the stale check first (so that a construct that became SHORTER than the stored range is told too, and
 * not a silent return), then the splice that keeps the case of the replaced bases, the runs of bases that really change (case does not count) and the primer annotations under them.
 */
export function planReplacement(target: ReplaceTarget, start: number, end: number, replacement: string, expected?: string): ReplacementPlan | ReplacementRefusal {
  const seq = target.sequence
  if (expected !== undefined) {
    const stale = firstStalePosition(seq, start, end, expected)
    if (stale !== null) return { refused: 'stale', position: stale }
  }
  const next = spliceKeepingCase(seq, start, end, replacement)
  if (next === null) return { refused: start < 0 || end < 0 || start >= seq.length || end >= seq.length ? 'outside' : 'length' }
  const runs = changedRuns(seq, next)
  const invalid = primersOverChangedBases(target.features, target.primers, runs, seq.length)
  const changed = runs.reduce((n, run) => n + run.end - run.start + 1, 0)
  return { next, runs, changed, invalid }
}
