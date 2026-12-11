// The operations that rewrite a coding sequence without changing its protein: `codon` (codon optimization with the constraint repair of the Codon window) and `silent-mutations`
// (the smallest base changes that remove a site, introduce a site or move the GC content). Both read a coding sequence given as bases (in frame, 5' to 3'), or cut from a construct.
import { BadRequestError, NoResultError, type HeadlessOperation, type Shape } from './headlessContract'
import { CONSTRUCT_REF_SHAPE, loadConstruct, type ConstructRef } from './headlessConstructModel'

interface CodingSource {
  sequence?: string
  construct?: ConstructRef
  feature?: string
  range?: number[]
}

const CODING_SOURCE_SHAPE: { [key: string]: Shape } = { 'sequence?': 'string', 'construct?': CONSTRUCT_REF_SHAPE, 'feature?': 'string', 'range?': ['integer'] }

const CODING_SOURCE_NOTE =
  'The coding sequence is "sequence" (bases in frame, 5\' to 3\') or a stretch of a "construct" named by "feature" (the exact name of one annotation; a feature on the minus strand is read as its reverse complement) or by "range" ([first, last], 1-based, inclusive).'

/** The coding bases of a request, and what they were cut from. */
async function codingBasesOf(src: CodingSource): Promise<{ bases: string; from: string }> {
  if ((src.sequence === undefined) === (src.construct === undefined)) throw new BadRequestError('give exactly one of "sequence" and "construct"')
  if (src.sequence !== undefined) {
    const bases = src.sequence.replace(/\s+/g, '').toUpperCase().replace(/U/g, 'T')
    if (!bases) throw new BadRequestError('"sequence" is empty')
    return { bases, from: 'sequence' }
  }
  const c = await loadConstruct(src.construct as ConstructRef, 'construct')
  const { selectedBases } = await import('../util/rangeGeometry')
  const { revComp } = await import('../util/dna')
  const { asOveArray } = await import('../ove/collections')
  let start: number
  let end: number
  let reverse = false
  if (src.feature !== undefined) {
    type A = { name?: string; start: number; end: number; strand?: number; forward?: boolean }
    const hits = [...asOveArray<A>(c.sequenceData.features), ...asOveArray<A>(c.sequenceData.primers)].filter((f) => f.name === src.feature)
    if (hits.length !== 1) throw new BadRequestError(`${hits.length} annotations of the construct are named "${src.feature}" (exactly one is needed; use "range")`)
    ;({ start, end } = hits[0])
    reverse = hits[0].strand === -1 || hits[0].forward === false
  } else if (src.range && src.range.length === 2) {
    start = src.range[0] - 1
    end = src.range[1] - 1
    if (start < 0 || end < 0 || start >= c.sequence.length || end >= c.sequence.length) throw new BadRequestError(`the range ${src.range.join('..')} lies outside the construct (1..${c.sequence.length})`)
  } else throw new BadRequestError('with "construct", give "feature" or "range" ([first, last])')
  const raw = selectedBases(c.sequence.toUpperCase(), { start, end })
  return { bases: reverse ? revComp(raw) : raw, from: `${c.name} ${start + 1}..${end + 1}${reverse ? ' (reverse complement)' : ''}` }
}

interface CodonRequest extends CodingSource {
  isProtein?: boolean
  context?: 'chloroplast' | 'plant_mitochondrion'
  usageTable?: { translationTable: number; counts: Record<string, number>; provenance?: Record<string, unknown> }
  strategy?: 'max_cai' | 'frequency_matched' | 'top_cai'
  seed?: number
  topCai?: { wMin?: number; topN?: number | null; uniform?: boolean }
  avoid?: string[]
  ignoreSizeLimit?: boolean
}

