// Rules of the seed route that a corpus gate cannot state.
//
// The heavy proof is `dev/sbd-re/create-any-construct-gate.mjs`, which runs THIS module over the
// real GenBank collection and checks the free oracles. What is pinned here is the behaviour around
// the edges: an empty construct, an origin-spanning annotation, and the caveats the user is told
// about instead of being silently given a file that says something else.
//
// These run against the SHIPPED seed (`electron/sbd-seed.sbd`) — the same bytes the app reads at
// save time, so a build that ships a different seed fails here rather than in the lab.
import { describe, it, expect } from 'vitest'
import { readFileSync, existsSync } from 'node:fs'
import path from 'node:path'
import { createSbdFromSeed, genbankHeaderOf } from './sbdCreate'
import { sbdBytesFromSeed } from './sbdSave'
import { headerFieldsOf } from './openSbd'
import { readSbdContainer, sequenceResource, sectionBytes } from './sbdContainer'
import { parseBlocks, findBlocksUnder, BLOCK_MAGIC } from './sbdBlockTree'
import { parseSbdBinary } from './sbdBinary'
import { openSbdDocument, documentIsCircular } from './sbdDocument'

/** The topology the written file states (`SBLinear`), read through the document model. */
const readTopology = (bytes: Uint8Array): boolean | null => documentIsCircular(openSbdDocument(bytes))

const SEED_PATH = path.resolve(__dirname, '..', '..', 'electron', 'sbd-seed.sbd')
const seed = existsSync(SEED_PATH) ? new Uint8Array(readFileSync(SEED_PATH)) : null
const ab = (b: Uint8Array) => b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength) as ArrayBuffer

const sequence = 'ACGTTTGCAAGGCCTTAACG'.repeat(50) // 1000 bp

