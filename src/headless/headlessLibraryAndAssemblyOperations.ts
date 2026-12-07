// The operations on a collection of constructs: `search-library` (the Search library window over folders: features, bases, proteins) and `golden-gate` (the Modular cloning window over
// plasmids: cut with a one-enzyme Type IIS system, find the ring the overhangs close, make the product with every annotation).
import { readdirSync, statSync } from 'node:fs'
import { basename, join, relative } from 'node:path'
import { BadRequestError, NoResultError, type HeadlessOperation } from './headlessContract'
import { CONSTRUCT_REF_SHAPE, constructJsonOf, loadConstruct, type ConstructRef, FEATURE_SHAPE } from './headlessConstructModel'
import { pathOfRequest } from './headlessEnvironment'
import type { SourcePart } from '../tools/goldengate/assemble'

// ---- search-library -----------------------------------------------------------------------------------------------------------------------

interface SearchRequest {
  folders: string[]
  query: { mode: 'feature' | 'sequence' | 'protein'; text: string; featureType?: string; minLength?: number; maxLength?: number }
  limit?: number
}

/** The files of a folder the library index reads: sequence files at any depth, without the plain text files, hidden folders and clutter (the walk of the app's folder scan). */
async function constructFilesOf(root: string): Promise<string[]> {
  const { isSequenceFile } = await import('../io/fileTypes')
  const out: string[] = []
  const walk = (dir: string) => {
    for (const entry of readdirSync(dir, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name))) {
      if (entry.name.startsWith('.') || entry.name.startsWith('$') || entry.name.startsWith('~$') || entry.name === 'node_modules') continue
      const full = join(dir, entry.name)
      if (entry.isDirectory()) walk(full)
      else if (entry.isFile() && isSequenceFile(entry.name) && !entry.name.toLowerCase().endsWith('.txt')) out.push(full)
    }
  }
  walk(root)
  return out
}

export const searchLibraryOperation: HeadlessOperation = {
  name: 'search-library',
  summary: 'Searches the construct files of folders for a feature by name, a stretch of bases (both strands, IUPAC codes) or a protein sequence, as the Search library window does.',
  stable: true,
  request: {
    folders: ['string'],
    query: { mode: 'enum:feature,sequence,protein', text: 'string', 'featureType?': 'string', 'minLength?': 'integer', 'maxLength?': 'integer' },
    'limit?': 'integer',
  },
  response: {
    filesRead: 'integer',
    unreadable: [{ file: 'string', reason: 'string' }],
    truncated: 'boolean',
    hitCount: 'integer',
    hits: [
      {
        file: 'string',
        construct: 'string',
        length: 'integer',
        circular: 'boolean',
        start: 'integer',
        end: 'integer',
        forward: 'boolean',
        label: 'string',
        'detail?': 'string',
        'rank?': 'integer',
      },
    ],
  },
  example: { folders: ['src/fixtures/headless'], query: { mode: 'feature', text: 'reporter CDS' } },
  notes: [
    'Every folder is read at any depth: all construct files of the formats the app reads (GenBank, FASTA, .dna, .sbd, ...), without .txt files. "unreadable" names the files that could not be read, with the reason; they are not left out in silence.',
    'mode "feature": the text is looked for in the names, types and qualifiers of the annotations ("A + B" asks for several features of one construct), "featureType" limits to one type. mode "sequence": bases, both strands, IUPAC codes, over the origin of a ring (at least 3 bases). mode "protein": amino acids, in the six reading frames (at least 2).',
    '"hits" are listed as the window lists them (the best answer first): "file" is the path relative to the folder given (with the folder in front when several are given), "start" and "end" are 1-based positions in the construct (a hit over the origin has end below start), "forward" says on which strand.',
    '"limit" (default 4000) stops the search after that many hits; "truncated" says so.',
  ],
  async run(req: SearchRequest) {
    if (!req.folders.length) throw new BadRequestError('"folders" needs at least one folder')
    const { recordOfFile } = await import('../search/libraryRecordOfFile')
    const { searchLibrary, flattenHits, isRunnableQuery, MIN_QUERY_LEN } = await import('../search/librarySearch')
    const { withQuietParserWarnings } = await import('../io/quietParserWarnings')
    const { fileObjectOf } = await import('./headlessEnvironment')
    const records = []
    const unreadable: { file: string; reason: string }[] = []
    for (const [i, folder] of req.folders.entries()) {
      const root = pathOfRequest(folder)
      let isDir = false
      try {
        isDir = statSync(root).isDirectory()
      } catch {
        isDir = false
      }
      if (!isDir) throw new BadRequestError(`folder not found: ${folder}`, 'file-not-found')
      for (const full of await constructFilesOf(root)) {
        const rel = relative(root, full).replace(/\\/g, '/')
        const shown = req.folders.length > 1 ? `${basename(root)}/${rel}` : rel
        try {
          records.push(await withQuietParserWarnings(() => recordOfFile(fileObjectOf(full), { folderIdx: i, folderName: basename(root), rel: shown, displayName: basename(full) })))
        } catch (e) {
          unreadable.push({ file: shown, reason: e instanceof Error ? e.message : String(e) })
        }
      }
    }
    const q = { mode: req.query.mode, text: req.query.text, featureType: req.query.featureType, minLength: req.query.minLength, maxLength: req.query.maxLength }
    if (!isRunnableQuery(q)) throw new BadRequestError(`the query is too short for mode "${q.mode}" (at least ${MIN_QUERY_LEN[q.mode]} characters)`)
    const found = searchLibrary(records, q, req.limit)
    const hits = flattenHits(found).map((h) => ({
      file: h.record.rel,
      construct: h.record.name ?? h.record.displayName,
      length: h.record.length,
      circular: h.record.circular,
      start: h.start,
      end: h.end,
      forward: h.forward,
      label: h.label,
      ...(h.detail ? { detail: h.detail } : {}),
      ...(h.rank !== undefined ? { rank: h.rank } : {}),
    }))
    return { filesRead: records.length, unreadable, truncated: !!found.truncated, hitCount: hits.length, hits }
  },
}