export const codonOperation: HeadlessOperation = {
  name: 'codon',
  summary: 'Optimizes a coding sequence for a codon usage table (maximum CAI, frequency-matched or top-CAI strategy) with the repair of homopolymers, repeats, hairpins, GC windows and chosen sites, keeping the protein.',
  stable: true,
  request: {
    ...CODING_SOURCE_SHAPE,
    'isProtein?': 'boolean',
    'context?': 'enum:chloroplast,plant_mitochondrion',
    'usageTable?': { translationTable: 'integer', counts: { '*': 'number' }, 'provenance?': { '*': 'any' } },
    'strategy?': 'enum:max_cai,frequency_matched,top_cai',
    'seed?': 'integer',
    'topCai?': { 'wMin?': 'number', 'topN?': 'integer|null', 'uniform?': 'boolean' },
    'avoid?': ['string'],
    'ignoreSizeLimit?': 'boolean',
  },
  response: {
    source: 'string',
    context: 'string',
    strategy: 'enum:max_cai,frequency_matched,top_cai',
    optimizedDna: 'string',
    inputProtein: 'string',
    outputProtein: 'string',
    proteinUnchanged: 'boolean',
    seed: 'integer|null',
    caiBefore: 'number|null',
    caiAfter: 'number|null',
    gcBefore: { gc: 'number', gc1: 'number', gc2: 'number', gc3: 'number' },
    gcAfter: { gc: 'number', gc1: 'number', gc2: 'number', gc3: 'number' },
    codonsChanged: 'integer',
    codonsCompared: 'integer',
    repeatsAfter: { longest: 'integer', repeatedUnits: 'integer' },
    meanChoices: 'number',
    unresolved: [{ kind: 'string', start: 'integer', end: 'integer', detail: 'string' }],
    repairEvaluations: 'integer',
    warnings: ['string'],
  },
  example: { construct: { file: 'src/fixtures/headless/synthetic-plasmid-a.gb' }, feature: 'reporter CDS', strategy: 'max_cai' },
  notes: [
    CODING_SOURCE_NOTE,
    '"isProtein": true reads "sequence" as amino acids (a trailing * is the stop). "context" chooses the shipped usage table ("chloroplast", the default: tobacco chloroplast; "plant_mitochondrion": tobacco mitochondrion); "usageTable" gives a table of codon counts instead ({ translationTable, counts: { codon: count } }).',
    '"strategy": "max_cai" (default; the best codon of every residue), "frequency_matched" or "top_cai" (a draw among the near-best codons, "topCai": wMin, topN, uniform). The two drawing strategies are random: "seed" fixes the draw and "seed" in the answer is the seed that was used; "max_cai" needs none.',
    '"avoid" lists enzyme names or IUPAC motifs (at least 4 specific bases) that the result must not contain, on either strand; what the repair could not fix is in "unresolved" (kind, 0-based start and end in the output, detail).',
    '"proteinUnchanged" is the comparison of the translation of the output with the input protein. The sequence is limited to 3000 bases as in the Codon window ("ignoreSizeLimit": true lifts it; the run time grows steeply). Positions in "unresolved" are 0-based and end-exclusive.',
    '"caiBefore" is null for a protein input. A start codon at the first position is kept as it is.',
  ],
  async run(req: CodonRequest) {
    const { optimizeSequence } = await import('../tools/codon/pipeline')
    const { builtinTable } = await import('../tools/codon/codonTables')
    const { loadTableJson } = await import('../tools/codon/usageTable')
    const { defaultConstraintSet, forbiddenMotifConstraint } = await import('../tools/codon/constraints')
    const { DEFAULT_TOP_CAI } = await import('../tools/codon/strategies')
    const { MAX_OPTIMIZE_BASES } = await import('../tools/codon/maxOptimizeBases')
    const { resolveAvoidToken, mergeAvoidMotifs, labelMap } = await import('../tools/codon/avoidMotifs')
    const { getKnownEnzyme } = await import('../enzymes/enzymeData')
    const { bases, from } = await codingBasesOf(req)
    const context = req.context ?? 'chloroplast'
    const table = req.usageTable ? loadTableJson(req.usageTable) : builtinTable(context)
    if (!req.ignoreSizeLimit && bases.length > MAX_OPTIMIZE_BASES) throw new BadRequestError(`the sequence is ${bases.length} bases; the Codon window takes at most ${MAX_OPTIMIZE_BASES} ("ignoreSizeLimit": true lifts the limit; the run time grows steeply)`)
    const base = defaultConstraintSet(context)
    const avoid = mergeAvoidMotifs(
      (req.avoid ?? []).map((token) => {
        const hit = resolveAvoidToken(token, [getKnownEnzyme(token)].filter((e): e is NonNullable<typeof e> => !!e))
        if (!hit) throw new BadRequestError(`"avoid": "${token}" is neither an enzyme name nor a motif of at least 4 specific bases`)
        return hit
      }),
    )
    const constraints = avoid.length ? { ...base, positional: [...base.positional, forbiddenMotifConstraint(avoid.map((m) => m.motif), 'forbidden-site', labelMap(avoid))] } : base
    const strategy = req.strategy ?? 'max_cai'
    let r
    try {
      r = optimizeSequence({
        sequence: bases,
        isProtein: !!req.isProtein,
        table,
        strategy,
        seed: req.seed ?? null,
        constraints,
        context,
        topCai: { ...DEFAULT_TOP_CAI, ...req.topCai, topN: req.topCai?.topN ?? DEFAULT_TOP_CAI.topN },
      })
    } catch (e) {
      throw new NoResultError('cannot-optimize', e instanceof Error ? e.message : String(e))
    }
    return {
      source: from,
      context: req.usageTable ? 'custom usage table' : context,
      strategy,
      optimizedDna: r.optimizedDna,
      inputProtein: r.inputProtein,
      outputProtein: r.outputProtein,
      proteinUnchanged: r.inputProtein === r.outputProtein,
      seed: r.usedSeed,
      caiBefore: r.caiBefore,
      caiAfter: r.caiAfter,
      gcBefore: r.gcBefore ?? r.gcAfter,
      gcAfter: r.gcAfter,
      codonsChanged: r.change?.codonsChanged ?? 0,
      codonsCompared: r.change?.codonsCompared ?? 0,
      repeatsAfter: r.repeatsAfter,
      meanChoices: r.meanChoices,
      unresolved: r.unresolved.map((v) => ({ kind: v.kind, start: v.start, end: v.end, detail: v.detail })),
      repairEvaluations: r.repairEvaluations,
      warnings: r.warnings,
    }
  },
}

