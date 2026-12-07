// The operations that read a construct from a file and write one as GenBank: `read` and `write-genbank`. Both go through the app's own reader and writer, so a file reads as the app
// opens it and a GenBank file is written back as the app saves it (the text of the source kept where nothing changed).
import { CONSTRUCT_JSON_SHAPE, CONSTRUCT_REF_SHAPE, constructJsonOf, loadConstruct, type ConstructRef } from './headlessConstructModel'
import type { HeadlessOperation } from './headlessContract'
import { BadRequestError } from './headlessContract'

interface ReadRequest {
  file?: string
  text?: string
  fileName?: string
  circular?: boolean
  withSequence?: boolean
}

export const readOperation: HeadlessOperation = {
  name: 'read',
  summary: 'Reads a construct file (GenBank, FASTA, SnapGene .dna, SeqBuilder .sbd and the other formats of the app) into JSON: name, topology, length, features and primers.',
  stable: true,
  request: { 'file?': 'string', 'text?': 'string', 'fileName?': 'string', 'circular?': 'boolean', 'withSequence?': 'boolean' },
  response: {
    source: { kind: 'enum:file,text', 'file?': 'string', format: 'string', circularBy: 'enum:open rule,file,request' },
    construct: CONSTRUCT_JSON_SHAPE,
    warnings: ['string'],
  },
  example: { file: 'src/fixtures/headless/synthetic-plasmid-a.gb', withSequence: false },
  notes: [
    'Coordinates are 1-based and inclusive; a feature that crosses the origin of a ring has end below start. A joined feature lists its segments in "locations".',
    'A file opens as the app opens it: a ring, whatever its LOCUS line or header says ("circularBy": "open rule"); a .sbd keeps the topology the file states; "circular" in the request states it explicitly.',
    '"primers" holds the annotations the app keeps in its primer bucket (GenBank primer_bind); an annotation of type PCR_primer is in "features".',
    'Give "file" (a path) or "text" with "fileName" (the text of a file and its name, whose extension names the format).',
  ],
  async run(req: ReadRequest) {
    const ref: ConstructRef = { file: req.file, text: req.text, fileName: req.fileName, circular: req.circular }
    if (req.file === undefined && req.text === undefined) throw new BadRequestError('give "file" or "text"')
    const loaded = await loadConstruct(ref, 'request')
    return {
      source: loaded.source as { kind: 'file' | 'text' } & typeof loaded.source,
      construct: constructJsonOf(loaded.sequenceData, { withSequence: !!req.withSequence }),
      warnings: loaded.warnings,
    }
  },
}

interface WriteGenbankRequest {
  construct: ConstructRef
  name?: string
}

export const writeGenbankOperation: HeadlessOperation = {
  name: 'write-genbank',
  summary: 'Writes a construct as GenBank text with the app\'s writer: a file is written back as the app saves it, bases with annotations are written as a new record.',
  stable: true,
  request: { construct: CONSTRUCT_REF_SHAPE, 'name?': 'string' },
  response: { name: 'string', text: 'string', characters: 'integer', keptSourceText: 'boolean' },
  example: { construct: { file: 'src/fixtures/headless/synthetic-plasmid-a.gb' } },
  notes: [
    '"keptSourceText" is true when the construct came from a GenBank file and the text of that file is the base of the output (what the app does on Save: every line the file had and nothing changed is kept byte for byte).',
    'A construct given as "sequence" with "features" and "primers" (1-based, inclusive) is written as a new record; "name" sets the record name.',
  ],
  async run(req: WriteGenbankRequest) {
    const loaded = await loadConstruct(req.construct, 'construct')
    const { genbankTextOf, genbankTextOfRebuilt } = await import('../io/exportSequence')
    const record = req.name !== undefined ? { ...loaded.sequenceData, name: req.name } : loaded.sequenceData
    const kept = loaded.fromSource && typeof (record as { originalText?: unknown }).originalText === 'string'
    const text = loaded.fromSource ? genbankTextOf(record) : genbankTextOfRebuilt(record)
    return { name: String(record.name ?? loaded.name), text, characters: text.length, keptSourceText: kept }
  },
}
