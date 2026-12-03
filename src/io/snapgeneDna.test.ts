// The reader of SnapGene .dna files (io/snapgeneDna.ts). Three kinds of evidence, none of which asks the reader what it should say:
//   1. a file made here by hand, packet by packet, with every rule of the format in it (a gap segment, rich text in a value, a value with a line break, an int and a predefined value, a qualifier that
//      stands twice, a feature across the origin, the three directions, the primer sites SnapGene does not show), and the answer written out by hand;
//   2. ten real files of public test collections (src/fixtures/dna/), against the expectation that dev/dna-compat/dna-expected-from-the-packets-checked-by-biopython.py made from the packets of
//      each file with an own parser and checked against the SnapGene reader of Biopython;
//   3. the files that are no SnapGene file.
import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { parseSnapgeneDna, parseXml } from './snapgeneDna'

const utf8 = (s: string) => new TextEncoder().encode(s)
function packet(type: number, data: Uint8Array): Uint8Array {
  const out = new Uint8Array(5 + data.length)
  out[0] = type
  new DataView(out.buffer).setUint32(1, data.length, false)
  out.set(data, 5)
  return out
}
const concat = (parts: Uint8Array[]) => {
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0))
  let at = 0
  for (const p of parts) {
    out.set(p, at)
    at += p.length
  }
  return out
}
const COOKIE = packet(0x09, concat([utf8('SnapGene'), new Uint8Array([0, 1, 0, 15, 0, 20])]))
const dnaPacket = (bases: string, circular: boolean) => packet(0x00, concat([new Uint8Array([circular ? 1 : 0]), utf8(bases)]))
const xmlPacket = (type: number, xml: string) => packet(type, utf8(xml))
const BASES = 'ACGT'.repeat(8) // 32 bases

describe('parseXml', () => {
  it('reads attributes in both kinds of quotes, entities, self-closing tags, nesting and text', () => {
    const root = parseXml(`<?xml version="1.0"?><!-- a comment --><A x="1 &amp; 2" y='say "hi"'><B/><C>t&lt;1&#33;&#x21;</C><D><![CDATA[<raw & text>]]></D></A>`)
    const a = root.children[0]
    expect(a.tag).toBe('A')
    expect(a.attrs).toEqual({ x: '1 & 2', y: 'say "hi"' })
    expect(a.children.map((c) => c.tag)).toEqual(['B', 'C', 'D'])
    expect(a.children[1].text).toBe('t<1!!')
    expect(a.children[2].text).toBe('<raw & text>')
  })

  it('decodes an entity once: &amp;lt; is the text &lt;, not a tag', () => {
    expect(parseXml('<A v="&amp;lt;"/>').children[0].attrs.v).toBe('&lt;')
  })

  it('keeps a > inside an attribute value', () => {
    expect(parseXml('<A v="a>b"/>').children[0].attrs.v).toBe('a>b')
  })
})

