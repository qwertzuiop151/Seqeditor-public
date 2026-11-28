// A joined feature (the exons of a CDS: join(...)) of a plasmid keeps its exons in the Golden Gate product. Before, the library index kept no `locations`, `SourceFeature` had none and `productOf` placed one
// range from the first base of the first exon to the last base of the last, so the product drew, counted and wrote the intron as coding (structure list A4 of the Golden Gate follow-up report, 25.11.2026;
// measured on the lab's plasmids: T7 RNA polymerase in three of them). A feature cut at the edge of the fragment keeps its exons that lie inside, each cut to the edge, and says so.
// Expected values follow from the arrangement written here and from the BASES the exons cover, never from the code under test.
import { genbankToJson } from '@teselagen/bio-parsers'
import { describe, expect, it } from 'vitest'
import { genbankTextOfRebuilt } from '../../io/exportSequence'
import { toSearchRecord } from '../../search/librarySearch'
import { revComp } from '../../util/dna'
import { digestPart, productOf, solveRings, type ProductData, type SourceFeature, type SourcePart } from './assemble'
import { fragmentIdentity } from './fragmentIndex'
import { BSAI, OH, dest, entry, filler } from './syntheticParts'

// The entry plasmid: 300 bases of backbone, the site (6), one pad base, the left overhang (4), the insert (140), the right overhang (4), pad, site, 300 bases of backbone: 762 bases.
const INSERT_AT = 300 + 6 + 1 + 4
const INSERT_LENGTH = 140
const N = 300 + 6 + 1 + 4 + INSERT_LENGTH + 4 + 1 + 6 + 300
// Read the way it lies, the fragment is the top strand from the left cut to the right cut, the overhang at its left included: bases 307 to 450. Read from the other strand it is the bottom strand from the
// bottom cut on the left (4 bases further on) to the end of the right overhang: bases 311 to 454.
const TOP = { start: 300 + 6 + 1, end: INSERT_AT + INSERT_LENGTH } // end: the first base that is NOT in it
const BOTTOM = { start: INSERT_AT, end: INSERT_AT + INSERT_LENGTH + 4 }

type Exon = { start: number; end: number }
const exon = (from: number, to: number): Exon => ({ start: from, end: to })
const length = (exons: Exon[]) => exons.reduce((s, e) => s + e.end - e.start + 1, 0)
const joined = (name: string, exons: Exon[], over: Partial<SourceFeature> = {}): SourceFeature => ({ name, type: 'CDS', start: exons[0].start, end: exons[exons.length - 1].end, locations: exons, strand: 1, qualifiers: { gene: [name] }, ...over })

// Seven joined features, each at a place that matters (plasmid coordinates, exons in the order of the file):
const FEATURES: SourceFeature[] = [
  joined('whole', [exon(INSERT_AT + 10, INSERT_AT + 29), exon(INSERT_AT + 60, INSERT_AT + 89)]), // both exons inside the fragment
  joined('minus', [exon(INSERT_AT + 10, INSERT_AT + 29), exon(INSERT_AT + 60, INSERT_AT + 89)], { strand: -1 }), // the same on the other strand
  joined('threeExons', [exon(INSERT_AT + 5, INSERT_AT + 14), exon(INSERT_AT + 30, INSERT_AT + 44), exon(INSERT_AT + 70, INSERT_AT + 84)]),
  joined('leftCut', [exon(TOP.start - 6, TOP.start + 13), exon(INSERT_AT + 40, INSERT_AT + 59)]), // the first exon begins 6 bases before the fragment
  joined('rightCut', [exon(INSERT_AT + 100, INSERT_AT + 119), exon(TOP.end - 8, TOP.end + 11)]), // the last exon runs 12 bases past the fragment
  joined('intronAtTheEdge', [exon(100, 119), exon(INSERT_AT + 20, INSERT_AT + 39)]), // the first exon lies in the backbone, the intron runs across the edge
  joined('inAnIntron', [exon(100, 119), exon(650, 669)]), // the whole fragment lies in the intron
]
const INSERT_BASES = filler(INSERT_LENGTH, 21)

/** An insert plasmid whose fragment lies the way it is stored (`turned` false) or is read from its other strand by the ring (the overhangs the other way round). */
function insertPart(turned: boolean, features: SourceFeature[] = FEATURES): SourcePart {
  const [left, right] = turned ? [revComp(OH.B), revComp(OH.A)] : [OH.A, OH.B]
  return entry('pInsert', left, INSERT_BASES, right, 22, BSAI, features.map((f) => ({ ...f })))
}

