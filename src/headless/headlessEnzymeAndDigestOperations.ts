// The operations on restriction enzymes and digests: `enzymes` (what the app knows of an enzyme), `digest` (the fragments of constructs cut with named enzymes), `compare-digests`
// (the digests that tell several constructs apart on a gel). They call the functions the Digest window calls (enzymeData, manualDigest, comparator), on the sequences the app's reader gives.
import { BadRequestError, type HeadlessOperation, type Shape } from './headlessContract'
import { CONSTRUCT_REF_SHAPE, loadConstruct, type ConstructRef } from './headlessConstructModel'
import type { Enzyme } from '../enzymes/enzymeTypes'

type Scope = 'all' | 'kit'

const SCOPE_NOTE =
  'scope "all" (default): any enzyme the app\'s library knows by name or alias is accepted, and a list without names is the enzyme list the app offers; scope "kit": only the enzymes of the FastDigest kit the app ships (one enzyme per tube).'

/** The enzyme definitions a request works with, and a way to resolve a typed name to one of them (the name or an alias of a definition, any case). */
async function enzymeScope(scope: Scope): Promise<{ defs: Enzyme[]; find: (name: string) => Enzyme | undefined }> {
  const data = await import('../enzymes/enzymeData')
  if (scope === 'kit') {
    const { fastDigestEnzymeDefs } = await import('../tools/digest/fastDigestSet')
    const defs = fastDigestEnzymeDefs()
    const find = (name: string) => {
      const key = name.toLowerCase()
      return defs.find((e) => String(e.name).toLowerCase() === key) ?? defs.find((e) => (e.aliases ?? []).some((a) => String(a).toLowerCase() === key))
    }
    return { defs, find }
  }
  return { defs: data.getAllEnzymeDefs(), find: (name: string) => data.getKnownEnzyme(name) }
}

const SCOPE_SHAPE = 'enum:all,kit'

const ENZYME_SHAPE: Shape = {
  name: 'string',
  site: 'string',
  topCut: 'integer',
  bottomCut: 'integer',
  overhang: { kind: "enum:5',3',blunt", length: 'integer' },
  typeIIS: 'boolean',
  aliases: ['string'],
  'kit?': { number: 'integer', name: 'string' },
  'methylation?': { kind: 'string', badge: 'string', detail: 'string' },
}

interface EnzymesRequest {
  names?: string[]
  scope?: Scope
  typeIIS?: boolean
}

export const enzymesOperation: HeadlessOperation = {
  name: 'enzymes',
  summary: 'Lists restriction enzymes with recognition site, cut positions, overhang, Type IIS flag, kit tube number and Dam/Dcm methylation sensitivity, for named enzymes or for the whole set.',
  stable: true,
  request: { 'names?': ['string'], 'scope?': SCOPE_SHAPE, 'typeIIS?': 'boolean' },
  response: { scope: SCOPE_SHAPE, count: 'integer', enzymes: [ENZYME_SHAPE], unknown: ['string'] },
  example: { names: ['EcoRI', 'BsaI', 'PaqCI'] },
  notes: [
    SCOPE_NOTE,
    '"topCut" and "bottomCut" are the cut positions on the top and the bottom strand in bases from the first base of the recognition site, as the app stores them (EcoRI 1 and 5: a 4 nt 5\' overhang). For a Type IIS enzyme the cuts lie behind the site, and the overhang bases are those of the sequence there.',
    '"overhang.kind" is "5\'", "3\'" or "blunt"; "length" is its length in nt.',
    '"kit" is present for an enzyme of the FastDigest kit (the number is the tube number of the kit sheet the app ships). "methylation" is present where the kit manufacturer states a Dam or Dcm sensitivity.',
    '"unknown" lists requested names no definition exists for; that is not a statement about any construct.',
    '"typeIIS": true keeps only Type IIS enzymes.',
  ],
  async run(req: EnzymesRequest) {
    const scope: Scope = req.scope ?? 'all'
    const { defs, find } = await enzymeScope(scope)
    const { overhang } = await import('../enzymes/enzymeCutModel')
    const { methylationNote } = await import('../enzymes/methylation')
    const { labStockNumber, labStockSpelling } = await import('../enzymes/labStockCatalog')
    const unknown: string[] = []
    let chosen: Enzyme[]
    if (req.names) {
      chosen = []
      for (const n of req.names) {
        const e = find(n)
        if (e) chosen.push(e)
        else unknown.push(n)
      }
    } else chosen = [...defs].sort((a, b) => a.name.localeCompare(b.name, 'en', { sensitivity: 'base' }))
    if (req.typeIIS !== undefined) chosen = chosen.filter((e) => !!e.isType2S === req.typeIIS)
    const enzymes = chosen.map((e) => {
      const names = [e.name, ...(e.aliases ?? [])]
      const tube = names.map((n) => labStockNumber(n)).find((t) => t !== undefined)
      const note = methylationNote(e.name)
      const oh = overhang({ top: e.topSnipOffset, bottom: e.bottomSnipOffset })
      return {
        name: e.name,
        site: String(e.site).toUpperCase(),
        topCut: e.topSnipOffset,
        bottomCut: e.bottomSnipOffset,
        overhang: { kind: oh.kind, length: oh.length },
        typeIIS: !!e.isType2S,
        aliases: [...new Set((e.aliases ?? []).map(String))].filter((a) => a.toLowerCase() !== e.name.toLowerCase()),
        ...(tube !== undefined ? { kit: { number: tube, name: names.map((n) => labStockSpelling(n)).find((s) => s !== undefined) ?? e.name } } : {}),
        ...(note ? { methylation: { kind: note.kind, badge: note.badge, detail: note.detail } } : {}),
      }
    })
    return { scope, count: enzymes.length, enzymes, unknown }
  },
}

