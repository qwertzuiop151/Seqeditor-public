// Random sequence generator (issue #78) — the pure core.
//
// What it is for: a filler/spacer/negative-control stretch of DNA that has a stated base composition
// and is guaranteed NOT to contain the sites you are about to clone with. "Random" is the easy part;
// the useful part is the guarantees, and those already exist in this app — the codon optimizer's
// constraint layer (forbidden motifs on BOTH strands, homopolymer runs, direct repeats) is reused
// verbatim rather than re-implemented. Only the GENERATION is new here.
//
// Two properties are deliberate:
//
//   1. SEEDED. The same seed gives byte-identical output forever, so a sequence in a lab notebook can
//      be regenerated from three numbers instead of being stored. A generator whose output cannot be
//      reproduced is not usable as a documented control.
//   2. COMPOSITION-PRESERVING REPAIR. The requested GC content is realised exactly (up to rounding)
//      by building the base multiset first and shuffling it. Violations are then repaired by SWAPPING
//      two positions, never by drawing new bases — so removing a restriction site cannot quietly move
//      the GC content away from what was asked for.
//
// The finished sequence is re-scanned INDEPENDENTLY at the end and anything still present is
// reported. A self-check that trusts the repair loop's own bookkeeping can pass while being wrong;
// this is the same lesson the codon tool's avoid-sites re-scan came from (issue #15).
import { forbiddenMotifConstraint, homopolymerConstraint, repeatConstraint, type Violation } from '../codon/constraints'
import type { AvoidMotif } from '../codon/avoidMotifs'
import { gcFractionOfLength } from '../../util/dna'
import { labelMap } from '../codon/avoidMotifs'

/** The longest sequence the length field accepts. The repair is bounded in its own right (REPAIR_* below). */
export const MAX_RANDOM_BASES = 50000

export interface RandomSequenceOptions {
  length: number
  /** Target GC in percent (0-100). Realised exactly, up to one base of rounding. */
  gcPercent: number
  /** Any 32-bit integer. The same seed + options always give the same sequence. */
  seed: number
  /** Sites/motifs to keep out of the result (both strands). */
  avoid: AvoidMotif[]
  /** Longest run of one base that is allowed. 0 = do not constrain. */
  maxHomopolymer: number
  /** Shortest direct repeat that is disallowed. 0 = do not constrain. */
  minRepeat: number
}

export const DEFAULT_RANDOM_OPTIONS: Omit<RandomSequenceOptions, 'seed'> = {
  length: 500,
  gcPercent: 50,
  avoid: [],
  // 9 is the codon optimizer's default (constraints.ts defaultConstraintSet) — same number here so
  // the two tools do not disagree about what counts as a homopolymer run.
  maxHomopolymer: 9,
  minRepeat: 0,
}

export interface RandomSequenceResult {
  sequence: string
  seed: number
  /** Actual GC of the produced sequence, in percent. */
  gcPercent: number
  /** How many repair swaps were made. */
  swaps: number
  /** Violations still present in the FINISHED sequence, found by an independent re-scan. */
  unresolved: Violation[]
  /** True when the repair loop ran out of attempts (so `unresolved` may be non-empty). */
  gaveUp: boolean
}

/**
 * mulberry32 — a small, fast, well-distributed 32-bit PRNG. Chosen over `Math.random()` because the
 * whole point is reproducibility: `Math.random()` cannot be seeded, so a sequence generated with it
 * exists only as long as someone keeps the file.
 */