/** The product of the ring of the backbone and the insert plasmid, with where the insert's fragment begins in it and whether it lies reversed. */
function productWith(insert: SourcePart) {
  const backbone = dest('pBackbone', OH.A, OH.B, 23).part
  const { rings } = solveRings([digestPart(backbone, BSAI), digestPart(insert, BSAI)], BSAI)
  const ring = rings.find((r) => r.sites === 0)!
  let offset = 0
  for (const p of ring.placements) {
    if (p.part.id === insert.id) break
    offset += p.seq.length
  }
  const product = productOf(ring, (o) => o, 'product')
  return { product, flipped: ring.placements.find((p) => p.part.id === insert.id)!.flipped, offset }
}

const bare = (name: string) => name.replace(/^</, '').replace(/>$/, '')
const featureOf = (p: ProductData, name: string) => p.features.find((f) => bare(f.name) === name)

/**
 * What the arrangement says of one joined feature in the product: the exons that lie inside the fragment, cut to it, where they stand in the product, and the sign and the note of a feature the cut took
 * something of. Written from the numbers above (the fragment is bases 307 to 450 as it lies and 311 to 454 reversed), not from the code.
 */
function expected(f: SourceFeature, flipped: boolean, offset: number) {
  const ext = flipped ? BOTTOM : TOP
  const exons = f.locations!
  const inside = exons.map((e) => ({ from: Math.max(e.start, ext.start), to: Math.min(e.end, ext.end - 1) })).filter((e) => e.from <= e.to)
  if (!inside.length) return null
  const placed = inside
    .map((e) => (flipped ? { start: offset + (ext.end - 1 - e.to), end: offset + (ext.end - 1 - e.from) } : { start: offset + e.from - ext.start, end: offset + e.to - ext.start }))
    .sort((a, b) => a.start - b.start)
  const shown = inside.reduce((s, e) => s + e.to - e.from + 1, 0)
  const total = length(exons)
  const goesOnLeft = flipped ? exons[exons.length - 1].end >= ext.end : exons[0].start < ext.start
  const goesOnRight = flipped ? exons[0].start < ext.start : exons[exons.length - 1].end >= ext.end
  const past = goesOnLeft && goesOnRight ? 'both its ends' : goesOnLeft ? 'its left end' : 'its right end'
  const cut = goesOnLeft || goesOnRight
  return {
    name: cut ? `${goesOnLeft ? '<' : ''}${f.name}${goesOnRight ? '>' : ''}` : f.name,
    locations: placed.length > 1 ? placed : undefined,
    start: placed[0].start,
    end: placed[placed.length - 1].end,
    strand: flipped ? -f.strand : f.strand,
    notes: { gene: [f.name], ...(cut ? { note: [`Partial annotation: ${shown} of ${total} bp are in this part; the original continues past ${past}.`] } : {}) },
    // the bases of each exon of the product, from the plasmid it was cut from: as they lie, or the reverse complement where the part lies reversed
    bases: (original: string) => (flipped ? inside.slice().reverse().map((e) => revComp(original.slice(e.from, e.to + 1))) : inside.map((e) => original.slice(e.from, e.to + 1))),
  }
}

for (const turned of [false, true]) {
  describe(`the product of an insert that ${turned ? 'the ring reads from its other strand' : 'lies the way it is stored'}`, () => {
    const insert = insertPart(turned)
    const made = productWith(insert)

    it('is the arrangement that was built (control): the insert lies reversed in the ring or not, as its overhangs say', () => {
      expect(made.flipped).toBe(turned)
    })

    for (const f of FEATURES) {
      it(`${f.name}: the exons that lie in the fragment are in the product, one feature, where their bases lie, with the sign and the note of what the cut took`, () => {
        const want = expected(f, made.flipped, made.offset)
        const got = made.product.features.filter((x) => bare(x.name) === f.name)
        if (!want) {
          expect(got, 'a feature with no base in the fragment is not in the product').toEqual([])
          return
        }
        expect(got).toHaveLength(1)
        const [g] = got
        expect({ name: g.name, start: g.start, end: g.end, strand: g.strand, locations: g.locations, notes: g.notes }).toEqual({ name: want.name, start: want.start, end: want.end, strand: want.strand, locations: want.locations, notes: want.notes })
        // the exons stand on the bases of the exons: read from the product, they are the bases of the plasmid (reverse complemented where the part lies reversed)
        const exonsOfProduct = g.locations ?? [{ start: g.start, end: g.end }]
        expect(exonsOfProduct.map((e) => made.product.sequence.slice(e.start, e.end + 1))).toEqual(want.bases(insert.sequence))
        // and the introns are not in the feature: between two exons there are bases that belong to no exon
        if (g.locations) for (let i = 1; i < g.locations.length; i++) expect(g.locations[i].start).toBeGreaterThan(g.locations[i - 1].end + 1)
      })
    }
  })
}