describe('createSbdFromSeed', () => {
  it('the seed ships with the app — without it "Save as .sbd" cannot exist', () => {
    expect(seed, `no seed at ${SEED_PATH}`).not.toBeNull()
  })

  it('refuses a construct with no sequence rather than writing an empty file', () => {
    expect(() => createSbdFromSeed(seed!, { sequence: '' })).toThrow(/no sequence/i)
  })

  it('writes the construct, its annotations and its topology', () => {
    const out = createSbdFromSeed(seed!, {
      sequence,
      circular: false,
      features: [
        { name: 'promoter A', type: 'promoter', start: 10, end: 40, forward: true, notes: { note: ['a strong one'] } },
        { name: 'gene B', type: 'CDS', start: 100, end: 400, forward: false, notes: { gene: ['bla'] } },
      ],
    })
    expect(out.wrote).toBe(2)
    expect(readTopology(out.buffer)).toBe(false)
    const back = parseSbdBinary(ab(out.buffer), 'x.sbd')
    expect(back.sequence.toUpperCase()).toBe(sequence)
    const names = [...back.features, ...back.primers].map((f) => f.name).sort()
    expect(names).toEqual(['gene B', 'promoter A'])
    const gene = back.features.find((f) => f.name === 'gene B')!
    expect([gene.start, gene.end]).toEqual([100, 400])
    expect(gene.forward).toBe(false)
    expect(gene.notes?.gene).toEqual(['bla'])
  })

  it('states circular when the construct is circular', () => {
    const out = createSbdFromSeed(seed!, { sequence, circular: true, features: [{ name: 'x', type: 'CDS', start: 1, end: 9 }] })
    expect(readTopology(out.buffer)).toBe(true)
  })

  it('writes BOTH buckets — a .sbd has one kind of record, and primers live in the other one', () => {
    const out = createSbdFromSeed(seed!, {
      sequence,
      features: [{ name: 'f', type: 'CDS', start: 0, end: 20 }],
      primers: [{ name: 'p', type: 'primer_bind', start: 30, end: 50 }],
    })
    expect(out.wrote).toBe(2)
    const back = parseSbdBinary(ab(out.buffer), 'x.sbd')
    expect([...back.features, ...back.primers].map((f) => f.name).sort()).toEqual(['f', 'p'])
  })

  it('stores an origin-spanning annotation UNROLLED, so it reads back spanning the origin', () => {
    const out = createSbdFromSeed(seed!, {
      sequence,
      circular: true,
      features: [{ name: 'wraps', type: 'misc_feature', start: 990, end: 10, forward: true }],
    })
    const back = parseSbdBinary(ab(out.buffer), 'x.sbd')
    const f = [...back.features, ...back.primers].find((x) => x.name === 'wraps')!
    expect(f.start).toBe(990)
    expect(f.end).toBe(10)
  })

  // INVERTED 2026-11-22. This test required a caveat "a one-base annotation carries
  // no direction". The record has a direction FIELD (sbdRecordLayout.ts; 149 reverse one-base
  // annotations in the corpus), so the direction is written and read back, and no caveat is made.
  it('keeps the direction of a one-base annotation, without a caveat', () => {
    const out = createSbdFromSeed(seed!, {
      sequence,
      features: [{ name: 'point', type: 'misc_feature', start: 50, end: 50, forward: false }],
    })
    expect(out.caveats.join(' ')).not.toMatch(/single base/i)
    const back = parseSbdBinary(ab(out.buffer), 'x.sbd')
    expect(back.features[0]).toMatchObject({ start: 50, end: 50, strand: -1 })
  })

  it('writes every segment of a join', () => {
    const out = createSbdFromSeed(seed!, {
      sequence,
      features: [{ name: 'spliced', type: 'CDS', start: 10, end: 80, locations: [{ start: 10, end: 30 }, { start: 50, end: 80 }] }],
    })
    const back = parseSbdBinary(ab(out.buffer), 'x.sbd')
    expect(back.features[0].locations).toEqual([{ start: 10, end: 30 }, { start: 50, end: 80 }])
    expect(back.features[0]).toMatchObject({ start: 10, end: 80 })
  })

  it('writes a construct without annotations', () => {
    const out = createSbdFromSeed(seed!, { sequence })
    const back = parseSbdBinary(ab(out.buffer), 'x.sbd')
    expect(back.sequence).toBe(sequence)
    expect(back.features.length + back.primers.length).toBe(0)
  })

  it('returns the slot of every annotation that came with an id, for the next save', () => {
    const out = createSbdFromSeed(seed!, {
      sequence,
      features: [{ id: 'b', name: 'second', type: 'CDS', start: 40, end: 60 }, { id: 'a', name: 'first', type: 'CDS', start: 5, end: 25 }],
    })
    expect([...out.slotById].sort()).toEqual([['a', 0], ['b', 1]])
  })

  it('SAYS when a type it cannot colour was written as misc_feature', () => {
    const out = createSbdFromSeed(seed!, {
      sequence,
      features: [{ name: 'odd', type: 'a_type_seqbuilder_never_heard_of', start: 5, end: 25 }],
    })
    expect(out.caveats.join(' ')).toMatch(/misc_feature/)
    const back = parseSbdBinary(ab(out.buffer), 'x.sbd')
    expect(back.features.find((f) => f.name === 'odd')?.type).toBe('misc_feature')
  })

  // INVERTED 2026-11-22. This test required a refusal past 185 annotations ("the
  // view-list id is one byte"). The id is a u32 LE (sbdDocument.ts), so 260 annotations are written.
  it('writes more annotations than one byte could number', () => {
    const many = Array.from({ length: 260 }, (_, i) => ({ name: `f${i}`, type: 'misc_feature', start: i * 3, end: i * 3 + 2 }))
    const out = createSbdFromSeed(seed!, { sequence: sequence.repeat(Math.ceil(800 / sequence.length)), features: many })
    expect(out.wrote).toBe(260)
    const back = parseSbdBinary(ab(out.buffer), 'x.sbd')
    expect(back.features.length).toBe(260)
    expect(back.features[259].name).toBe('f259')
  })
})