interface DigestRequest {
  constructs: ConstructRef[]
  enzymes: string[]
  scope?: Scope
}

export const digestOperation: HeadlessOperation = {
  name: 'digest',
  summary: 'Cuts one or more constructs with the named enzymes and returns the fragment sizes, the cut positions of each enzyme, the enzymes that do not cut, and what a gel would not show.',
  stable: true,
  request: { constructs: [CONSTRUCT_REF_SHAPE], enzymes: ['string'], 'scope?': SCOPE_SHAPE },
  response: {
    scope: SCOPE_SHAPE,
    unknownEnzymes: ['string'],
    results: [
      {
        name: 'string',
        length: 'integer',
        circular: 'boolean',
        fragments: ['integer'],
        cuts: [{ enzyme: 'string', positions: ['integer'] }],
        nonCutters: ['string'],
        invisible: ['integer'],
        comigrating: [['integer']],
      },
    ],
  },
  example: { constructs: [{ file: 'src/fixtures/headless/synthetic-plasmid-a.gb' }], enzymes: ['EcoRI', 'BamHI'] },
  notes: [
    SCOPE_NOTE,
    '"fragments" are the sizes in bp, ascending, as the Digest window computes them: n cuts of a ring give n fragments, n cuts of a line give n + 1. A ring or a line follows the construct ("circular" in its entry).',
    '"cuts[].positions" are the 1-based positions of the top-strand cut: the cut lies behind that base.',
    '"nonCutters": enzymes that are known and do not cut the construct. "unknownEnzymes" (one list for the request): names without a definition in the scope; nothing is said about any construct for them.',
    '"invisible": fragments under 100 bp or over 10 kb, which a gel does not show; "comigrating": groups of fragments that run as one band.',
  ],
  async run(req: DigestRequest) {
    if (!req.constructs.length) throw new BadRequestError('"constructs" needs at least one construct')
    if (!req.enzymes.length) throw new BadRequestError('"enzymes" needs at least one enzyme name')
    const scope: Scope = req.scope ?? 'all'
    const { find } = await enzymeScope(scope)
    const defs: Enzyme[] = []
    const typed: string[] = []
    const unknownEnzymes: string[] = []
    for (const n of req.enzymes) {
      const e = find(n)
      if (e) {
        defs.push(e)
        typed.push(n)
      } else unknownEnzymes.push(n)
    }
    const { manualDigest } = await import('../tools/digest/manualDigest')
    const results = []
    for (const [i, ref] of req.constructs.entries()) {
      const c = await loadConstruct(ref, `constructs[${i}]`)
      const r = manualDigest(c.sequence.toUpperCase(), c.circular, defs, typed)
      results.push({
        name: c.name,
        length: r.seqLen,
        circular: r.circular,
        fragments: r.fragments,
        cuts: r.cuts,
        nonCutters: r.nonCutters,
        invisible: r.invisible,
        comigrating: r.comigrating,
      })
    }
    return { scope, unknownEnzymes, results }
  },
}

interface CompareRequest {
  constructs: ConstructRef[]
  scope?: Scope
  options?: { minFrag?: number; maxFrag?: number; minFrags?: number; maxFrags?: number; minDiff?: number; comboSize?: number[]; topN?: number; preferShort?: boolean }
  withMatrix?: boolean
}