describe('the exons of a feature are written as a join and read back as one', () => {
  const made = productWith(insertPart(false))

  it('the GenBank text of the product says join(...) with the exons 1-based, complement(join(...)) on the other strand, and a reader finds the same exons', () => {
    const text = genbankTextOfRebuilt({ ...made.product })
    const one = (e: { start: number; end: number }) => `${e.start + 1}..${e.end + 1}`
    const whole = featureOf(made.product, 'whole')!
    expect(text).toContain(`join(${whole.locations!.map(one).join(',')})`)
    expect(text).toContain(`complement(join(${featureOf(made.product, 'minus')!.locations!.map(one).join(',')}))`)
    const read = genbankToJson(text)[0].parsedSequence.features as { name: string; strand: number; locations?: { start: number; end: number }[] }[]
    for (const name of ['whole', 'minus', 'threeExons', 'rightCut']) {
      const mine = featureOf(made.product, name)!
      const back = read.find((r) => bare(r.name) === name)!
      expect(back.locations!.map((l) => [l.start, l.end]), name).toEqual(mine.locations!.map((l) => [l.start, l.end]))
    }
    // a feature of which only one exon is inside (the other lies past the cut) is an ordinary range: no join
    const edge = featureOf(made.product, 'intronAtTheEdge')!
    expect(edge.locations).toBeUndefined()
    expect(read.find((r) => bare(r.name) === 'intronAtTheEdge')!.locations?.length ?? 1).toBe(1)
  })
})

describe('the same plasmid under another origin or on the other strand gives the same product', () => {
  const reference = productWith(insertPart(false)).product

  /** The plasmid with its first base moved to where base `r` was: every position shifts, an exon that spans the new origin is one exon with end < start (as the readers give it), the order of the exons of a feature stays. */
  const rotated = (part: SourcePart, r: number): SourcePart => {
    const at = (p: number) => (p - r + N) % N
    const features = part.features.map((f) => ({
      ...f,
      start: at(f.start),
      end: at(f.end),
      locations: f.locations!.map((e) => exon(at(e.start), at(e.end))),
    }))
    return { ...part, sequence: part.sequence.slice(r) + part.sequence.slice(0, r), features }
  }
  /** The plasmid as its reverse complement: the same bases read from the other strand, every feature and exon turned with it (a joined feature is listed by ascending position). */
  const reversedStored = (part: SourcePart): SourcePart => ({
    ...part,
    sequence: revComp(part.sequence),
    features: part.features.map((f) => ({ ...f, start: N - 1 - f.end, end: N - 1 - f.start, strand: (f.strand === 1 ? -1 : 1) as 1 | -1, locations: f.locations!.map((e) => exon(N - 1 - e.end, N - 1 - e.start)).sort((a, b) => a.start - b.start) })),
  })

  // the joined features only: the marker of a part says whether the part lies reversed in the product, which a plasmid stored the other way round rightly changes
  const key = (p: ProductData) => JSON.stringify(p.features.filter((f) => FEATURES.some((x) => x.name === bare(f.name))).map((f) => [f.name, f.type, f.start, f.end, f.strand, f.locations ?? null, f.notes]))
  /** The control of every comparison below: the products are the same AND they hold the exons (two products that both lost them would be the same too). */
  const holdsTheExons = (p: ProductData) => [featureOf(p, 'whole')?.locations?.length, featureOf(p, 'threeExons')?.locations?.length]

  for (const [what, at] of [
    ['between two exons of a feature', INSERT_AT + 45],
    ['inside an exon of a feature (the exon spans the new origin)', INSERT_AT + 20],
    ['in the backbone, inside an exon', 110],
    ['at the first base of the fragment', 300 + 6 + 1],
    ['inside the left overhang', 300 + 6 + 1 + 2],
  ] as const) {
    it(`the origin ${what}: the features of the product are the ones of the reference`, () => {
      const turnedPlasmid = rotated(insertPart(false), at)
      const made = productWith(turnedPlasmid)
      expect(made.product.sequence).toBe(reference.sequence)
      expect(holdsTheExons(made.product)).toEqual([2, 3])
      expect(key(made.product)).toBe(key(reference))
    })
  }

  it('stored as its reverse complement: the features of the product are the ones of the reference, the exons turned with the plasmid', () => {
    const made = productWith(reversedStored(insertPart(false)))
    expect(made.product.sequence).toBe(reference.sequence)
    expect(holdsTheExons(made.product)).toEqual([2, 3])
    expect(key(made.product)).toBe(key(reference))
  })
})