describe('what a .sbd cannot hold, said in the user\'s terms', () => {
  // INVERTED 2026-11-22. This test required a refusal of an ambiguity code ("not
  // even an N in 518 corpus files"). The census over all 572 files finds N (one file), and the
  // sequence section is plain text, so the IUPAC nucleotide letters are written. A character that
  // is no nucleotide letter is still refused, with GenBank offered.
  it('writes N and the IUPAC ambiguity letters, and refuses what is no nucleotide letter', () => {
    const out = createSbdFromSeed(seed!, { sequence: 'ACGTKNRYACGT'.repeat(10) })
    expect(parseSbdBinary(ab(out.buffer), 'x.sbd').sequence).toBe('ACGTKNRYACGT'.repeat(10))
    let msg = ''
    try {
      createSbdFromSeed(seed!, { sequence: 'ACGT-ACGT*'.repeat(10) })
    } catch (e) {
      msg = String((e as Error).message)
    }
    expect(msg).toMatch(/not a nucleotide letter/)
    expect(msg).toMatch(/GenBank/)
  })

  // INVERTED 2026-11-22. This test required the name to be RESPELLED ("lacZalpha")
  // because "the format stores one byte per character". SeqBuilder itself stores a non-ASCII name
  // as UTF-8 ("Fünftel 1", 22 corpus records), so the name is written as it is.
  it('keeps a name outside latin-1 as it is', () => {
    const out = createSbdFromSeed(seed!, {
      sequence,
      features: [{ name: 'lacZα (fragment)', type: 'CDS', start: 5, end: 95 }],
    })
    const back = parseSbdBinary(ab(out.buffer), 'x.sbd')
    expect(back.features[0].name).toBe('lacZα (fragment)')
    expect(out.caveats.join(' ')).not.toMatch(/Respelled/)
  })
})

