// `rna-folding`: minimum free energy structure, partition function, centroid, MEA, base-pair probabilities and mountain plots for an RNA or DNA sequence or a region of a construct,
// using the exact ViennaRNA-matched fold engine of the RNA folding window (`analyzeRnaFolding`).
import { BadRequestError, type HeadlessOperation } from './headlessContract'
import { CONSTRUCT_REF_SHAPE, loadConstruct, type ConstructRef } from './headlessConstructModel'

interface RnaFoldRequest {
  sequence?: string
  construct?: ConstructRef
  feature?: string
  type?: string
  range?: number[]
  reversed?: boolean
  molecule?: 'rna' | 'dna'
  noLonelyPairs?: boolean
  temperature?: number
  meaGamma?: number
  minPairProbability?: number
  withPairs?: boolean
  withPerBase?: boolean
  ignoreLengthLimit?: boolean
}

const cleanZero = (v: number): number => (Object.is(v, -0) ? 0 : v)

export const rnaFoldingOperation: HeadlessOperation = {
  name: 'rna-folding',
  summary: 'Predicts the minimum free energy structure, Boltzmann ensemble properties, centroid structure, MEA structure and optional base-pair probabilities of an RNA or DNA sequence or construct region.',
  stable: true,
  request: {
    'sequence?': 'string',
    'construct?': CONSTRUCT_REF_SHAPE,
    'feature?': 'string',
    'type?': 'string',
    'range?': ['integer'],
    'reversed?': 'boolean',
    'molecule?': 'enum:rna,dna',
    'noLonelyPairs?': 'boolean',
    'temperature?': 'number',
    'meaGamma?': 'number',
    'minPairProbability?': 'number',
    'withPairs?': 'boolean',
    'withPerBase?': 'boolean',
    'ignoreLengthLimit?': 'boolean',
  },
  response: {
    source: 'string',
    sequence: 'string',
    length: 'integer',
    molecule: 'enum:rna,dna',
    noLonelyPairs: 'boolean',
    temperature: 'number',
    mfe: { dotBracket: 'string', energy: 'number' },
    centroid: { dotBracket: 'string', energy: 'number', distance: 'number' },
    mea: { dotBracket: 'string', energy: 'number', gamma: 'number', score: 'number' },
    ensemble: { energy: 'number', mfeFrequency: 'number', diversity: 'number' },
    entropyScale: 'number',
    pairCount: 'integer',
    'pairs?': [{ i: 'integer', j: 'integer', probability: 'number' }],
    'perBase?': {
      unpaired: ['number'],
      entropy: ['number'],
      mountainEnsemble: ['number'],
      mfeMountain: ['integer'],
      centroidMountain: ['integer'],
    },
    text: { mfe: 'string', centroid: 'string' },
    elapsedMs: 'integer',
  },
  example: {
    sequence: 'GGGAGAUCGAGCCCAAAAGGGCUCGAUCUCCC',
    molecule: 'rna',
    noLonelyPairs: false,
    temperature: 37,
  },
  notes: [
    'Give exactly one of "sequence" (DNA or RNA bases) and "construct" (any form of a construct request). With "construct", give "feature" (exact annotation name; a minus-strand annotation is read as its reverse complement), "range" ([first, last], 1-based, inclusive, across the origin of a ring when last < first), or neither to fold the whole construct. "reversed": true takes the reverse complement of the extracted bases.',
    '"molecule": "rna" (default, Turner 2004) or "dna" (Mathews 2004). "noLonelyPairs": false (default, isolated base pairs allowed as in the RNA folding window and RNAfold) or true (RNAfold --noLP).',
    '"temperature": folding temperature in degrees Celsius (default 37, range -10 to 110 C). "meaGamma": weight of pairs against unpaired bases in the MEA structure (default 1). "minPairProbability": threshold for listed pairs (default 1e-5).',
    'By default the sequence length is checked against the window limits (5 to 2000 nt); "ignoreLengthLimit": true lifts the upper limit (runtime grows as O(n^3)).',
    'Set "withPairs": true to return every pair above minPairProbability (1-based i and j), and "withPerBase": true to return per-base unpaired probabilities, positional entropies (bits) and mountain-plot arrays.',
    'Energies are in kcal/mol; "text.mfe" and "text.centroid" match the FASTA-like RNAfold format copied by the window.',
  ],
  async run(req: RnaFoldRequest) {
    if ((req.sequence === undefined) === (req.construct === undefined)) throw new BadRequestError('give exactly one of "sequence" and "construct"')
    if (req.sequence !== undefined && (req.feature !== undefined || req.range !== undefined || req.type !== undefined)) {
      throw new BadRequestError('"feature", "type" and "range" apply only with "construct"')
    }
    if (req.meaGamma !== undefined && req.meaGamma <= 0) throw new BadRequestError('"meaGamma" must be greater than 0')
    if (req.minPairProbability !== undefined && (req.minPairProbability < 0 || req.minPairProbability > 1)) {
      throw new BadRequestError('"minPairProbability" must lie between 0 and 1')
    }

    const { analyzeRnaFolding } = await import('../tools/rnafold/rnaFoldAnalysis')
    const { foldLengthVerdict, MIN_FOLD_LENGTH } = await import('../tools/rnafold/foldLimits')
    const { structureText } = await import('../tools/rnafold/rnaFoldText')
    const { foldTemperature } = await import('../tools/structure/viennaRnaLoopEnergies')
    const { revComp } = await import('../util/dna')

    let temperature: number
    try {
      temperature = foldTemperature(req.temperature)
    } catch (e) {
      throw new BadRequestError(e instanceof Error ? e.message : String(e))
    }

    let rawBases: string
    let source: string
    let labelName: string
    if (req.sequence !== undefined) {
      rawBases = req.sequence.replace(/\s+/g, '').toUpperCase()
      if (!rawBases) throw new BadRequestError('"sequence" is empty')
      if (req.reversed) rawBases = revComp(rawBases.replace(/U/g, 'T'))
      source = req.reversed ? 'sequence (reverse complement)' : 'sequence'
      labelName = 'sequence'
    } else {
      const c = await loadConstruct(req.construct as ConstructRef, 'construct')
      const { selectedBases } = await import('../util/rangeGeometry')
      const { asOveArray } = await import('../ove/collections')
      let start = 0
      let end = c.sequence.length - 1
      let reverse = false
      let regionLabel = `1..${c.sequence.length}`
      if (req.feature !== undefined) {
        type Ann = { name?: string; type?: string; start: number; end: number; strand?: number; forward?: boolean }
        const all = [...asOveArray<Ann>(c.sequenceData.features), ...asOveArray<Ann>(c.sequenceData.primers)]
        const hits = all.filter((f) => f.name === req.feature && (!req.type || f.type === req.type))
        if (hits.length !== 1) throw new BadRequestError(`${hits.length} annotations of the construct are named "${req.feature}" (exactly one is needed; add "type" or use "range")`)
        ;({ start, end } = hits[0])
        reverse = hits[0].strand === -1 || hits[0].forward === false
        regionLabel = `"${req.feature}" (${start + 1}..${end + 1})`
      } else if (req.range !== undefined) {
        if (req.range.length !== 2) throw new BadRequestError('"range" must be [first, last]')
        start = req.range[0] - 1
        end = req.range[1] - 1
        if (start < 0 || end < 0 || start >= c.sequence.length || end >= c.sequence.length) {
          throw new BadRequestError(`the range ${req.range.join('..')} lies outside the construct (1..${c.sequence.length})`)
        }
        if (end < start && !c.circular) throw new BadRequestError('the range crosses the origin but the construct is linear')
        regionLabel = `${req.range[0]}..${req.range[1]}`
      }
      if (req.reversed) reverse = !reverse
      const extracted = selectedBases(c.sequence.toUpperCase(), { start, end })
      rawBases = reverse ? revComp(extracted) : extracted
      source = `${c.name} ${regionLabel}${reverse ? ' (reverse complement)' : ''}`
      labelName = c.name
    }

    const molecule = req.molecule ?? 'rna'
    const noLonelyPairs = !!req.noLonelyPairs
    if (req.ignoreLengthLimit) {
      if (rawBases.length < MIN_FOLD_LENGTH) throw new BadRequestError(`At least ${MIN_FOLD_LENGTH} nt are needed to form a base pair; got ${rawBases.length} nt.`)
    } else {
      const verdict = foldLengthVerdict(rawBases.length)
      if (!verdict.allowed) throw new BadRequestError(`${verdict.reason} Set "ignoreLengthLimit": true to lift the upper limit.`)
    }

    const t0 = Date.now()
    const analysis = analyzeRnaFolding(rawBases, {
      molecule,
      noLonelyPairs,
      temperature,
      ...(req.meaGamma !== undefined ? { meaGamma: req.meaGamma } : {}),
      ...(req.minPairProbability !== undefined ? { minPairProbability: req.minPairProbability } : {}),
    })
    const elapsedMs = Date.now() - t0

    const pairCount = analysis.pairs.i.length
    const pairs = req.withPairs
      ? Array.from({ length: pairCount }, (_, k) => ({
          i: analysis.pairs.i[k] + 1,
          j: analysis.pairs.j[k] + 1,
          probability: cleanZero(analysis.pairs.p[k]),
        }))
      : undefined

    const perBase = req.withPerBase
      ? {
          unpaired: Array.from(analysis.unpaired, cleanZero),
          entropy: Array.from(analysis.entropy, cleanZero),
          mountainEnsemble: Array.from(analysis.mountainEnsemble, cleanZero),
          mfeMountain: Array.from(analysis.mfe.mountain),
          centroidMountain: Array.from(analysis.centroid.mountain),
        }
      : undefined

    return {
      source,
      sequence: analysis.sequence,
      length: analysis.length,
      molecule: analysis.molecule,
      noLonelyPairs: analysis.noLonelyPairs,
      temperature: analysis.temperature,
      mfe: { dotBracket: analysis.mfe.dotBracket, energy: cleanZero(analysis.mfe.energy) },
      centroid: { dotBracket: analysis.centroid.dotBracket, energy: cleanZero(analysis.centroid.energy), distance: cleanZero(analysis.centroid.distance) },
      mea: { dotBracket: analysis.mea.dotBracket, energy: cleanZero(analysis.mea.energy), gamma: analysis.mea.gamma, score: cleanZero(analysis.mea.score) },
      ensemble: {
        energy: cleanZero(analysis.ensemble.energy),
        mfeFrequency: cleanZero(analysis.ensemble.mfeFrequency),
        diversity: cleanZero(analysis.ensemble.diversity),
      },
      entropyScale: cleanZero(analysis.entropyScale),
      pairCount,
      ...(pairs ? { pairs } : {}),
      ...(perBase ? { perBase } : {}),
      text: {
        mfe: structureText(analysis, 'mfe', labelName),
        centroid: structureText(analysis, 'centroid', labelName),
      },
      elapsedMs,
    }
  },
}