export const compareDigestsOperation: HeadlessOperation = {
  name: 'compare-digests',
  summary: 'Finds the single and combined digests that tell two or more constructs apart on a gel, ranked as the Digest window ranks them.',
  stable: true,
  request: {
    constructs: [CONSTRUCT_REF_SHAPE],
    'scope?': SCOPE_SHAPE,
    'options?': { 'minFrag?': 'number', 'maxFrag?': 'number', 'minFrags?': 'integer', 'maxFrags?': 'integer', 'minDiff?': 'number', 'comboSize?': ['integer'], 'topN?': 'integer', 'preferShort?': 'boolean' },
    'withMatrix?': 'boolean',
  },
  response: {
    scope: SCOPE_SHAPE,
    constructs: ['string'],
    discriminating: ['string'],
    rejected: 'integer',
    indistinguishable: 'integer',
    relaxed: 'boolean',
    options: { minFrag: 'number', maxFrag: 'number', minFrags: 'integer', maxFrags: 'integer', minDiff: 'number', comboSize: ['integer'], topN: 'integer', preferShort: 'boolean' },
    combos: [
      {
        enzymes: ['string'],
        fragments: [['integer']],
        diff: { worstCount: 'integer', worstClearest: 'number', totalCount: 'integer', hasBlindPair: 'boolean' },
        compromise: [{ comigrating: [['integer']], invisible: ['integer'] }],
      },
    ],
    'matrix?': [{ enzyme: 'string', reason: 'enum:absent,count,size,same', perConstruct: [{ cuts: 'integer', fragments: ['integer'] }] }],
  },
  example: {
    constructs: [{ file: 'src/fixtures/headless/synthetic-plasmid-a.gb' }, { file: 'src/fixtures/headless/synthetic-plasmid-c.gb' }],
    scope: 'kit',
    options: { topN: 3 },
  },
  notes: [
    SCOPE_NOTE.replace('any enzyme the app\'s library knows by name or alias is accepted, and a list without names is the enzyme list the app offers', 'the search runs over the enzyme list the app offers (not the whole library)'),
    '"options" are the settings of the Digest window (minimum fragment size, number of bands, enzymes per digest "comboSize" [low, high] with at most 3, size of the shortlist "topN", ...); the answer repeats the values in force.',
    '"combos" are ordered best first; "fragments" holds one list per construct in request order, ascending; "diff" is the gel difference of the worst-off pair of constructs.',
    '"relaxed" is true when the band rules left nothing and the list comes from the second pass that keeps every combination that still tells the constructs apart.',
    '"matrix" (with "withMatrix": true) is the result of every single enzyme: why it does or does not discriminate ("absent", "count", "size", "same") and the fragments per construct.',
  ],
  async run(req: CompareRequest) {
    if (req.constructs.length < 2) throw new BadRequestError('"constructs" needs at least two constructs to compare')
    const scope: Scope = req.scope ?? 'all'
    const { defs } = await enzymeScope(scope)
    const { DEFAULT_DIGEST_OPTIONS, clampComboSize } = await import('../tools/digest/digestModel')
    const o = req.options ?? {}
    if (o.comboSize !== undefined && o.comboSize.length !== 2) throw new BadRequestError('"options.comboSize" is [lowest, highest] number of enzymes per digest')
    const merged = {
      ...DEFAULT_DIGEST_OPTIONS,
      ...Object.fromEntries(Object.entries(o).filter(([k, v]) => v !== undefined && k !== 'comboSize')),
      comboSize: clampComboSize((o.comboSize as [number, number] | undefined) ?? DEFAULT_DIGEST_OPTIONS.comboSize),
    }
    const plasmids = []
    for (const [i, ref] of req.constructs.entries()) {
      const c = await loadConstruct(ref, `constructs[${i}]`)
      plasmids.push({ title: c.name, sequence: c.sequence.toUpperCase(), circular: c.circular })
    }
    const { compareDigests } = await import('../tools/digest/comparator')
    const res = compareDigests(plasmids, defs, merged)
    return {
      scope,
      constructs: res.plasmids,
      discriminating: res.discriminating,
      rejected: res.rejected,
      indistinguishable: res.indistinguishable,
      relaxed: res.relaxed,
      options: merged,
      combos: res.combos.map((c) => ({ enzymes: c.enzymes, fragments: c.fragSets, diff: c.diff, compromise: c.compromise })),
      ...(req.withMatrix ? { matrix: res.matrix.map((r) => ({ enzyme: r.enzyme, reason: r.reason, perConstruct: r.perPlasmid })) } : {}),
    }
  },
}