// Added 2026-11-27. A file written from the seed said the SEED's name, saved path and GenBank header
// (measured: resource name and SeqName of the seed, its network path in fileinf, the header of
// another construct in UVTX, which came back on opening as that construct's DEFINITION and
// references). A new file states itself, as SeqBuilder does on every save.
describe('a new .sbd states which file it is', () => {
  const u8 = (b: Uint8Array) => Buffer.from(b).toString('latin1')
  const leU32 = (b: Uint8Array) => (b[0] | (b[1] << 8) | (b[2] << 16) | (b[3] << 24)) >>> 0
  /** The four fields as the file holds them, read through the container and the block trees. */
  function fieldsOf(bytes: Uint8Array) {
    const c = readSbdContainer(bytes)!
    const res = sequenceResource(c)!
    const section = (tag: string) => sectionBytes(bytes, res.sections.find((s) => s.tag === tag)!)
    const tree = (tag: string) => parseBlocks(section(tag), BLOCK_MAGIC.length)!
    const seqName = findBlocksUnder(tree('UVCB'), 'ComInfo', 'SeqName')[0].payload
    const fileinf = tree('UVTL').find((n) => n.tag === 'fileinf')!.payload
    const pathLength = leU32(fileinf)
    return {
      resourceName: new TextDecoder().decode(res.nameField.subarray(1, 1 + res.nameField[0])),
      seqName: new TextDecoder().decode(seqName.subarray(4, 4 + leU32(seqName))),
      seqNameLengthMatches: leU32(seqName) === seqName.length - 4,
      path: new TextDecoder().decode(fileinf.subarray(4, 4 + pathLength)),
      pathTail: u8(fileinf.subarray(4 + pathLength)),
      header: u8(section('UVTX')),
    }
  }
  const header = [
    'LOCUS       pNEW_7                  1000 bp    DNA     circular SYN 27-NOV-2026',
    'DEFINITION  Test construct with its own definition.',
    'ACCESSION   .',
    'VERSION     .',
    'KEYWORDS    .',
    'SOURCE      synthetic DNA construct',
    '  ORGANISM  synthetic DNA construct',
    'COMMENT     written for this test',
  ]
  const genbank = [...header, 'FEATURES             Location/Qualifiers', '     misc_feature    5..95', '                     /label=x', 'ORIGIN', '        1 acgt', '//', ''].join('\n')

  it('states its own name and saved path, never the seed\'s', () => {
    const before = fieldsOf(seed!)
    const out = createSbdFromSeed(seed!, { sequence, path: 'C:\\lab\\constructs\\pNEW_7.sbd' })
    const f = fieldsOf(out.buffer)
    expect(f.resourceName).toBe('pNEW_7')
    expect(f.seqName).toBe('pNEW_7')
    expect(f.seqNameLengthMatches).toBe(true)
    expect(f.path).toBe('C:\\lab\\constructs\\pNEW_7.sbd')
    expect(f.pathTail).toBe('\xff\xff\xff\xff')
    const text = u8(out.buffer)
    if (before.resourceName !== 'pNEW_7') expect(text).not.toContain(before.resourceName)
    expect(text).not.toContain(before.path)
  })

  it('says Untitled when it is written for no file', () => {
    const f = fieldsOf(createSbdFromSeed(seed!, { sequence }).buffer)
    expect([f.resourceName, f.seqName, f.path]).toEqual(['Untitled', 'Untitled', 'Untitled.sbd'])
  })

  it('keeps a long name whole in SeqName and as much of it as the resource field holds', () => {
    const name = 'pNEW_construct_with_a_name_longer_than_the_field_Größe'
    const f = fieldsOf(createSbdFromSeed(seed!, { sequence, path: `D:/plasmids/${name}.sbd` }).buffer)
    expect(f.seqName).toBe(name)
    expect(f.resourceName).toBe(name.slice(0, 39))
    expect(f.path).toBe(`D:/plasmids/${name}.sbd`)
  })

  it('carries the GenBank header of its source, and states none without one', () => {
    const before = fieldsOf(seed!)
    const withHeader = createSbdFromSeed(seed!, { sequence, path: 'C:\\x\\pNEW_7.sbd', headerText: genbankHeaderOf(genbank) })
    expect(fieldsOf(withHeader.buffer).header).toBe(header.map((l) => `${l}\r\n`).join(''))
    expect(parseSbdBinary(ab(withHeader.buffer), 'pNEW_7.sbd').headerText).toContain('Test construct with its own definition.')

    const without = createSbdFromSeed(seed!, { sequence, path: 'C:\\x\\pNEW_8.sbd' })
    expect(fieldsOf(without.buffer).header).toBe('^^\r\n')
    expect(parseSbdBinary(ab(without.buffer), 'pNEW_8.sbd').headerText).toBeUndefined()
    if (before.header.startsWith('LOCUS')) expect(u8(without.buffer)).not.toContain(before.header.split('\r\n')[1])
  })

  it('takes the header of the GenBank file a document was opened from, all the way to reopening it', () => {
    const doc = { sequence, circular: true, features: [], primers: [], originalText: genbank }
    const made = sbdBytesFromSeed(seed!, doc, 'C:\\lab\\pNEW_7.sbd')
    const reopened = parseSbdBinary(ab(made.buffer), 'pNEW_7.sbd')
    expect(headerFieldsOf(reopened.headerText ?? '').definition).toBe('Test construct with its own definition.')
    const plain = sbdBytesFromSeed(seed!, { sequence, circular: true, features: [], primers: [] }, 'C:\\lab\\pNEW_9.sbd')
    expect(parseSbdBinary(ab(plain.buffer), 'pNEW_9.sbd').headerText).toBeUndefined()
  })
})

describe('genbankHeaderOf', () => {
  it('is every line from LOCUS to the line before FEATURES, each ended by CR LF', () => {
    expect(genbankHeaderOf('LOCUS       a 10 bp\nDEFINITION  d.\nFEATURES             Location/Qualifiers\nORIGIN\n//\n')).toBe('LOCUS       a 10 bp\r\nDEFINITION  d.\r\n')
    expect(genbankHeaderOf('LOCUS       a 10 bp\r\nCOMMENT     c\r\n\r\nORIGIN\r\n//')).toBe('LOCUS       a 10 bp\r\nCOMMENT     c\r\n')
  })
  it('is nothing for a text without a LOCUS line', () => {
    expect(genbankHeaderOf('>fasta\nACGT\n')).toBeUndefined()
    expect(genbankHeaderOf(undefined)).toBeUndefined()
  })
})