// ---- golden-gate ---------------------------------------------------------------------------------------------------------------------------

interface GoldenGateRequest {
  enzyme: string
  parts: ConstructRef[]
  productName?: string
  withGenbank?: boolean
}

export const goldenGateOperation: HeadlessOperation = {
  name: 'golden-gate',
  summary: 'Cuts plasmids with a Type IIS enzyme, finds the ring their overhangs close and makes the product with the annotations of every part (the Modular cloning window\'s method).',
  stable: true,
  request: { enzyme: 'string', parts: [CONSTRUCT_REF_SHAPE], 'productName?': 'string', 'withGenbank?': 'boolean' },
  response: {
    enzyme: { name: 'string', site: 'string' },
    parts: [{ name: 'string', length: 'integer', sites: 'integer', fragments: [{ left: 'string', right: 'string', length: 'integer' }] }],
    notes: ['string'],
    ring: {
      length: 'integer',
      sites: 'integer',
      reversed: 'integer',
      placements: [{ part: 'string', flipped: 'boolean', left: 'string', right: 'string', length: 'integer' }],
    },
    otherRings: 'integer',
    truncated: 'boolean',
    product: { name: 'string', length: 'integer', circular: 'boolean', sequence: 'string', features: [FEATURE_SHAPE], 'genbank?': 'string' },
  },
  example: {
    enzyme: 'BsaI',
    parts: [
      { file: 'src/fixtures/headless/golden-gate-kit/entry-1.gb' },
      { file: 'src/fixtures/headless/golden-gate-kit/entry-2.gb' },
      { file: 'src/fixtures/headless/golden-gate-kit/entry-3.gb' },
      { file: 'src/fixtures/headless/golden-gate-kit/destination.gb' },
    ],
  },
  notes: [
    '"enzyme" is the name of an enzyme that cuts outside its recognition site and leaves a 5\' overhang (BsaI, BsmBI, BbsI, SapI, AarI/PaqCI, ...). Every plasmid is cut at its sites; its fragments are joined by their overhangs, in either direction, into the ring the chosen plasmids close.',
    '"parts[].fragments" are the pieces between two cuts with their overhangs (the top strand reading from the left cut). "notes" names a plasmid that has no site of the enzyme or more than two.',
    '"ring" is the best ring: the placed fragments in order with their overhangs in the direction of the ring ("flipped": the fragment lies as its plasmid\'s bottom strand), "sites" the recognition sites left in the product (a ring that has sites is cut again by the reaction), "otherRings" the other rings without a site. "truncated": the search stopped before every arrangement was tried.',
    '"product" is the ring as a construct with the annotations of every part moved into its coordinates (a feature across a cut is drawn to the edge and marked "<" or ">" in its name with a note; a primer across a cut is dropped) and one annotation per part named after its plasmid. "withGenbank": true adds the GenBank text of the product.',
    'Without a ring the answer is an error of kind "no-ring" with the chains the plasmids form and what blocks them.',
  ],
  async run(req: GoldenGateRequest) {
    if (req.parts.length < 2) throw new BadRequestError('"parts" needs at least two plasmids')
    const { resolveEnzyme } = await import('../tools/goldengate/systemEnzyme')
    const { partOf } = await import('../tools/goldengate/fragmentIndex')
    const { assemblyState } = await import('../tools/goldengate/assemblyState')
    const { productOf, productFileName } = await import('../tools/goldengate/assemble')
    const { toSearchRecord } = await import('../search/librarySearch')
    const enzyme = resolveEnzyme(req.enzyme)
    if (!enzyme) throw new BadRequestError(`the app does not know an enzyme named "${req.enzyme}"`)
    const parts: SourcePart[] = []
    for (const [i, ref] of req.parts.entries()) {
      const c = await loadConstruct(ref, `parts[${i}]`)
      const displayName = ref.name ?? (ref.file ? basename(ref.file) : (ref.fileName ?? `part ${i + 1}`))
      const record = toSearchRecord(c.sequenceData, { folderIdx: 0, folderName: 'request', rel: `${i}/${displayName}`, displayName })
      parts.push(partOf({ ...record, circular: c.circular }))
    }
    const state = assemblyState(parts, enzyme, undefined, [], new Set())
    const partsOut = state.digests.map((d) => ({
      name: d.part.name,
      length: d.part.sequence.length,
      sites: d.layout.sites,
      fragments: d.layout.spans.map((s) => ({ left: s.left, right: s.right, length: s.topLen })),
    }))
    const notes = state.notes.map((n) => `${n.partName}: ${n.text}`)
    if (!state.ring) {
      throw new NoResultError('no-ring', 'the plasmids do not close a ring', {
        parts: partsOut,
        notes,
        truncated: state.truncated,
        chains: state.chains.map((c) => ({ left: c.left, right: c.right, parts: c.links.map((l) => parts.find((p) => p.id === l.partId)?.name ?? l.partId) })),
      })
    }
    const ring = state.ring
    const fallbackName = `Assembly of ${ring.placements.length} parts`
    const product = productOf(ring, (o) => o, productFileName(req.productName ?? '', fallbackName))
    const { genbankTextOfRebuilt } = await import('../io/exportSequence')
    const asConstruct = constructJsonOf({ ...product, features: product.features.map((f) => ({ ...f })) }, { withSequence: false })
    return {
      enzyme: { name: enzyme.name, site: String(enzyme.site).toUpperCase() },
      parts: partsOut,
      notes,
      ring: {
        length: ring.length,
        sites: ring.sites,
        reversed: ring.reversed,
        placements: ring.placements.map((p) => ({ part: p.part.name, flipped: p.flipped, left: p.left, right: p.right, length: p.seq.length })),
      },
      otherRings: state.otherRings,
      truncated: state.truncated,
      product: {
        name: product.name,
        length: product.sequence.length,
        circular: true,
        sequence: product.sequence,
        features: asConstruct.features,
        ...(req.withGenbank ? { genbank: genbankTextOfRebuilt({ ...product }) } : {}),
      },
    }
  },
}