interface SilentRequest extends CodingSource {
  goal: 'remove' | 'introduce' | 'gc'
  motif?: string
  target?: number
  alsoAvoid?: string[]
  window?: number[]
  limit?: number
}

export const silentMutationsOperation: HeadlessOperation = {
  name: 'silent-mutations',
  summary: 'Proposes the smallest base changes that keep the protein and remove a recognition site or motif, introduce one, or move the GC content toward a target.',
  stable: true,
  request: { ...CODING_SOURCE_SHAPE, goal: 'enum:remove,introduce,gc', 'motif?': 'string', 'target?': 'number', 'alsoAvoid?': ['string'], 'window?': ['integer'], 'limit?': 'integer' },
  response: {
    source: 'string',
    goal: 'enum:remove,introduce,gc',
    motif: 'string|null',
    codingLength: 'integer',
    codons: 'integer',
    proposals: [
      {
        changedBases: 'integer',
        strand: 'enum:+,-',
        siteStart: 'integer',
        siteEnd: 'integer',
        edits: [{ position: 'integer', from: 'string', to: 'string' }],
        codonChanges: [{ codon: 'integer', from: 'string', to: 'string', aminoAcid: 'string' }],
        proteinUnchanged: 'boolean',
      },
    ],
    blockedSites: [{ siteStart: 'integer', siteEnd: 'integer', strand: 'enum:+,-' }],
    'gc?': { before: 'number', after: 'number', target: 'number', short: 'boolean', resultingSequence: 'string' },
  },
  example: { sequence: 'ATGGGATCCAAAGGTTAA', goal: 'remove', motif: 'BamHI' },
  notes: [
    CODING_SOURCE_NOTE + ' Only a coding sequence on the plus strand of the bases given is read; the first base is the first base of a codon.',
    '"goal": "remove" needs "motif" (an enzyme name or an IUPAC motif of at least 4 specific bases): one proposal for every occurrence on either strand that has a rewrite, cheapest first; "blockedSites" are occurrences whose every rewrite would create a site of one of "alsoAvoid". "introduce" needs "motif": every place the motif can be made, cheapest first, at most "limit" (default 50). "gc" needs "target" (a fraction from 0 to 1): the changes that move the GC content toward it, "gc.short" true when the protein does not allow the target.',
    '"window" is [first, last] (1-based positions of the sequence) to search in; the frame stays that of the whole sequence.',
    'Positions are 1-based positions of the sequence given; "codon" is the 1-based number of the codon. Every proposal is checked by translating the sequence with that proposal applied ("proteinUnchanged").',
  ],
  async run(req: SilentRequest) {
    const { removalsOfMotif, introduceMotif, adjustGc, applyProposals, verifyProteinUnchanged } = await import('../tools/silent/silentMutation')
    const { isValidMotif } = await import('../tools/codon/avoidMotifs')
    const { getKnownEnzyme } = await import('../enzymes/enzymeData')
    const { bases, from } = await codingBasesOf(req)
    const resolveMotif = (token: string): string => {
      const e = getKnownEnzyme(token)
      const site = e ? String(e.site).toUpperCase() : token.toUpperCase()
      if (!isValidMotif(site)) throw new BadRequestError(`"${token}" is neither an enzyme name nor a motif of at least 4 specific bases`)
      return site
    }
    const region = { offset: 0, sequence: bases }
    const window = req.window ? { from: req.window[0] - 1, to: req.window[1] - 1 } : undefined
    if (req.window && (req.window.length !== 2 || req.window[0] < 1 || req.window[1] < req.window[0] || req.window[1] > bases.length)) throw new BadRequestError(`"window" is [first, last] inside 1..${bases.length}`)
    const codons = Math.floor(bases.length / 3)
    const out = { source: from, goal: req.goal, motif: null as string | null, codingLength: bases.length, codons, proposals: [] as unknown[], blockedSites: [] as unknown[], gc: undefined as unknown }
    type P = ReturnType<typeof removalsOfMotif>['proposals'][number]
    const shape = (p: P) => ({
      changedBases: p.changedBases,
      strand: p.strand,
      siteStart: p.siteStart + 1,
      siteEnd: p.siteEnd + 1,
      edits: p.edits.map((e) => ({ position: e.position + 1, from: e.from, to: e.to })),
      codonChanges: p.codonChanges.map((c) => ({ codon: c.index + 1, from: c.from, to: c.to, aminoAcid: c.aa })),
      proteinUnchanged: verifyProteinUnchanged(bases.slice(0, codons * 3), applyProposals(region, [p]).slice(0, codons * 3)),
    })
    if (req.goal === 'gc') {
      if (req.target === undefined || req.target < 0 || req.target > 1) throw new BadRequestError('goal "gc" needs "target", a fraction from 0 to 1')
      const plan = adjustGc(region, req.target, window)
      out.proposals = plan.proposals.map(shape)
      out.gc = { before: plan.gcBefore, after: plan.gcAfter, target: req.target, short: plan.short, resultingSequence: plan.result }
    } else {
      if (!req.motif) throw new BadRequestError(`goal "${req.goal}" needs "motif"`)
      const motif = resolveMotif(req.motif)
      out.motif = motif
      if (req.goal === 'remove') {
        const r = removalsOfMotif(region, motif, window, (req.alsoAvoid ?? []).map(resolveMotif))
        out.proposals = r.proposals.map(shape)
        out.blockedSites = r.blocked.map((b) => ({ siteStart: b.siteStart + 1, siteEnd: b.siteEnd + 1, strand: b.strand }))
      } else out.proposals = introduceMotif(region, motif, req.limit ?? 50, window).map(shape)
    }
    return { ...out, gc: out.gc as never }
  },
}

