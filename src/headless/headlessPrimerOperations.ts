// The operations on primers and on the composition of a sequence: `pcr` (every binding site of primers on a template and every product, as the PCR window computes them), `tm` (the melting
// temperature of oligos) and `gc-profile` (the GC content along a construct).
import { BadRequestError, type HeadlessOperation, type Shape } from './headlessContract'
import { CONSTRUCT_REF_SHAPE, loadConstruct, textOfFile, type ConstructRef, type SequenceDataLike } from './headlessConstructModel'
import type { BindingSite, Amplicon } from '../tools/pcr/inSilicoPcr'

interface PrimerInput {
  name: string
  sequence: string
}

const SITE_SHAPE: Shape = {
  primer: 'string',
  position3Prime: 'integer',
  strand: 'integer',
  primerLength: 'integer',
  'mismatches?': [{ fromEnd: 'integer', primerBase: 'string', templateBase: 'string' }],
}

const AMPLICON_SHAPE: Shape = {
  forwardPrimer: 'string',
  reversePrimer: 'string',
  forwardSite: SITE_SHAPE,
  reverseSite: SITE_SHAPE,
  length: 'integer',
  crossed: 'boolean',
}

const siteJson = (s: BindingSite) => ({
  primer: s.primer,
  position3Prime: s.pos3,
  strand: s.strand,
  primerLength: s.primerLen,
  ...(s.mismatches ? { mismatches: s.mismatches.map((m) => ({ fromEnd: m.fromEnd, primerBase: m.primerBase, templateBase: m.templateBase })) } : {}),
})

const ampliconJson = (a: Amplicon) => ({
  forwardPrimer: a.fwdPrimer,
  reversePrimer: a.revPrimer,
  forwardSite: siteJson(a.fwdSite),
  reverseSite: siteJson(a.revSite),
  length: a.length,
  crossed: a.crossed,
})

/** The primers a construct carries as annotations (its primer bucket and every annotation whose type names a primer), bases read on the primer's own strand. */
async function annotatedPrimersOf(sd: SequenceDataLike): Promise<PrimerInput[]> {
  const { asOveArray } = await import('../ove/collections')
  const { circSlice } = await import('../util/circular')
  const { revComp } = await import('../util/dna')
  const { isPrimerAnnotation, isReverse } = await import('../map/annotations')
  const sequence = String(sd.sequence ?? '').toUpperCase()
  type A = { name?: string; type?: string; start: number; end: number; strand?: number; forward?: boolean }
  const all = [...asOveArray<A>(sd.primers).map((a) => ({ ...a, kind: 'primer' })), ...asOveArray<A>(sd.features).map((a) => ({ ...a, kind: 'feature' }))].filter((a) => isPrimerAnnotation(a))
  return all.map((a) => {
    const len = a.end >= a.start ? a.end - a.start + 1 : sequence.length - a.start + a.end + 1
    const bases = circSlice(sequence, a.start, len)
    return { name: String(a.name ?? ''), sequence: isReverse(a) ? revComp(bases) : bases }
  })
}

interface PcrRequest {
  template: ConstructRef
  primers?: PrimerInput[]
  primersText?: string
  primersFile?: string
  annotatedPrimers?: boolean
  k?: number
  maxMismatches?: number
}