describe('fragments that differ only in the exons of a feature are not the same part', () => {
  it('the identity of a fragment tells two exon structures apart and does not tell apart two plasmids that state the same exons', () => {
    const part = (exons: Exon[]) => insertPart(false, [joined('cds', exons)])
    const identityOf = (p: SourcePart) => {
      const span = { index: 0, left: OH.A, right: OH.B, topStart: TOP.start, topLen: TOP.end - TOP.start, botStart: BOTTOM.start, botLen: BOTTOM.end - BOTTOM.start, siteCount: 0 }
      return fragmentIdentity(span, p.sequence.slice(TOP.start, TOP.end), p.features, N)
    }
    const a = part([exon(INSERT_AT + 10, INSERT_AT + 29), exon(INSERT_AT + 60, INSERT_AT + 89)])
    const b = part([exon(INSERT_AT + 10, INSERT_AT + 39), exon(INSERT_AT + 70, INSERT_AT + 89)]) // the same stretch of 80 bases, other exons
    expect(identityOf(a)).not.toBe(identityOf(b))
    expect(identityOf(a)).toBe(identityOf(part([exon(INSERT_AT + 10, INSERT_AT + 29), exon(INSERT_AT + 60, INSERT_AT + 89)])))
  })
})

describe('the library index keeps the exons of a joined feature', () => {
  const parsed = {
    name: 'p',
    circular: true,
    sequence: 'ACGT'.repeat(100),
    features: [
      { name: 'cds', type: 'CDS', start: 10, end: 90, strand: 1, locations: [{ start: 10, end: 30 }, { start: 70, end: 90 }] },
      { name: 'plain', type: 'misc_feature', start: 100, end: 120, strand: 1 },
      { name: 'oneSegment', type: 'CDS', start: 200, end: 250, strand: 1, locations: [{ start: 200, end: 250 }] },
    ],
  }
  const record = toSearchRecord(parsed, { folderIdx: 0, folderName: 'kit', rel: 'p.gb', displayName: 'p.gb' })
  it('has the segments of the joined feature as the parser listed them, and none on a plain one or on one that lists a single segment', () => {
    expect(record.features.find((f) => f.name === 'cds')!.locations).toEqual([{ start: 10, end: 30 }, { start: 70, end: 90 }])
    expect(record.features.find((f) => f.name === 'plain')!.locations).toBeUndefined()
    expect(record.features.find((f) => f.name === 'oneSegment')!.locations).toBeUndefined()
  })

  it('is what a GenBank file with join(...) gives the index, read by the same parser as the editor', () => {
    const text = [
      'LOCUS       pJoin                    420 bp    DNA     circular SYN 01-JAN-2026',
      'FEATURES             Location/Qualifiers',
      '     CDS             join(11..31,71..91)',
      '                     /label="cds"',
      'ORIGIN',
      ...Array.from({ length: 7 }, (_, i) => `${String(i * 60 + 1).padStart(9)} ${'acgtacgtac '.repeat(6).trim()}`),
      '//',
      '',
    ].join('\n')
    const [{ parsedSequence }] = genbankToJson(text)
    const rec = toSearchRecord(parsedSequence, { folderIdx: 0, folderName: 'kit', rel: 'pJoin.gb', displayName: 'pJoin.gb' })
    expect(rec.features[0].locations).toEqual([{ start: 10, end: 30 }, { start: 70, end: 90 }])
  })
})
