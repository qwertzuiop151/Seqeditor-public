// Constraint / repair layer (port of codon-optimizer engine/constraints.py). A strategy proposes a
// sequence; this layer detects violations (GC window, forbidden motifs incl. restriction sites,
// homopolymers, repeats) and repairs them by locally re-selecting SYNONYMOUS codons, preferring
// swaps that fix the violation while keeping the relative-adaptiveness weight (and thus CAI) high.
// The encoded protein is never changed. Deterministic given the same inputs.
import { synonymousCodons, translateCodon, splitCodons } from './geneticCode'
import { gcFractionOfLength, revComp } from '../../util/dna'

const IUPAC: Record<string, string> = {
  A: 'A', C: 'C', G: 'G', T: 'T', R: '[AG]', Y: '[CT]', S: '[GC]', W: '[AT]', K: '[GT]',
  M: '[AC]', B: '[CGT]', D: '[AGT]', H: '[ACT]', V: '[ACG]', N: '[ACGT]',
}

// Shared IUPAC reverse complement (src/util/dna.ts) — this file had its own partial table.
export const reverseComplement = revComp
function iupacToRegex(site: string): string {
  return site.toUpperCase().split('').map((b) => IUPAC[b] ?? b.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('')
}
/** FULL-LENGTH denominator -- see `countBases` for why the app holds two GC semantics. */
export const gcFraction = gcFractionOfLength

export interface Violation {
  kind: string
  start: number
  end: number
  detail: string
}
export interface Constraint {
  violations: (dna: string) => Violation[]
}

export function forbiddenMotifConstraint(
  motifs: string[],
  kind = 'motif',
  labels: Record<string, string> = {},
): Constraint {
  const patterns: { motif: string; re: RegExp }[] = []
  for (const raw of motifs) {
    const motif = raw.toUpperCase().trim()
    if (!motif) continue
    // A motif written as RNA (AAUAAA, GGUCUC) is read as DNA: U is T. The picker accepts the letter, and the pattern held a literal U, which no base of a construct is, so the top-strand
    // pattern never matched and the reverse complement matched the opposite strand ("No AAUAAA site" with AATAAA in the sequence; review finding cs1-09 = cs2-13). The label key stays as typed.
    const searched = motif.replace(/U/g, 'T')
    patterns.push({ motif, re: new RegExp(iupacToRegex(searched), 'g') })
    const rc = reverseComplement(searched)
    if (rc !== searched) patterns.push({ motif, re: new RegExp(iupacToRegex(rc), 'g') })
  }
  return {
    violations(dna) {
      const out: Violation[] = []
      const seen = new Set<string>()
      for (const { motif, re } of patterns) {
        re.lastIndex = 0
        let m: RegExpExecArray | null
        while ((m = re.exec(dna))) {
          const key = `${motif}:${m.index}`
          if (!seen.has(key)) {
            seen.add(key)
            out.push({ kind, start: m.index, end: m.index + m[0].length, detail: `${labels[motif] ?? motif} (${motif})` })
          }
          if (m.index === re.lastIndex) re.lastIndex++ // avoid zero-width loop
        }
      }
      return out
    },
  }
}

// Exported since 2026-07-28: the random sequence generator (issue #78) screens its output with the
// SAME homopolymer definition, so both tools agree on what a run is instead of each having a copy.
export function homopolymerConstraint(maxRun = 9): Constraint {
  const re = new RegExp(`(A{${maxRun + 1},}|C{${maxRun + 1},}|G{${maxRun + 1},}|T{${maxRun + 1},})`, 'g')
  return {
    violations(dna) {
      const out: Violation[] = []
      let m: RegExpExecArray | null
      re.lastIndex = 0
      while ((m = re.exec(dna))) {
        out.push({ kind: 'homopolymer', start: m.index, end: m.index + m[0].length, detail: `${m[0][0]}x${m[0].length} run` })
      }
      return out
    },
  }
}

export function repeatConstraint(minLen = 15): Constraint {
  return {
    violations(dna) {
      if (dna.length < 2 * minLen) return []
      const out: Violation[] = []
      const seen = new Map<string, number>()
      for (let i = 0; i <= dna.length - minLen; i++) {
        const kmer = dna.slice(i, i + minLen)
        if (seen.has(kmer)) out.push({ kind: 'repeat', start: i, end: i + minLen, detail: `direct repeat of ${minLen}-mer` })
        else seen.set(kmer, i)
      }
      return out
    },
  }
}

/**
 * Inverted-repeat / hairpin constraint — the DNA-synthesis "secondary structure" screen (the same
 * factor a synthesis vendor, e.g. GeneArt, rejects a fragment for). Flags a stem of >= `minStem` bases
 * whose reverse-complement occurs downstream within a loop of <= `maxLoop` nt, i.e. a stem-loop the
 * single strand can fold into. Repair (synonymous codon swaps over the stem) breaks the exact
 * complementarity without changing the protein. Uses this module's `reverseComplement()`.
 */
export function invertedRepeatConstraint(minStem = 10, maxLoop = 50): Constraint {
  return {
    violations(dna) {
      const n = dna.length
      const out: Violation[] = []
      // PERFORMANCE (2026-07-25 review §16.1). This is the dominant cost of the whole optimizer —
      // profiled at 3.23 ms per full scan on 3 kb versus 0.30 / 0.34 / 0.01 for the other three
      // constraints — because the naive form sliced up to `maxLoop + 1` substrings for EVERY
      // position (3 000 × 51 ≈ 153 000 allocations per scan), and `repair` runs hundreds of scans.
      //
      // Same answer, indexed: build each stem-length k-mer's start positions ONCE (n slices), then
      // look the reverse complement up directly. `positions` is ascending by construction, so a
      // binary search for the first entry >= `from` reproduces exactly what the old inner loop
      // found by scanning upward — the FIRST j in the window, hence the same `loop` value in the
      // detail string. Output is byte-identical; only the work is smaller (verified by an
      // equivalence test over random and repetitive sequences).
      const byKmer = new Map<string, number[]>()
      for (let j = 0; j + minStem <= n; j++) {
        const kmer = dna.slice(j, j + minStem)
        const at = byKmer.get(kmer)
        if (at) at.push(j)
        else byKmer.set(kmer, [j])
      }
      /** Smallest entry of the ascending `positions` that is >= `from`, or -1. */
      const firstAtLeast = (positions: number[], from: number): number => {
        let lo = 0
        let hi = positions.length - 1
        let found = -1
        while (lo <= hi) {
          const mid = (lo + hi) >> 1
          if (positions[mid] >= from) {
            found = positions[mid]
            hi = mid - 1
          } else {
            lo = mid + 1
          }
        }
        return found
      }
      for (let i = 0; i + minStem <= n; i++) {
        const rc = reverseComplement(dna.slice(i, i + minStem))
        const from = i + minStem
        const to = Math.min(n - minStem, i + minStem + maxLoop)
        const positions = byKmer.get(rc)
        if (positions) {
          const j = firstAtLeast(positions, from)
          if (j !== -1 && j <= to) {
            out.push({
              kind: 'hairpin',
              start: i,
              end: i + minStem,
              detail: `stem-loop: ${minStem}-bp inverted repeat, loop ${j - (i + minStem)} nt`,
            })
            // NOTE: the old code had a `break` here, which exited the INNER j-loop (stop at the
            // first partner for this stem) and then carried on with the next i. There is no inner
            // loop any more — the binary search already yields that first partner — so a `break`
            // here would exit the OUTER loop and silently report only the first hairpin in the
            // whole sequence. Deliberately absent.
          }
        }
      }
      return out
    },
  }
}

/**
 * Local (windowed) GC constraint — the synthesis "GC content" screen at sub-sequence resolution. The
 * whole-sequence `gc` window can pass while a local patch is GC-extreme (high GC → strong secondary
 * structure during synthesis; very low GC → low-complexity). Slides a `windowBp` window and flags any
 * window outside [`gcMin`, `gcMax`]; overlapping bad windows are merged into one region so repair fixes
 * one patch at a time. Defaults are deliberately permissive (0.1..0.8) so normal plant-organelle
 * AT-richness is NOT flagged — only true extremes; tighten per synthesis vendor if needed.
 */
export function localGcConstraint(windowBp = 50, gcMin = 0.1, gcMax = 0.8, step = 3): Constraint {
  return {
    violations(dna) {
      const n = dna.length
      if (n < windowBp) return []
      const bad = new Uint8Array(n)
      for (let i = 0; i + windowBp <= n; i += step) {
        const g = gcFraction(dna.slice(i, i + windowBp))
        if (g < gcMin || g > gcMax) for (let k = i; k < i + windowBp; k++) bad[k] = 1
      }
      const out: Violation[] = []
      let start = -1
      for (let i = 0; i <= n; i++) {
        if (i < n && bad[i]) {
          if (start < 0) start = i
        } else if (start >= 0) {
          const g = gcFraction(dna.slice(start, i))
          out.push({
            kind: 'local_gc',
            start,
            end: i,
            detail: `local GC ${(g * 100).toFixed(0)}% outside [${gcMin}, ${gcMax}] over ${i - start} nt`,
          })
          start = -1
        }
      }
      return out
    },
  }
}

export interface GCWindow {
  gcMin: number
  gcMax: number
}
/**
 * The work one repair may spend in the window, in cost evaluations (`ConstraintSet.maxEvaluations`). Measured at the 3,000 bp the window accepts (25.11.2026): a coding sequence
 * with an avoid list of four to six enzymes needs 12 to 202 evaluations (60 to 400 ms), a tandem repeat of 100 copies of a 30 bp unit, where hundreds of repeats can each be fixed, 16,000
 * to 18,000 (24 s, about 1.5 ms each). 1,500 is more than seven times what a coding sequence needed and keeps the worst case at about the 2.7 s the size cap
 * (`MAX_OPTIMIZE_BASES`) was calibrated for.
 */
export const MAX_REPAIR_EVALUATIONS = 1500

export interface ConstraintSet {
  gc: GCWindow | null
  positional: Constraint[]
  maxIterations: number
  /**
   * The most COST EVALUATIONS one repair spends (an evaluation is a scan of the whole sequence by every positional constraint, which is what trying one synonymous swap costs).
   * `maxIterations` bounds the swaps made, not the work: each swap is found by trying every synonym of the codons under a violation, and the repair used to stop at the first violation
   * that no swap lowered, which was all that kept an input of hundreds of fixable repeats at under a second. Since it tries the next violation instead, the work needs its own bound,
   * counted, not timed (the result stays the same for the same input). A swap of the global GC repair counts as one evaluation: it is found without a scan, but the scan that checks
   * what it changed follows it. Absent: no limit.
   */
  maxEvaluations?: number
}

export interface RepairResult {
  dna: string
  changedCodons: number
  iterations: number
  unresolved: Violation[]
  /** The cost evaluations the repair spent, the swaps of the global GC repair included (see `ConstraintSet.maxEvaluations`). */
  evaluations: number
}

function positionalCost(constraints: Constraint[], dna: string): number {
  let c = 0
  for (const con of constraints) for (const v of con.violations(dna)) c += v.end - v.start
  return c
}
function codonsOverlapping(start: number, end: number): number[] {
  const first = Math.floor(start / 3)
  const last = Math.floor((end - 1) / 3)
  const r: number[] = []
  for (let i = first; i <= last; i++) r.push(i)
  return r
}

/** Greedy repair (spec 7). `weights` and `locked` guide/limit synonymous swaps. */
export function repair(
  dna: string,
  cs: ConstraintSet,
  weights: Record<string, number>,
  locked: Set<number> = new Set(),
): RepairResult {
  const { codons, remainder } = splitCodons(dna)
  if (remainder) throw new Error('repair() expects whole codons')
  let changed = 0
  let iteration = 0
  // Violations no single synonymous swap lowers (a repeat of Met codons, which have no synonym; an AT-rich start that one swap cannot lift), with the codons they cover when that
  // was found: the next one is tried instead of giving up, and one is not tried again until the codons it covers change.
  const stuck = new Set<string>()
  const work = { spent: 0, limit: cs.maxEvaluations ?? Infinity }
  // The violations of the sequence a GC swap was tried on: when that swap is taken they are the violations of the next turn, which then needs no scan of its own.
  let carried: { dna: string; violations: Violation[] } | null = null

  for (iteration = 1; iteration <= cs.maxIterations; iteration++) {
    const current = codons.join('')
    const posPairs = carried && carried.dna === current ? carried.violations : cs.positional.flatMap((c) => c.violations(current))
    carried = null
    posPairs.sort((a, b) => a.start - b.start || a.end - b.end)
    const gcV = gcGlobalViolation(cs.gc, current)
    if (posPairs.length === 0 && !gcV) break

    let progress = false
    // The LEFTMOST violation that a swap can lower. It used to be the leftmost, full stop: when no swap lowered that one, the whole repair stopped, and every later violation,
    // forbidden sites a swap could remove among them, stayed and was reported as "not removable" (review finding cs1-08 = cs2-05).
    for (const v of posPairs) {
      if (work.spent >= work.limit) break
      const covered = codonsOverlapping(v.start, v.end)
      const key = `${v.kind}:${v.start}:${v.end}:${covered.map((i) => codons[i] ?? '').join('')}`
      if (stuck.has(key)) continue
      const fix = bestPositionalFix(codons, v, cs.positional, weights, locked, work)
      if (fix) {
        codons[fix.idx] = fix.codon
        changed++
        progress = true
        break
      }
      stuck.add(key)
    }
    // The global GC window is repaired when no positional swap lowered anything: no violation is left, or each one that is left is stuck. It used to be repaired only when none was
    // left, so a violation that no swap lowers (a run of Met codons) kept the GC of the whole sequence out of its window for good, the same shape as cs1-08 (side finding of its review).
    // The swap is taken only when it adds no positional violation (the cost of the sequence does not rise): a swap that did was mended by the positional repair at the next turn, often by
    // putting the old codon back, and the two went round until the work was spent (measured 25.11.2026: hundreds of changed codons for a GC that did not move). Each swap tried counts as one
    // evaluation, so the bound on the work holds for the GC swaps too.
    if (!progress && gcV) {
      const baseline = posPairs.reduce((sum, v) => sum + (v.end - v.start), 0)
      let tried = 0
      for (const fix of rankedGcFixes(codons, cs.gc!, weights, locked)) {
        if (work.spent >= work.limit || tried++ >= GC_FIX_TRIES) break
        const trial = codons.slice()
        trial[fix.idx] = fix.codon
        const trialDna = trial.join('')
        const trialViolations = cs.positional.flatMap((c) => c.violations(trialDna))
        work.spent++
        if (trialViolations.reduce((sum, v) => sum + (v.end - v.start), 0) <= baseline) {
          codons[fix.idx] = fix.codon
          changed++
          progress = true
          carried = { dna: trialDna, violations: trialViolations }
          break
        }
      }
    }
    if (!progress) break
  }

  const final = codons.join('')
  const unresolved = cs.positional.flatMap((c) => c.violations(final))
  const gcV = gcGlobalViolation(cs.gc, final)
  if (gcV) unresolved.push(gcV)
  return { dna: final, changedCodons: changed, iterations: iteration, unresolved, evaluations: work.spent }
}

function gcGlobalViolation(gc: GCWindow | null, dna: string): Violation | null {
  if (!gc || !dna) return null
  const g = gcFraction(dna)
  if (g < gc.gcMin || g > gc.gcMax) return { kind: 'gc_global', start: 0, end: dna.length, detail: `GC ${g.toFixed(3)} outside [${gc.gcMin}, ${gc.gcMax}]` }
  return null
}

function bestPositionalFix(
  codons: string[],
  v: Violation,
  positional: Constraint[],
  weights: Record<string, number>,
  locked: Set<number>,
  work: { spent: number } = { spent: 0 },
): { idx: number; codon: string } | null {
  const evaluate = (dna: string) => {
    work.spent++
    return positionalCost(positional, dna)
  }
  // the cost of the sequence as it is, asked only when a swap exists to compare with: a violation over codons that have no synonym (Met, Trp) or are locked costs nothing to give up on
  let baseline: number | null = null
  let best: { cost: number; w: number; idx: number; codon: string } | null = null
  for (const idx of codonsOverlapping(v.start, v.end)) {
    if (idx >= codons.length || locked.has(idx)) continue
    const aa = translateCodon(codons[idx])
    for (const syn of synonymousCodons(aa)) {
      if (syn === codons[idx]) continue
      baseline ??= evaluate(codons.join(''))
      const trial = codons.slice()
      trial[idx] = syn
      const cost = evaluate(trial.join(''))
      if (cost < baseline) {
        const cand = { cost, w: weights[syn] ?? 0, idx, codon: syn }
        if (!best || cand.cost < best.cost || (cand.cost === best.cost && cand.w > best.w) || (cand.cost === best.cost && cand.w === best.w && cand.codon < best.codon)) {
          best = cand
        }
      }
    }
  }
  return best ? { idx: best.idx, codon: best.codon } : null
}

/**
 * How many swaps, best first, one step of the GC repair tries before it gives up: a swap is taken only when it adds no positional violation. Measured 25.11.2026 over 9,704 steps of 60
 * repairs (1,000 codons, GC to be raised or lowered, a run of Met codons in front): 46 % of the steps took the first swap, 95 % one of the first 9, the most any step needed was 23, and the
 * 28 steps that took none ran out of swaps (the window cannot be reached with this protein), none of tries. The result was the same with 40, 150 and 400.
 */
const GC_FIX_TRIES = 40

/**
 * Every synonymous swap that moves the GC of the whole sequence towards its window without leaving it on the other side, BEST FIRST: the higher weight, then the larger step, then the
 * codon in alphabetical order, then the codon nearer the start. The first of them is the one swap the repair always took.
 */
function rankedGcFixes(
  codons: string[],
  gc: GCWindow,
  weights: Record<string, number>,
  locked: Set<number>,
): { idx: number; codon: string }[] {
  const dna = codons.join('')
  const cur = gcFraction(dna)
  const total = dna.length
  const needLower = cur > gc.gcMax
  let gcCount = 0
  for (const b of dna) if (b === 'G' || b === 'C') gcCount++
  const ranked: { w: number; delta: number; idx: number; codon: string }[] = []
  for (let idx = 0; idx < codons.length; idx++) {
    if (locked.has(idx)) continue
    const codon = codons[idx]
    const curGc = countGc(codon)
    for (const syn of synonymousCodons(translateCodon(codon))) {
      if (syn === codon) continue
      const delta = countGc(syn) - curGc
      if (delta === 0) continue
      if (needLower && delta >= 0) continue
      if (!needLower && delta <= 0) continue
      const newGc = (gcCount + delta) / total
      if (needLower && newGc < gc.gcMin) continue
      if (!needLower && newGc > gc.gcMax) continue
      ranked.push({ w: weights[syn] ?? 0, delta: Math.abs(delta), idx, codon: syn })
    }
  }
  ranked.sort((a, b) => b.w - a.w || b.delta - a.delta || (a.codon < b.codon ? -1 : a.codon > b.codon ? 1 : 0) || a.idx - b.idx)
  return ranked
}

function countGc(s: string): number {
  let n = 0
  for (const b of s) if (b === 'G' || b === 'C') n++
  return n
}

export function defaultConstraintSet(context: string): ConstraintSet {
  const gc: GCWindow = context === 'chloroplast' || context === 'plant_mitochondrion'
    ? { gcMin: 0.2, gcMax: 0.55 }
    : { gcMin: 0.25, gcMax: 0.7 }
  return {
    gc,
    positional: [
      homopolymerConstraint(9),
      repeatConstraint(15),
      // The DNA-synthesizability screen (mirrors the factors a vendor like GeneArt checks:
      // GC content, repeats, homopolymers, secondary structure). Homopolymers + direct repeats +
      // global/local GC are above; this adds inverted-repeat/hairpin (secondary structure).
      invertedRepeatConstraint(10, 50),
      localGcConstraint(50, 0.1, 0.8),
    ],
    maxIterations: 1000,
    maxEvaluations: MAX_REPAIR_EVALUATIONS,
  }
}