describe('a file made by hand', () => {
  const features = `<?xml version="1.0"?><Features nextValidID="3">
    <Feature recentID="0" name="CDS &amp; more" directionality="2" type="CDS">
      <Segment range="3-10" color="#993366" type="standard"/>
      <Segment range="11-15" color="noColor" type="gap"/>
      <Segment range="16-20" color="#993366" type="standard"/>
      <Q name="note"><V text="&lt;html&gt;&lt;body&gt;first line&#10;second line&lt;/body&gt;&lt;/html&gt;"/></Q>
      <Q name="note"><V text="again"/></Q>
      <Q name="codon_start"><V int="1"/></Q>
      <Q name="transl_table"><V predef="Standard"/></Q>
      <Q name="gene"><V text="geneX"/><V text="geneY"/></Q>
      <Q name="label"><V text="CDS &amp; more"/></Q>
      <Q name="color"><V text="#112233"/></Q>
    </Feature>
    <Feature name="across the origin"><Segment range="29-4"/></Feature>
    <Feature name="both ways" directionality="3" type="promoter"><Segment range="1-2"/><Q name="label"><V text="another label"/></Q></Feature>
  </Features>`
  const primers = `<?xml version="1.0"?><Primers nextValidID="2"><HybridizationParams minContinuousMatchLen="10" minMeltingTemperature="40"/>
    <Primer recentID="0" name="fwd" sequence="ACGTACGTAC">
      <BindingSite location="2-11" boundStrand="0" annealedBases="ACGTACGTAC" meltingTemperature="55" simplified="0"/>
      <BindingSite location="20-29" boundStrand="1" annealedBases="GTACGTACGT" meltingTemperature="55" simplified="0"/>
      <BindingSite location="5-9" boundStrand="0" annealedBases="ACGTA" meltingTemperature="60"/>
      <BindingSite location="2-11" boundStrand="0" annealedBases="ACGTACGTAC" meltingTemperature="55" simplified="1"/>
      <BindingSite location="12-21" boundStrand="0" annealedBases="ACGTACGTAC" meltingTemperature="35"/>
    </Primer>
  </Primers>`
  const notes = `<Notes><UUID>abc</UUID><CustomMapLabel>My map</CustomMapLabel><Description>&lt;html&gt;&lt;body&gt;A description&lt;/body&gt;&lt;/html&gt;</Description></Notes>`
  const file = concat([COOKIE, dnaPacket(BASES, true), xmlPacket(0x0a, features), xmlPacket(0x05, primers), xmlPacket(0x06, notes), xmlPacket(0x1c, '<EnzymeVisibilities vals=""/>')])
  const dna = parseSnapgeneDna(file)

  it('reads the bases, the topology, the name and the description of the map', () => {
    expect(dna.sequence).toBe(BASES)
    expect(dna.circular).toBe(true)
    expect(dna.name).toBe('My map')
    expect(dna.description).toBe('A description')
    expect(parseSnapgeneDna(concat([COOKIE, dnaPacket(BASES, false)])).circular).toBe(false)
  })

  it('a reverse feature: its standard segments are its locations and the gap is none; the colour of the segment and the colour qualifier', () => {
    const f = dna.features[0]
    expect([f.name, f.type, f.strand, f.arrowheadType]).toEqual(['CDS & more', 'CDS', -1, 'BOTTOM'])
    expect(f.locations).toEqual([
      { start: 2, end: 9 },
      { start: 15, end: 19 },
    ])
    expect([f.start, f.end]).toEqual([2, 19])
    // the colour qualifier outranks the colour of the segments, and is no note
    expect(f.color).toBe('#112233')
    expect(f.notes).not.toHaveProperty('color')
  })

  it('every qualifier is kept: rich text without its tags, a line break as a space, an int and a predefined value as text, a qualifier that stands twice with the values of both', () => {
    const n = dna.features[0].notes
    expect(n.note).toEqual(['first line second line', 'again'])
    expect(n.codon_start).toEqual(['1'])
    expect(n.transl_table).toEqual(['Standard'])
    expect(n.gene).toEqual(['geneX', 'geneY'])
  })

  it('a /label that only repeats the name is no note; one that says another thing is', () => {
    expect(dna.features[0].notes).not.toHaveProperty('label')
    expect(dna.features[2].notes.label).toEqual(['another label'])
  })

  it('a feature across the origin keeps start after end; no direction is the forward strand without an arrow; both directions has both arrowheads; the type defaults to misc_feature', () => {
    const [, wrapped, both] = dna.features
    expect([wrapped.start, wrapped.end, wrapped.strand, wrapped.arrowheadType, wrapped.type]).toEqual([28, 3, 1, 'NONE', 'misc_feature'])
    expect(wrapped.locations).toBeUndefined()
    expect([both.start, both.end, both.strand, both.arrowheadType, both.type]).toEqual([0, 1, 1, 'BOTH', 'promoter'])
  })

  it('the primer sites SnapGene shows: a site on each strand; not the one under the minimum of bases, the duplicate marked simplified, or the one under the minimum melting temperature', () => {
    expect(dna.primers.map((p) => [p.name, p.strand, p.forward, p.start, p.end])).toEqual([
      ['fwd', 1, true, 2, 11],
      ['fwd', -1, false, 20, 29],
    ])
  })

  it('a file without the optional packets: no features, no primers, no name', () => {
    const bare = parseSnapgeneDna(concat([COOKIE, dnaPacket(BASES, false)]))
    expect([bare.features, bare.primers, bare.name, bare.description]).toEqual([[], [], undefined, undefined])
  })
})