export const pcrOperation: HeadlessOperation = {
  name: 'pcr',
  summary: 'Finds every binding site of primers on a template (both strands, over the origin of a ring) and every PCR product the sites make, with the PCR window\'s method.',
  stable: true,
  request: {
    template: CONSTRUCT_REF_SHAPE,
    'primers?': [{ name: 'string', sequence: 'string' }],
    'primersText?': 'string',
    'primersFile?': 'string',
    'annotatedPrimers?': 'boolean',
    'k?': 'integer',
    'maxMismatches?': 'integer',
  },
  response: {
    template: { name: 'string', length: 'integer', circular: 'boolean' },
    k: 'integer',
    primers: ['string'],
    sites: [SITE_SHAPE],
    siteCountByPrimer: { '*': 'integer' },
    multiSitePrimers: ['string'],
    amplicons: [AMPLICON_SHAPE],
    degeneratePrimers: ['string'],
    shortPrimers: ['string'],
    maxMismatches: 'integer',
    mismatchSites: [SITE_SHAPE],
    mismatchAmplicons: [AMPLICON_SHAPE],
    mismatchSitesNotListed: [{ primer: 'string', sites: 'integer' }],
    mismatchPairsNotListed: 'integer',
  },
  example: { template: { file: 'src/fixtures/headless/synthetic-plasmid-a.gb' }, annotatedPrimers: true },
  notes: [
    'Primers come from "primers" (name and bases 5\' to 3\'), "primersText" or "primersFile" (FASTA, or one primer per line as name, tab, bases; read as the PCR window reads a pasted list) and, with "annotatedPrimers", from the annotations of the template. The lists are joined; two different primers under one name are numbered.',
    'A primer binds where its 3\'-terminal "k" bases (default 12, at least 10) match exactly; its 5\' part may differ and is part of the product. "maxMismatches" (0 to 5) adds the sites where some 3\' bases do not pair, listed apart ("mismatchSites", "mismatchAmplicons"); the exact sites and products are the same with or without it.',
    '"position3Prime" is the 1-based position on the top strand of the primer\'s 3\' base; "strand" is 1 for a primer that anneals to the top strand (forward) and -1 for one that anneals to the bottom strand (reverse).',
    '"amplicons" are ordered by length, "length" is in bp and includes the whole primers. "crossed": the product of two primers whose 3\' ends lie inside each other\'s footprint.',
    '"degeneratePrimers" (a base outside A, C, G, T) and "shortPrimers" (under the minimum for the exact match) are not placed; they are named, not dropped. "multiSitePrimers": primers with more than one exact site.',
    'The template is a ring unless "circular": false is given.',
  ],
  async run(req: PcrRequest) {
    const { MATCH_K_MIN, inSilicoPcr } = await import('../tools/pcr/inSilicoPcr')
    const { parsePrimers } = await import('../tools/pcr/parsePrimers')
    const { uniquePrimerNames } = await import('../tools/pcr/inSilicoPcr')
    const k = req.k ?? 12
    if (k < MATCH_K_MIN) throw new BadRequestError(`"k" is ${k}; the exact 3' match is at least ${MATCH_K_MIN} bases (below that the search reports coincidences, not binding sites)`)
    const template = await loadConstruct(req.template, 'template')
    const primers: PrimerInput[] = [...(req.primers ?? [])]
    if (req.primersText) primers.push(...parsePrimers(req.primersText).map((p) => ({ name: p.name, sequence: p.sequence })))
    if (req.primersFile) primers.push(...parsePrimers(textOfFile(req.primersFile)).map((p) => ({ name: p.name, sequence: p.sequence })))
    if (req.annotatedPrimers) primers.push(...(await annotatedPrimersOf(template.sequenceData)))
    if (!primers.length) throw new BadRequestError('no primers: give "primers", "primersText", "primersFile" or "annotatedPrimers": true (and the template has to carry annotated primers)')
    const named = uniquePrimerNames(primers)
    const r = inSilicoPcr(template.sequence.toUpperCase(), template.circular, named, { k, maxMismatches: req.maxMismatches })
    return {
      template: { name: template.name, length: r.templateLen, circular: r.circular },
      k: r.k,
      primers: named.map((p) => p.name),
      sites: r.sites.map(siteJson),
      siteCountByPrimer: r.siteCountByPrimer,
      multiSitePrimers: r.multiSitePrimers,
      amplicons: r.amplicons.map(ampliconJson),
      degeneratePrimers: r.degeneratePrimers,
      shortPrimers: r.shortPrimers,
      maxMismatches: r.maxMismatches,
      mismatchSites: r.mismatchSites.map(siteJson),
      mismatchAmplicons: r.mismatchAmplicons.map(ampliconJson),
      mismatchSitesNotListed: r.mismatchSitesNotListed,
      mismatchPairsNotListed: r.mismatchPairsNotListed,
    }
  },
}

interface TmRequest {
  sequences: { name?: string; sequence: string }[]
  sodium?: number
  primer?: number
}

