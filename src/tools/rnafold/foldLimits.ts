// How long a sequence the RNA folding module accepts, and how long the calculation will take. ONE place for the number.
//
// MAX_FOLD_LENGTH: the longest sequence for which the minimum free energy AND the partition function with base-pair probabilities
// (RNAfold -p -d2 --noLP, as the web server runs it) finish in at most about 30 seconds in this code on the development PC (AMD Ryzen 7
// 9800X3D, Node 24, one thread, measured 2026-12-07 with dev/rnafold/rnafold-timing-probe.mjs on random RNA): see the table below, rounded
// down to a round number and never above 3000. The cost grows with the third power of the length, so a few more bases do not matter much
// but a typo ("3000000") would otherwise block the program for good; the calculation of anything above the limit is not started.
//
//   bases   MFE (s)   MFE + partition function (s)   peak memory of the process (MB, node itself needs about 96)
//     100     0.01       0.03                          102
//     300     0.04       0.13                          106
//   1,000     0.58       2.08                          122
//   2,000     3.96      12.91                          189
//   2,500     7.25      23.89                          245
//   2,700     8.88      29.20                          269
//   3,000    12.47      39.81                          309
// By the rule the limit would be about 2,700 (29.2 s; an earlier run of the same code, before a speed-up of the minimum free energy by about 5 %, took 30.65 s there). The agent that
// measured it set 2,500 (23.9 s); the user chose 2,000 (12.9 s) on 07.12.2026, so that the longest wait stays short also on a PC that is slower by some factor (the institute's).
// One constant to change.
// MEASUREMENT: `node --experimental-strip-types --import ./dev/node-ts/register.mjs dev/rnafold/rnafold-timing-probe.mjs 100,300,1000,2000,2500,2700,3000 mfe,pf`,
// 2026-12-07, exit code 0, random RNA, noLonelyPairs on, one child process per value; the MFE column is the MFE alone, the other column the MFE followed by the partition function
// with base-pair probabilities (what a fold in the window costs). ViennaRNA itself (C, same PC) needs 3.3 s for the MFE of 3,000 and 11.8 s for the partition function of
// 2,000 bases, so this code is about 4 times slower for the MFE and about as fast for the partition function.
// Temperature (2026-12-07, same probe with temperatures 37,60,100, two rounds alternating with the code before temperatures existed): at 37 C
// unchanged (2,000 bases 12.88 and 13.06 s against 12.96 and 13.17 s before); at another temperature the MFE is as fast (3.86 to 3.93 s at 2,000)
// and MFE + partition function take 8 to 11 % longer (1,000 bases 2.33 to 2.39 s instead of 2.11; 2,000 bases 13.94 to 14.23 s instead of 12.9 to
// 13.1), because the rescaled energies are not integers and their Boltzmann factors are computed instead of read from a table. The estimate below
// stays within that 10 %, less than the difference between two PCs; the length limit is unchanged.
import { formatNumber } from '../../util/formatNumber'

export const MAX_FOLD_LENGTH = 2000

/** The shortest sequence in which a base pair can form (a hairpin needs 3 unpaired bases between the paired ones). */
export const MIN_FOLD_LENGTH = 5

export interface FoldLengthVerdict {
  /** True when the calculation may be started. */
  allowed: boolean
  /** Why it may not be started, one sentence in scientific English for the disabled button; null when allowed. */
  reason: string | null
}

/** Pure check of a sequence length before any calculation: the module folds MIN_FOLD_LENGTH to MAX_FOLD_LENGTH bases. */
export function foldLengthVerdict(length: number): FoldLengthVerdict {
  if (!Number.isFinite(length) || length < MIN_FOLD_LENGTH) {
    return { allowed: false, reason: `At least ${MIN_FOLD_LENGTH} nt are needed to form a base pair; the selection has ${formatNumber(Math.max(0, Number.isFinite(length) ? length : 0))} nt.` }
  }
  if (length > MAX_FOLD_LENGTH) {
    return {
      allowed: false,
      reason: `The selection has ${formatNumber(length)} nt; the limit is ${formatNumber(MAX_FOLD_LENGTH)} nt. Local structure profiles longer constructs.`,
    }
  }
  return { allowed: true, reason: null }
}

/**
 * Estimated duration of the whole calculation (MFE and partition function) in seconds on the development PC, c2 n^2 + c3 n^3 fitted to the
 * measurements above. Another PC is faster or slower by a constant factor; the window shows it as an estimate ("about N s") once it is above a
 * few seconds.
 */
export function estimateFoldSeconds(length: number): number {
  const n = Math.max(0, length)
  return ESTIMATE_C2 * n * n + ESTIMATE_C3 * n * n * n
}
const ESTIMATE_C2 = 9.3e-7
const ESTIMATE_C3 = 1.15e-9
