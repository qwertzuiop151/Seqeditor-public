// Top-level codon-optimization pipeline (port of engine/pipeline.py). Parse input → per-residue
// slots → run strategy on optimizable residues → stitch fixed (stop/ambiguous) codons back →
// constraint repair → analyze. Enforces the output-correctness guarantee: the optimized DNA
// re-encodes the SAME protein position-for-position (preserved stops / carried-through ambiguous).
import { splitCodons, translate, translateCodon } from './geneticCode'
import { weights, cai, type UsageTable } from './usageTable'
import { runStrategy, DEFAULT_TOP_CAI, type StrategyName, type TopCaiOptions } from './strategies'
import { repair, type ConstraintSet, type Violation } from './constraints'
import { gcByPosition, changeSummary, distributionComparison, repeatStats, type GcStats, type ChangeSummary, type DistRow, type RepeatStats } from './analysis'

// issue #17: NCBI table-11 (bacterial / plant-plastid) recognized initiator codons. A CDS may start with
// a non-ATG alternative start (GTG/TTG/…); when DNA input begins with one of these, position 0 is the
// START and must be preserved verbatim — re-encoding it to a synonymous codon (e.g. GTG->GTA) would
// silently break translation initiation. Only the FIRST codon is treated this way (an identical codon
// elsewhere is an ordinary internal residue and stays optimizable).
const START_CODONS = new Set(['ATG', 'GTG', 'TTG', 'ATT', 'ATC', 'ATA', 'CTG'])

export interface OptimizeInput {
  sequence: string
  isProtein: boolean
  table: UsageTable
  strategy: StrategyName
  seed: number | null
  constraints: ConstraintSet
  context: string
  /** Shortlist settings for the 'top_cai' strategy; ignored by the others. */
  topCai?: TopCaiOptions
}

export interface OptimizeResult {
  optimizedDna: string
  inputProtein: string
  outputProtein: string
  usedSeed: number | null
  caiBefore: number | null
  caiAfter: number | null
  gcBefore: GcStats | null
  gcAfter: GcStats
  change: ChangeSummary | null
  distribution: DistRow[]
  repeatsBefore: RepeatStats | null
  repeatsAfter: RepeatStats
  /** Mean number of codons the strategy had to choose from per residue (1.0 = no choice ever made). */
  meanChoices: number
  unresolved: Violation[]
  changedCodons: number
  /** The cost evaluations the constraint repair spent (see `ConstraintSet.maxEvaluations`). */
  repairEvaluations: number
  warnings: string[]
}

interface Slot {
  kind: 'opt' | 'fixed'
  aa?: string
  codon?: string
}

export function optimizeSequence(inp: OptimizeInput): OptimizeResult {
  const warnings: string[] = []
  let slots: Slot[]
  let remainder = ''
  let inputDna: string | null = null

  if (inp.isProtein) {
    const protein = inp.sequence.toUpperCase().replace(/\*+$/,'')
    const trailingStop = inp.sequence.toUpperCase().endsWith('*')
    slots = [...protein].map((aa) => ({ kind: 'opt' as const, aa }))
    if (trailingStop) slots.push({ kind: 'fixed', codon: 'TAA' })
  } else {
    const { codons, remainder: rem } = splitCodons(inp.sequence)
    remainder = rem
    inputDna = inp.sequence.toUpperCase()
    slots = codons.map((codon, i) => {
      const aa = translateCodon(codon)
      if (aa === '*' || aa === 'X') return { kind: 'fixed' as const, codon }
      // issue #17: preserve a recognized start codon at position 0 verbatim (see START_CODONS).
      if (i === 0 && START_CODONS.has(codon)) return { kind: 'fixed' as const, codon }
      return { kind: 'opt' as const, aa }
    })
    if (rem) warnings.push(`Trailing ${rem.length} nt do not form a complete codon; carried through unchanged.`)
  }

  const optProtein = slots.filter((s) => s.kind === 'opt').map((s) => s.aa).join('')
  const strat = runStrategy(inp.strategy, optProtein, inp.table, inp.seed, inp.topCai ?? DEFAULT_TOP_CAI)
  const optCodons = splitCodons(strat.dna).codons

  // stitch optimizable + fixed slots back in order
  const stitched: string[] = []
  const locked = new Set<number>()
  let j = 0
  slots.forEach((s, pos) => {
    if (s.kind === 'opt') stitched.push(optCodons[j++])
    else {
      stitched.push(s.codon!)
      locked.add(pos)
    }
  })

  const rep = repair(stitched.join(''), inp.constraints, weights(inp.table), locked)
  const optimizedCore = rep.dna
  const optimizedDna = optimizedCore + remainder

  // output correctness self-check
  const derivedProtein = slots.map((s) => (s.kind === 'opt' ? s.aa! : translateCodon(s.codon!))).join('')
  const outputProtein = translate(optimizedCore)
  if (outputProtein !== derivedProtein) {
    throw new Error('internal error: optimized output does not re-encode the input protein (bug).')
  }

  return {
    optimizedDna,
    inputProtein: derivedProtein,
    outputProtein,
    usedSeed: strat.usedSeed,
    caiBefore: inputDna ? cai(inp.table, inputDna) : null,
    caiAfter: cai(inp.table, optimizedDna),
    gcBefore: inputDna ? gcByPosition(inputDna) : null,
    gcAfter: gcByPosition(optimizedDna),
    change: inputDna ? changeSummary(inputDna, optimizedDna) : null,
    distribution: distributionComparison(optimizedDna, inp.table),
    // Measured on the FINISHED sequence, after constraint repair — the repair loop swaps codons of
    // its own accord, so a repeat count taken from the strategy's raw output would describe a
    // sequence the user never receives.
    repeatsBefore: inputDna ? repeatStats(inputDna) : null,
    repeatsAfter: repeatStats(optimizedDna),
    meanChoices: strat.meanChoices,
    unresolved: rep.unresolved,
    changedCodons: rep.changedCodons,
    repairEvaluations: rep.evaluations,
    warnings,
  }
}