interface LocalStructureRequest {
  construct: ConstructRef
  molecule?: 'rna' | 'dna'
  window?: number
  columns?: number
  withWindows?: boolean
}

export const localStructureOperation: HeadlessOperation = {
  name: 'local-structure',
  summary: 'Computes the sliding-window minimum free energy (MFE) secondary-structure profile along a construct, with the mean, most and least structured windows and column bands.',
  stable: true,
  request: {
    construct: CONSTRUCT_REF_SHAPE,
    'molecule?': 'enum:rna,dna',
    'window?': 'integer',
    'columns?': 'integer',
    'withWindows?': 'boolean',
  },
  response: {
    name: 'string',
    length: 'integer',
    circular: 'boolean',
    molecule: 'enum:rna,dna',
    window: 'integer',
    evaluated: 'integer',
    mean: 'number|null',
    lowest: { position: 'integer', mfe: 'number' },
    highest: { position: 'integer', mfe: 'number' },
    bands: [{ position: 'integer', min: 'number', mean: 'number', max: 'number' }],
    'energies?': ['number'],
    elapsedMs: 'integer',
  },
  example: {
    construct: { file: 'src/fixtures/headless/synthetic-plasmid-a.gb' },
    molecule: 'rna',
    window: 60,
    columns: 20,
  },
  notes: [
    'Sliding-window MFE at 37 C using ViennaRNA nearest-neighbour parameters (RNA: Turner 2004, default; DNA: Mathews 2004), dangles on both sides (-d2), isolated base pairs allowed.',
    '"window" defaults to 60 nt (must be between 5 and 500 nt; the window UI offers 40, 60, 100 and 150 nt). Circular constructs wrap over the origin; linear constructs evaluate whole windows only.',
    'Energies are in kcal/mol (0 means no structure better than the open chain). "lowest" is the most structured window and "highest" the least structured one, at the 1-based position of the window centre.',
    '"bands" reduces the series to at most "columns" (default 100) columns with min/mean/max MFE per column. Set "withWindows": true to include the full per-window MFE array.',
  ],
  async run(req: LocalStructureRequest) {
    const { windowMfe } = await import('../tools/structure/windowFold')
    const { DEFAULT_STRUCTURE_WINDOW, structureProfile } = await import('../tools/structure/structureProfile')
    const c = await loadConstruct(req.construct, 'construct')
    const molecule = req.molecule ?? 'rna'
    const window = req.window ?? DEFAULT_STRUCTURE_WINDOW
    if (window < 5 || window > 500) throw new BadRequestError('"window" must be an integer from 5 to 500 nt')
    const columns = req.columns ?? 100
    if (columns < 1) throw new BadRequestError('"columns" must be at least 1')
    const t0 = Date.now()
    const folded = windowMfe(c.sequence, window, { molecule, circular: c.circular })
    const prof = structureProfile(folded.energies, folded.window, c.sequence.length, columns)
    const elapsedMs = Date.now() - t0
    const at = (pt: { position: number; value: number } | null) => ({ position: pt?.position ?? 0, mfe: cleanZero(pt?.value ?? 0) })
    return {
      name: c.name,
      length: c.sequence.length,
      circular: c.circular,
      molecule,
      window: prof.window,
      evaluated: folded.energies.length,
      mean: prof.mean === null ? null : cleanZero(prof.mean),
      lowest: at(prof.lowest),
      highest: at(prof.highest),
      bands: prof.bands.map((b) => ({ position: b.position, min: cleanZero(b.min), mean: cleanZero(b.mean), max: cleanZero(b.max) })),
      ...(req.withWindows ? { energies: Array.from(folded.energies, cleanZero) } : {}),
      elapsedMs,
    }
  },
}