export const tmOperation: HeadlessOperation = {
  name: 'tm',
  summary: 'Computes the melting temperature of oligos by nearest-neighbour thermodynamics (SantaLucia 1998 parameters, salt corrected), with the formula of the status bar.',
  stable: true,
  request: { sequences: [{ 'name?': 'string', sequence: 'string' }], 'sodium?': 'number', 'primer?': 'number' },
  response: { sodiumMolar: 'number', primerMolar: 'number', results: [{ name: 'string', length: 'integer', tm: 'number|null' }] },
  example: { sequences: [{ name: 'oligo-1', sequence: 'ACGTTGCAAGGCATTCGATCAGGC' }] },
  notes: [
    '"tm" is in degrees Celsius, null for an oligo with fewer than 2 usable bases (bases other than A, C, G, T/U are dropped before the calculation, as the status bar does). "length" is the length of the sequence as given.',
    '"sodium" (default 0.05) is the monovalent cation concentration and "primer" (default 2.5e-7) the total strand concentration, both in mol/L.',
    'The number is computed for a non-self-complementary duplex; it is a thermodynamic estimate, not a statement about any PCR.',
  ],
  async run(req: TmRequest) {
    const { primerTm } = await import('../seqview/primerTm')
    if (!req.sequences.length) throw new BadRequestError('"sequences" needs at least one entry')
    const sodium = req.sodium ?? 0.05
    const primer = req.primer ?? 0.25e-6
    if (!(sodium > 0) || !(primer > 0)) throw new BadRequestError('"sodium" and "primer" are concentrations in mol/L and have to be above 0')
    return {
      sodiumMolar: sodium,
      primerMolar: primer,
      results: req.sequences.map((s, i) => ({ name: s.name ?? `sequence ${i + 1}`, length: s.sequence.length, tm: primerTm(s.sequence, { sodium, primer }) })),
    }
  },
}

interface GcRequest {
  construct: ConstructRef
  window?: number
  columns?: number
}

export const gcProfileOperation: HeadlessOperation = {
  name: 'gc-profile',
  summary: 'Computes the GC content of a construct as a whole and along it in a sliding window, with the lowest and highest window and the profile in columns.',
  stable: true,
  request: { construct: CONSTRUCT_REF_SHAPE, 'window?': 'integer', 'columns?': 'integer' },
  response: {
    name: 'string',
    length: 'integer',
    circular: 'boolean',
    window: 'integer',
    overall: 'number|null',
    evaluated: 'integer',
    lowest: { position: 'integer', gc: 'number' },
    highest: { position: 'integer', gc: 'number' },
    bands: [{ position: 'integer', min: 'number', mean: 'number', max: 'number' }],
  },
  example: { construct: { file: 'src/fixtures/headless/synthetic-plasmid-a.gb' }, window: 50, columns: 20 },
  notes: [
    'GC values are fractions from 0 to 1. "overall" is the whole construct (N and other unknown bases leave the denominator). "window" defaults to 25 bases; a ring is walked over its origin.',
    '"lowest" and "highest" are the single lowest and highest window of the whole series, at the 1-based position of the window centre.',
    '"bands" reduces the series to at most "columns" (default 100) columns with the lowest, mean and highest window value in each, as the GC profile window draws them.',
  ],
  async run(req: GcRequest) {
    const { gcProfile, DEFAULT_GC_WINDOW } = await import('../tools/gc/gcProfile')
    const c = await loadConstruct(req.construct, 'construct')
    const window = req.window ?? DEFAULT_GC_WINDOW
    if (window < 2) throw new BadRequestError('"window" is at least 2 bases')
    const p = gcProfile(c.sequence, window, { circular: c.circular, columns: req.columns ?? 100 })
    const at = (point: { position: number; gc: number | null } | null) => ({ position: point?.position ?? 0, gc: point?.gc ?? 0 })
    return {
      name: c.name,
      length: c.sequence.length,
      circular: c.circular,
      window: p.window,
      overall: p.overall,
      evaluated: p.evaluated,
      lowest: at(p.min),
      highest: at(p.max),
      bands: p.bands.map((b) => ({ position: b.position, min: b.min, mean: b.mean, max: b.max })),
    }
  },
}