describe('what is no SnapGene file', () => {
  it('a text file, an empty file and a file that begins with another packet', () => {
    expect(() => parseSnapgeneDna(utf8('LOCUS       pUC19'))).toThrow('The file is not a SnapGene file.')
    expect(() => parseSnapgeneDna(new Uint8Array(0))).toThrow('The file is not a SnapGene file.')
    expect(() => parseSnapgeneDna(concat([dnaPacket(BASES, true)]))).toThrow('The file is not a SnapGene file.')
  })

  it('a file that ends inside a packet', () => {
    const whole = concat([COOKIE, dnaPacket(BASES, true)])
    expect(() => parseSnapgeneDna(whole.subarray(0, whole.length - 3))).toThrow('The file ends inside a packet.')
    expect(() => parseSnapgeneDna(whole.subarray(0, COOKIE.length + 2))).toThrow('The file ends inside a packet.')
  })

  it('a file with two sequences, a file without one, a feature without a location', () => {
    expect(() => parseSnapgeneDna(concat([COOKIE, dnaPacket(BASES, true), dnaPacket(BASES, true)]))).toThrow('The file contains more than one sequence.')
    expect(() => parseSnapgeneDna(concat([COOKIE, xmlPacket(0x0a, '<Features/>')]))).toThrow('The file contains no sequence.')
    expect(() => parseSnapgeneDna(concat([COOKIE, dnaPacket(BASES, true), xmlPacket(0x0a, '<Features><Feature name="x"/></Features>')]))).toThrow('A feature of the file has no location.')
  })
})

interface Expected {
  length: number
  features: { name: string; type: string; strand: number; start: number; end: number; locations: { start: number; end: number }[] | null; notes: Record<string, string[]> }[]
  primerSites: { name: string; strand: number; start: number; end: number }[]
}
const expected = JSON.parse(readFileSync(new URL('../fixtures/dna/expected-by-the-packets-and-biopython.json', import.meta.url), 'utf8')) as Record<string, Expected>

describe('real files of public test collections, against what their own packets say', () => {
  for (const [file, want] of Object.entries(expected)) {
    it(`${file}: ${want.features.length} features, ${want.primerSites.length} primer sites`, () => {
      const dna = parseSnapgeneDna(new Uint8Array(readFileSync(new URL(`../fixtures/dna/${file}`, import.meta.url))))
      expect(dna.sequence.length).toBe(want.length)
      expect(
        dna.features.map((f) => ({ name: f.name, type: f.type, strand: f.strand, start: f.start, end: f.end, locations: f.locations ?? null, notes: f.notes })),
      ).toEqual(want.features)
      expect(dna.primers.map((p) => ({ name: p.name, strand: p.strand, start: p.start, end: p.end }))).toEqual(want.primerSites)
    })
  }

  it('the corpus holds what makes the old reader fail: qualifiers, a gap, primer sites, a qualifier with more than one value', () => {
    const all = Object.values(expected)
    expect(all.flatMap((e) => e.features).filter((f) => Object.keys(f.notes).length > 0).length).toBeGreaterThan(30)
    expect(all.reduce((n, e) => n + e.primerSites.length, 0)).toBeGreaterThan(10)
    expect(all.flatMap((e) => e.features).some((f) => Object.values(f.notes).some((v) => v.length > 1))).toBe(true)
    expect(all.flatMap((e) => e.features).some((f) => (f.locations?.length ?? 0) > 1)).toBe(true)
  })
})