interface RandomRequest {
  length?: number
  gcPercent?: number
  seed?: number
  avoid?: string[]
  maxHomopolymer?: number
  minRepeat?: number
}

export const randomSequenceOperation: HeadlessOperation = {
  name: 'random',
  summary: 'Generates a reproducible seeded random DNA sequence at an exact GC percentage while avoiding specified restriction sites, IUPAC motifs, homopolymers and direct repeats.',
  stable: true,
  request: {
    'length?': 'integer',
    'gcPercent?': 'number',
    'seed?': 'integer',
    'avoid?': ['string'],
    'maxHomopolymer?': 'integer',
    'minRepeat?': 'integer',
  },
  response: {
    sequence: 'string',
    length: 'integer',
    seed: 'integer',
    gcPercent: 'number',
    swaps: 'integer',
    gaveUp: 'boolean',
    unresolved: [{ kind: 'string', start: 'integer', end: 'integer', detail: 'string' }],
    warnings: ['string'],
  },
  example: {
    length: 200,
    gcPercent: 50,
    seed: 42,
    avoid: ['EcoRI', 'BamHI', 'BsaI'],
    maxHomopolymer: 6,
  },
  notes: [
    'Deterministic in (options, seed): the same inputs always yield the exact same sequence. When "seed" is omitted, a fresh 32-bit seed is drawn and returned.',
    '"length" defaults to 500 bases (1 to 50000). "gcPercent" defaults to 50 (0 to 100); repairs swap positions rather than redrawing bases, so the GC content stays exact up to rounding.',
    '"avoid" lists enzyme names or IUPAC motifs (at least 4 specific bases) kept off both strands. "maxHomopolymer" defaults to 9 (0 disables); "minRepeat" defaults to 0 (0 disables direct-repeat constraint).',
    'The finished sequence is re-scanned independently; any remaining violations are listed in "unresolved" (0-based start, end-exclusive) and "gaveUp" is true if the repair loop hit its limit.',
  ],
  async run(req: RandomRequest) {
    const { DEFAULT_RANDOM_OPTIONS, MAX_RANDOM_BASES, generateRandomSequence, newSeed } = await import('../tools/random/randomSequence')
    const { mergeAvoidMotifs, resolveAvoidToken } = await import('../tools/codon/avoidMotifs')
    const { getKnownEnzyme } = await import('../enzymes/enzymeData')
    const length = req.length ?? DEFAULT_RANDOM_OPTIONS.length
    if (length < 1 || length > MAX_RANDOM_BASES) throw new BadRequestError(`"length" must be an integer from 1 to ${MAX_RANDOM_BASES}`)
    const gcPercent = req.gcPercent ?? DEFAULT_RANDOM_OPTIONS.gcPercent
    if (gcPercent < 0 || gcPercent > 100) throw new BadRequestError('"gcPercent" must lie between 0 and 100')
    const maxHomopolymer = req.maxHomopolymer ?? DEFAULT_RANDOM_OPTIONS.maxHomopolymer
    if (maxHomopolymer < 0) throw new BadRequestError('"maxHomopolymer" must be 0 or greater')
    const minRepeat = req.minRepeat ?? DEFAULT_RANDOM_OPTIONS.minRepeat
    if (minRepeat < 0) throw new BadRequestError('"minRepeat" must be 0 or greater')
    const seed = (req.seed ?? newSeed()) >>> 0
    const warnings: string[] = []
    const avoid = mergeAvoidMotifs(
      (req.avoid ?? []).map((token) => {
        const hit = resolveAvoidToken(token, [getKnownEnzyme(token)].filter((e): e is NonNullable<typeof e> => !!e))
        if (!hit) throw new BadRequestError(`"${token}" is neither an enzyme name nor an IUPAC motif of at least 4 specific bases`)
        return hit
      }),
    )
    const res = generateRandomSequence({ length, gcPercent, seed, avoid, maxHomopolymer, minRepeat })
    if (res.gaveUp) warnings.push(`repair stopped with ${res.unresolved.length} unresolved violation(s)`)
    return {
      sequence: res.sequence,
      length: res.sequence.length,
      seed: res.seed,
      gcPercent: res.gcPercent,
      swaps: res.swaps,
      gaveUp: res.gaveUp,
      unresolved: res.unresolved.map((v) => ({ kind: v.kind, start: v.start, end: v.end, detail: v.detail })),
      warnings,
    }
  },
}
