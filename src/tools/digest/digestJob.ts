// One search of the Digest window, as pure data: what to compute and from which cut positions.
//
// Both searches (the digests of ONE plasmid ranked by their band pattern, and the digests that tell
// SEVERAL plasmids apart) go through combinations of enzymes, and the number of combinations grows
// steeply with "Enzymes per digest" (up to 3). Stated as data, a search can run
// here on the main thread when it is small and in a worker when it is not (`useDigestJob.ts`,
// `digestWorker.ts`): the same function either way, so the answer is the same.
//
// No React, no store, no cut-site cache in this module or in what it imports for the search itself.
import { clampComboSize, findBestDigests, type DigestCombo, type DigestOptions } from './digestModel'
import { compareDigestsFromPositions, type CompareResult, type PlasmidShape } from './comparator'

export type DigestJob =
  | { kind: 'plan'; positions: Record<string, number[]>; seqLen: number; circular: boolean; opts: DigestOptions }
  | { kind: 'compare'; plasmids: PlasmidShape[]; positions: Record<string, number[]>[]; opts: DigestOptions }

export type DigestJobResult = DigestCombo[] | CompareResult

/** The search itself. */
export function runDigestJobNow(job: DigestJob): DigestJobResult {
  return job.kind === 'plan'
    ? findBestDigests(job.positions, job.seqLen, job.opts, job.circular)
    : compareDigestsFromPositions(job.plasmids, job.positions, job.opts)
}

/** n choose k, as a plain number (large values lose digits, which does not matter for a size estimate). */
function choose(n: number, k: number): number {
  if (k < 0 || k > n) return 0
  let r = 1
  for (let i = 1; i <= k; i++) r = (r * (n - k + i)) / i
  return r
}

/**
 * How many combinations the search may have to look at, at most: the combinations of the cutting
 * enzymes over the range of enzymes per digest, once per plasmid. The search for one plasmid usually
 * reaches far fewer (it drops what cannot pass, see `findBestDigests`), but settings that reject
 * nothing make it reach them all, so the upper bound is what decides where the search runs.
 */
export function digestJobSize(job: DigestJob): number {
  const [lo, hi] = clampComboSize(job.opts.comboSize)
  const cutting =
    job.kind === 'plan'
      ? Object.values(job.positions).filter((p) => p.length > 0).length
      : new Set(job.positions.flatMap((m) => Object.keys(m).filter((e) => m[e].length > 0))).size
  let combos = 0
  for (let k = lo; k <= hi; k++) combos += choose(cutting, k)
  return combos * (job.kind === 'plan' ? 1 : job.plasmids.length)
}

/**
 * Up to this size a search runs at once on the main thread, as every search did before; above it, in
 * a worker. Measured 22.11.2026 (`dev/whole-app-review/packet2/digest-enumeration-cost-by-enzymes-per-digest.mjs`):
 * a combination costs 2 to 5 microseconds when none can be dropped, so 100 000 are at most half a
 * second. One to two enzymes per digest (the default) are 1 500 to 5 000; one to three are 25 000 to
 * 180 000; five are 3 to 90 million.
 */
export const DIGEST_JOB_INLINE_MAX = 100_000

export const digestJobIsLarge = (job: DigestJob): boolean => digestJobSize(job) > DIGEST_JOB_INLINE_MAX
