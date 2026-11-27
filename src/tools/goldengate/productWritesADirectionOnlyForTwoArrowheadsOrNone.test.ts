// Golden Gate product: the /direction qualifier of an annotation. A feature drawn with two arrowheads or none (arrowheadType BOTH or NONE) says so in /direction; one arrowhead along the strand
// (TOP or BOTTOM: what OVE's own dialog leaves on every feature it saves) is the default and says nothing, as the app's own writer (io/reconcileDirection.ts) writes none for it.
// Side finding from the Custom cloning report of package 6 (cc1b-05, cc2-12): `productOf` turned ANY arrowhead into a /direction note, so a product held /direction="TOP", which is not
// in the INSDC vocabulary. A one-sided /direction arrow of the part (LEFT, RIGHT) still turns with a part that lies reversed. Expected values follow from the arrangement written here.
import { describe, expect, it } from 'vitest'
import { revComp } from '../../util/dna'
import { digestPart, productOf, solveRings, type SourceFeature, type SourcePart } from './assemble'
import { BSAI, OH, dest, entry, filler } from './syntheticParts'

const INSERT_AT = 300 + 6 + 1 + 4 // the first base of the insert of an entry plasmid
const on = (name: string, at: number, extra: Partial<SourceFeature> = {}): SourceFeature => ({ name, type: 'misc_feature', start: INSERT_AT + at, end: INSERT_AT + at + 9, strand: 1, qualifiers: {}, ...extra })
const features: SourceFeature[] = [
  on('arrowTop', 0, { arrowheadType: 'TOP' }),
  on('arrowBottom', 12, { arrowheadType: 'BOTTOM' }),
  on('arrowBoth', 24, { arrowheadType: 'BOTH' }),
  on('arrowNone', 36, { arrowheadType: 'NONE' }),
  on('arrowLeft', 48, { qualifiers: { direction: ['LEFT'] } }),
  on('arrowBothAndDirectionRight', 60, { arrowheadType: 'BOTH', qualifiers: { direction: ['RIGHT'] } }),
  on('noArrow', 72),
]

/** The plasmid as its reverse complement: the same bases read from the other strand, every annotation turned with it. */
const storedReversed = (p: SourcePart): SourcePart => {
  const n = p.sequence.length
  return { ...p, sequence: revComp(p.sequence), features: p.features.map((f) => ({ ...f, start: n - 1 - f.end, end: n - 1 - f.start, strand: (f.strand === 1 ? -1 : 1) as 1 | -1 })) }
}

/** The product of the ring of the backbone and the insert part, and whether the insert lies reversed in it: what each annotation of the insert carries in its notes. */
function productOfWith(insert: SourcePart) {
  const backbone = dest('pBackbone', OH.A, OH.B, 23).part
  const { rings } = solveRings([digestPart(backbone, BSAI), digestPart(insert, BSAI)], BSAI)
  const ring = rings.find((r) => r.sites === 0)!
  const product = productOf(ring, (o) => o, 'product')
  const notes = (name: string) => product.features.find((f) => f.name === name)?.notes
  const at = (name: string) => product.features.find((f) => f.name === name)
  return { reversed: ring.placements.find((p) => p.part.id === insert.id)!.flipped, direction: (name: string) => notes(name)?.direction, has: (name: string) => notes(name) !== undefined, at, sequence: product.sequence }
}

/** Where an annotation lies in the product, found from its BASES: the ten bases it covers in the plasmid as it was built are looked up in the product, which reads the insert the same way. */
function expectedPlace(original: SourcePart, f: SourceFeature, sequence: string) {
  const bases = original.sequence.slice(f.start, f.end + 1)
  const start = sequence.indexOf(bases)
  return { unique: start >= 0 && start === sequence.lastIndexOf(bases), start, end: start + bases.length - 1 }
}

describe('the product of an insert that lies the way it is stored', () => {
  const insert = entry('pInsert', OH.A, filler(120, 21), OH.B, 22, BSAI, features)
  const made = productOfWith(insert)

  it('is the arrangement that was built (control): the insert is not reversed, and every annotation of it is in the product', () => {
    expect(made.reversed).toBe(false)
    for (const f of features) expect(made.has(f.name), f.name).toBe(true)
  })

  it('writes no /direction for one arrowhead along the strand (TOP, BOTTOM) or for none of the sort', () => {
    expect(made.direction('arrowTop')).toBeUndefined()
    expect(made.direction('arrowBottom')).toBeUndefined()
    expect(made.direction('noArrow')).toBeUndefined()
  })

  it('writes /direction for two arrowheads (BOTH) and for none (NONE)', () => {
    expect(made.direction('arrowBoth')).toEqual(['BOTH'])
    expect(made.direction('arrowNone')).toEqual(['NONE'])
  })

  it('keeps the /direction the annotation has, over its arrowhead', () => {
    expect(made.direction('arrowLeft')).toEqual(['LEFT'])
    expect(made.direction('arrowBothAndDirectionRight')).toEqual(['RIGHT'])
  })

  it('puts every annotation over its bases, on its strand', () => {
    for (const f of features) {
      const place = expectedPlace(insert, f, made.sequence)
      expect(place.unique, `${f.name}: its bases are in the product once`).toBe(true)
      expect(made.at(f.name), f.name).toMatchObject({ start: place.start, end: place.end, strand: 1 })
    }
  })
})

describe('the product of an insert that lies reversed', () => {
  const original = entry('pInsert', OH.A, filler(120, 21), OH.B, 22, BSAI, features)
  const insert = storedReversed(original)
  const made = productOfWith(insert)

  it('is the arrangement that was built (control): the insert is reversed, and every annotation of it is in the product', () => {
    expect(made.reversed).toBe(true)
    for (const f of features) expect(made.has(f.name), f.name).toBe(true)
  })

  it('turns a one-sided /direction arrow with the part, and not a statement of two arrowheads or none', () => {
    expect(made.direction('arrowLeft')).toEqual(['RIGHT'])
    expect(made.direction('arrowBothAndDirectionRight')).toEqual(['LEFT'])
    expect(made.direction('arrowBoth')).toEqual(['BOTH'])
    expect(made.direction('arrowNone')).toEqual(['NONE'])
  })

  it('still writes no /direction for one arrowhead along the strand', () => {
    expect(made.direction('arrowTop')).toBeUndefined()
    expect(made.direction('arrowBottom')).toBeUndefined()
  })

  it('puts every annotation over its bases, on the strand it had before the plasmid was stored the other way round', () => {
    for (const f of features) {
      const place = expectedPlace(original, f, made.sequence)
      expect(place.unique, `${f.name}: its bases are in the product once`).toBe(true)
      expect(made.at(f.name), f.name).toMatchObject({ start: place.start, end: place.end, strand: 1 })
    }
  })
})