export function mulberry32(seed: number): () => number {
  let a = seed >>> 0
  return () => {
    a = (a + 0x6d2b79f5) >>> 0
    let t = a
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

/** A fresh seed for the "new seed" button. Not pure — kept out of the generator on purpose. */
export function newSeed(): number {
  return Math.floor(Math.random() * 0xffffffff) >>> 0
}

/** GC of a sequence in percent (0 for the empty sequence). */
/** FULL-LENGTH denominator, as a percentage. Case-insensitive since it goes through `countBases`;
 *  the inline version compared against uppercase only and read 0 % for a lowercase sequence. */
export function gcPercentOf(seq: string): number {
  return gcFractionOfLength(seq) * 100
}

const GC_BASES = ['G', 'C'] as const
const AT_BASES = ['A', 'T'] as const

/** The exact base multiset for `length` bases at `gcPercent`, before shuffling. */
function composition(length: number, gcPercent: number): string[] {
  const gcCount = Math.round((length * gcPercent) / 100)
  const atCount = length - gcCount
  const bases: string[] = []
  // Split each half as evenly as possible: G/C and A/T in equal numbers is the neutral choice, and
  // an odd count simply gives one extra of the first base.
  for (let i = 0; i < gcCount; i++) bases.push(GC_BASES[i % 2])
  for (let i = 0; i < atCount; i++) bases.push(AT_BASES[i % 2])
  return bases
}

function shuffle(bases: string[], rnd: () => number): void {
  for (let i = bases.length - 1; i > 0; i--) {
    const j = Math.floor(rnd() * (i + 1))
    ;[bases[i], bases[j]] = [bases[j], bases[i]]
  }
}

/**
 * Can a sequence of `length` bases be free of repeated stretches of `k` bases at all? It has
 * length - k + 1 stretches of k bases and there are only 4^k different ones: with more stretches
 * than that, two are the same whatever the sequence is.
 */
export function repeatLimitCanBeMet(length: number, k: number): boolean {
  if (k <= 0) return true
  return length - k + 1 <= 4 ** Math.min(k, 16)
}

/** The repair stops when this many swaps in a row have not brought the number of violations below its best. */
export const REPAIR_STALL_SWAPS = 200
/** The repair stops when it has scanned this many bases in total (a scan reads the whole sequence; about 15 million bases per second were measured, so the worst case is a little over a second). */
export const REPAIR_MAX_SCANNED_BASES = 20_000_000

/** The constraints a given options set implies, in the order they are checked. */
function buildConstraints(opts: RandomSequenceOptions) {
  const cs = []
  const motifs = opts.avoid.map((a) => a.motif).filter(Boolean)
  if (motifs.length) cs.push(forbiddenMotifConstraint(motifs, 'site', labelMap(opts.avoid)))
  if (opts.maxHomopolymer > 0) cs.push(homopolymerConstraint(opts.maxHomopolymer))
  if (opts.minRepeat > 0) cs.push(repeatConstraint(opts.minRepeat))
  return cs
}

function scan(seq: string, constraints: { violations: (s: string) => Violation[] }[]): Violation[] {
  const out: Violation[] = []
  for (const c of constraints) out.push(...c.violations(seq))
  return out.sort((a, b) => a.start - b.start)
}

/**
 * Generate a random sequence honouring the options. Deterministic in (options, seed).
 *
 * Repair strategy: while anything is violated, pick a position inside the first violation and swap it
 * with a position elsewhere that carries a DIFFERENT base. A swap always preserves the base
 * composition, so the GC content stays exactly what was requested however many repairs are needed.
 * The loop is bounded; whatever survives it is reported rather than hidden.
 */
export function generateRandomSequence(opts: RandomSequenceOptions): RandomSequenceResult {
  const length = Math.max(0, Math.min(MAX_RANDOM_BASES, Math.floor(opts.length)))
  const rnd = mulberry32(opts.seed)
  const bases = composition(length, Math.max(0, Math.min(100, opts.gcPercent)))
  shuffle(bases, rnd)

  const constraints = buildConstraints({ ...opts, length })
  let swaps = 0
  let gaveUp = false

  // WHAT THE REPAIR WORKS ON. A repeat limit that no sequence of this length can meet is left out of
  // it: nothing can be repaired, and the loop ran to its last attempt, each one a scan of the whole
  // sequence, inside the render of the window. Typing "12" into the field passes through "1": 20,000
  // scans of 5,000 bases, 4.7 s before the second digit could be typed, minutes at 50 kb (whole-app
  // review 22.11.2026). The limit is still CHECKED on the finished sequence and reported below.
  const repeatCanBeMet = repeatLimitCanBeMet(length, opts.minRepeat)
  const repairable = repeatCanBeMet ? constraints : buildConstraints({ ...opts, length, minRepeat: 0 })
  if (!repeatCanBeMet) gaveUp = true

  if (repairable.length && length > 1) {
    // Bounded by the sequence length so a long sequence gets proportionally more attempts, with a
    // floor for short ones. A violation that cannot be repaired at all (e.g. avoiding "N") would
    // otherwise spin here forever.
    const maxSwaps = Math.max(200, length * 4)
    // Two further bounds, because every attempt costs a scan of the whole sequence: the repair stops
    // when it is not getting anywhere (a limit that could be met in principle but not by swapping,
    // such as no repeated 6-mer in 4,000 bases), and when it has read REPAIR_MAX_SCANNED_BASES.
    let fewest = Infinity
    let sinceFewest = 0
    let scanned = 0
    while (swaps < maxSwaps) {
      const violations = scan(bases.join(''), repairable)
      scanned += length
      if (violations.length === 0) break
      if (violations.length < fewest) {
        fewest = violations.length
        sinceFewest = 0
      } else if (++sinceFewest >= REPAIR_STALL_SWAPS) {
        gaveUp = true
        break
      }
      if (scanned >= REPAIR_MAX_SCANNED_BASES) {
        gaveUp = true
        break
      }
      const v = violations[Math.floor(rnd() * violations.length)]
      const from = v.start + Math.floor(rnd() * Math.max(1, v.end - v.start))
      const partner = findSwapPartner(bases, from, rnd)
      if (partner < 0) {
        // Every base is identical — no swap can change anything (e.g. 100% GC with G and C only and
        // a homopolymer limit that the composition cannot satisfy). Stop rather than spin.
        gaveUp = true
        break
      }
      ;[bases[from], bases[partner]] = [bases[partner], bases[from]]
      swaps++
    }
    if (swaps >= maxSwaps) gaveUp = true
  }

  const sequence = bases.join('')
  // INDEPENDENT re-scan of the finished string — not a read of the loop's last state.
  const unresolved = scan(sequence, constraints)
  return { sequence, seed: opts.seed, gcPercent: gcPercentOf(sequence), swaps, unresolved, gaveUp: gaveUp && unresolved.length > 0 }
}

/** A random index carrying a base different from `bases[from]`, or -1 if none exists. */
function findSwapPartner(bases: string[], from: number, rnd: () => number): number {
  const n = bases.length
  const start = Math.floor(rnd() * n)
  for (let i = 0; i < n; i++) {
    const j = (start + i) % n
    if (j !== from && bases[j] !== bases[from]) return j
  }
  return -1
}

/** FASTA for the "open as a new sequence window" route (routed by the .fasta extension). */
export function toFasta(name: string, sequence: string, lineLen = 60): string {
  const lines: string[] = [`>${name}`]
  for (let i = 0; i < sequence.length; i += lineLen) lines.push(sequence.slice(i, i + lineLen))
  return lines.join('\n') + '\n'
}
