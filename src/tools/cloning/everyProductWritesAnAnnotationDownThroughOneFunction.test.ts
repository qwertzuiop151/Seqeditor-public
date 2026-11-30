// The Golden Gate product, the finished construct of a plan and the assembly map put an annotation of a part through the same steps: its qualifiers are carried over, an arrowhead of two or of none
// says so in /direction (an own /direction wins), and a piece that a cut left of a longer annotation says so by a sign at its name and a note. The steps are written once (`productFeatureOf` in
// partAnnotations.ts) after a defect of exactly this kind had stood in all three copies as an inline expression (whole-app review stage 2, package 6: the arrowheads TOP and BOTTOM written as
// /direction). Expected values follow from the arrangement written in each test, never from the code under test.
import { readFileSync, readdirSync } from 'node:fs'
import { join, relative } from 'node:path'
import ts from 'typescript'
import { describe, expect, it } from 'vitest'
import { revComp } from '../../util/dna'
import { digestPart, productOf, solveRings, type SourceFeature, type SourcePart } from '../goldengate/assemble'
import { BSAI, OH, dest, entry, filler } from '../goldengate/syntheticParts'
import { assemblyMapOfPlan } from './assemblyMap'
import { productOfPlan } from './cloningProduct'
import { ALL_SITES, randomDna } from './cloningTestSequences'
import { isFailure, type CloningPart } from './cloningTypes'
import { isHalfAPrimer, productFeatureOf, reversedAnnotation, reversedAnnotations, type PartAnnotation } from './partAnnotations'
import { planCloning } from './planCloning'

const annotation = (extra: Partial<PartAnnotation> = {}): PartAnnotation => ({ name: 'gfp', type: 'CDS', start: 10, end: 69, strand: 1, qualifiers: {}, ...extra })

describe('productFeatureOf: the feature a product makes of an annotation of a part', () => {
  it('carries name, type, strand, place and every qualifier of a whole annotation, and says nothing about a cut', () => {
    const a = annotation({ strand: -1, qualifiers: { gene: ['abc'], note: ['kept'] } })
    expect(productFeatureOf(a, { start: 110, end: 169 }, 'part')).toEqual({ name: 'gfp', type: 'CDS', start: 110, end: 169, strand: -1, notes: { gene: ['abc'], note: ['kept'] } })
  })

  it('writes /direction for two arrowheads and for none, and nothing for one arrowhead along the strand', () => {
    const notesOf = (arrowheadType?: string) => productFeatureOf(annotation({ arrowheadType }), { start: 0, end: 59 }, 'part').notes
    expect(notesOf('BOTH')).toEqual({ direction: ['BOTH'] })
    expect(notesOf('none')).toEqual({ direction: ['NONE'] })
    expect(notesOf('TOP')).toEqual({})
    expect(notesOf('BOTTOM')).toEqual({})
    expect(notesOf(undefined)).toEqual({})
  })

  it('keeps the /direction the annotation has over its arrowhead', () => {
    const f = productFeatureOf(annotation({ arrowheadType: 'BOTH', qualifiers: { direction: ['RIGHT'] } }), { start: 0, end: 59 }, 'part')
    expect(f.notes.direction).toEqual(['RIGHT'])
  })

  it('does not change the qualifiers it was given and does not hand them on: the notes are a copy', () => {
    const qualifiers = { note: ['one'] }
    const f = productFeatureOf(annotation({ arrowheadType: 'BOTH', qualifiers }), { start: 0, end: 59 }, 'part')
    expect(qualifiers).toEqual({ note: ['one'] })
    expect(f.notes).not.toBe(qualifiers)
    const whole = productFeatureOf(annotation({ qualifiers }), { start: 0, end: 59 }, 'part')
    expect(whole.notes).not.toBe(qualifiers)
  })

  it('says by a sign and a note which end of a cut annotation the original goes on past, as the part recorded it', () => {
    const left = productFeatureOf(annotation({ clipped: true, clippedStart: true, fullLength: 100, qualifiers: { note: ['first'] } }), { start: 0, end: 59 }, 'part')
    expect(left.name).toBe('<gfp')
    expect(left.notes.note).toEqual(['first', 'Partial annotation: 60 of 100 bp are in this part; the original continues past its left end.'])
    expect(productFeatureOf(annotation({ clippedEnd: true, fullLength: 100 }), { start: 0, end: 59 }, 'part').name).toBe('gfp>')
    expect(productFeatureOf(annotation({ clippedStart: true, clippedEnd: true, fullLength: 100 }), { start: 0, end: 59 }, 'part').name).toBe('<gfp>')
  })

  it('names what the cut piece is part of, and takes what the product cut further over what the part recorded', () => {
    const a = annotation({ fullLength: 100 })
    const f = productFeatureOf(a, { start: 0, end: 39 }, 'product', { start: false, end: true, shown: 40 })
    expect(f.name).toBe('gfp>')
    expect(f.notes.note).toEqual(['Partial annotation: 40 of 100 bp are in this product; the original continues past its right end.'])
  })

  it('keeps the segments of a joined annotation where the caller places them, and has none otherwise', () => {
    const joined = annotation({ start: 0, end: 60, locations: [{ start: 0, end: 20 }, { start: 40, end: 60 }] })
    const placed = [{ start: 100, end: 120 }, { start: 140, end: 160 }]
    expect(productFeatureOf(joined, { start: 100, end: 160, locations: placed }, 'part')).toMatchObject({ start: 100, end: 160, locations: placed })
    expect('locations' in productFeatureOf(annotation(), { start: 0, end: 59 }, 'part')).toBe(false)
  })

  it('counts the bases of the exons of a joined annotation, not its stretch, where it says how much of it is there', () => {
    const joined = annotation({ start: 0, end: 60, locations: [{ start: 0, end: 20 }, { start: 40, end: 60 }], clippedEnd: true, fullLength: 100 })
    expect(productFeatureOf(joined, { start: 0, end: 60, locations: joined.locations }, 'part').notes.note![0]).toMatch(/^Partial annotation: 42 of 100 bp /)
  })
})

describe('isHalfAPrimer: a primer annotation that a cut took a piece of is dropped, a feature is drawn up to the edge', () => {
  it('is true for a piece of a primer and false for a whole one, whichever way the annotation says it is a primer', () => {
    expect(isHalfAPrimer({ kind: 'primer', type: 'primer_bind' }, false)).toBe(true)
    expect(isHalfAPrimer({ type: 'PCR_primer' }, false)).toBe(true)
    expect(isHalfAPrimer({ kind: 'feature', type: 'primer_bind' }, true)).toBe(false)
    expect(isHalfAPrimer({ type: 'PCR_primer' }, true)).toBe(false)
  })
  it('is false for a feature of any kind, cut or not', () => {
    expect(isHalfAPrimer({ kind: 'feature', type: 'CDS' }, false)).toBe(false)
    expect(isHalfAPrimer({ type: 'misc_feature' }, true)).toBe(false)
  })
})

describe('reversedAnnotation: one annotation of a part that lies the other way round', () => {
  it('mirrors the stretch, turns the strand and a one-sided arrow, swaps the cut ends, and keeps the rest', () => {
    const a = annotation({ start: 10, end: 39, qualifiers: { direction: ['LEFT'], note: ['n'] }, arrowheadType: 'BOTH', clipped: true, clippedStart: true, fullLength: 90 })
    expect(reversedAnnotation(a, 100)).toEqual({ ...a, start: 60, end: 89, strand: -1, qualifiers: { direction: ['RIGHT'], note: ['n'] }, clippedStart: undefined, clippedEnd: true })
  })
  it('turns the segments of a joined annotation, in ascending order again', () => {
    const a = annotation({ start: 10, end: 80, locations: [{ start: 10, end: 20 }, { start: 70, end: 80 }] })
    expect(reversedAnnotation(a, 100).locations).toEqual([{ start: 19, end: 29 }, { start: 79, end: 89 }])
  })
  it('is what `reversedAnnotations` does to every annotation of the list, which then sorts them by place', () => {
    const list = [annotation({ name: 'late', start: 80, end: 90 }), annotation({ name: 'early', start: 0, end: 5 })]
    expect(reversedAnnotations(list, 100).map((x) => x.name)).toEqual(['late', 'early'])
    expect(reversedAnnotations(list, 100)).toEqual([reversedAnnotation(list[0], 100), reversedAnnotation(list[1], 100)])
  })
})

// One annotation as each product document is given it. The Golden Gate part holds the annotation on an insert between the overhangs; the cloning part holds it relative to its own first base.
describe('the three products carry one annotation the same way', () => {
  const INSERT_AT = 300 + 6 + 1 + 4 // the first base of the insert of an entry plasmid
  const LEFT_EDGE = 300 + 6 + 1 // the first base of the fragment the enzyme leaves of an entry plasmid
  const PART = 'P2'
  const PART_LENGTH = 800
  const CASES: { name: string; arrowheadType?: string; qualifiers: Record<string, string[]>; whole: boolean; expected: Record<string, string[]>; turned: Record<string, string[]> }[] = [
    { name: 'twoArrowheads', arrowheadType: 'BOTH', qualifiers: { note: ['n'] }, whole: true, expected: { note: ['n'], direction: ['BOTH'] }, turned: { note: ['n'], direction: ['BOTH'] } },
    { name: 'noArrowhead', arrowheadType: 'NONE', qualifiers: {}, whole: true, expected: { direction: ['NONE'] }, turned: { direction: ['NONE'] } },
    { name: 'oneArrowheadTop', arrowheadType: 'TOP', qualifiers: {}, whole: true, expected: {}, turned: {} },
    { name: 'oneArrowheadBottom', arrowheadType: 'BOTTOM', qualifiers: {}, whole: true, expected: {}, turned: {} },
    { name: 'ownDirectionRight', qualifiers: { direction: ['RIGHT'] }, whole: true, expected: { direction: ['RIGHT'] }, turned: { direction: ['LEFT'] } },
    { name: 'ownDirectionOverTwoArrowheads', arrowheadType: 'BOTH', qualifiers: { direction: ['LEFT'] }, whole: true, expected: { direction: ['LEFT'] }, turned: { direction: ['RIGHT'] } },
    { name: 'plain', qualifiers: { note: ['x', 'y'] }, whole: true, expected: { note: ['x', 'y'] }, turned: { note: ['x', 'y'] } },
    // 21 bases long, 5 of them before the fragment: as the fragment lies, 16 are in the part and the original goes on past its left end. Read from the other strand the fragment begins at the bottom cut, 4 bases
    // (the length of the overhang) further on: 12 are in the part, and after the turn the original goes on past its right end
    { name: 'cutAtTheLeftEnd', qualifiers: { note: ['kept'] }, whole: false, expected: { note: ['kept', 'Partial annotation: 16 of 21 bp are in this part; the original continues past its left end.'] }, turned: { note: ['kept', 'Partial annotation: 12 of 21 bp are in this part; the original continues past its right end.'] } },
  ]
  const SHOWN_OF_THE_CUT_ONE = { asItLies: 16, turned: 12 }
  const nameShown = (c: { name: string; whole: boolean }, turned: boolean) => (c.whole ? c.name : turned ? `${c.name}>` : `<${c.name}`)

  /**
   * The Golden Gate product of a backbone and an insert plasmid that carries every case on its fragment. Turned: the overhangs of the insert plasmid stand the other way round (the reverse complement
   * of the right one on the left), so the fragment keeps its annotations where they are and the ring has to read it from its other strand.
   */
  function goldenGateNotes(turned: boolean): (name: string) => Record<string, string[]> | undefined {
    const features: SourceFeature[] = CASES.map((c, i) =>
      c.whole
        ? { name: c.name, type: 'misc_feature', start: INSERT_AT + i * 14, end: INSERT_AT + i * 14 + 9, strand: 1, qualifiers: c.qualifiers, ...(c.arrowheadType ? { arrowheadType: c.arrowheadType } : {}) }
        : { name: c.name, type: 'misc_feature', start: LEFT_EDGE - 5, end: LEFT_EDGE + 15, strand: 1, qualifiers: c.qualifiers },
    )
    const [left, right] = turned ? [revComp(OH.B), revComp(OH.A)] : [OH.A, OH.B]
    const insert: SourcePart = entry('pInsert', left, filler(140, 21), right, 22, BSAI, features)
    const { rings } = solveRings([digestPart(dest('pBackbone', OH.A, OH.B, 23).part, BSAI), digestPart(insert, BSAI)], BSAI)
    const ring = rings.find((r) => r.sites === 0)!
    expect(ring.placements.find((p) => p.part.id === 'pInsert')!.flipped, 'control: the insert lies the way the arrangement says').toBe(turned)
    const product = productOf(ring, (o) => o, 'p')
    return (name) => product.features.find((f) => f.name === name)?.notes
  }

  const plan = (() => {
    const parts: CloningPart[] = ['P1', PART, 'P3'].map((name, i) => ({ id: name, name, sequence: randomDna(PART_LENGTH, 31 + i, ALL_SITES) }))
    const made = planCloning(parts, { chemistry: 'typeIIS', typeIIS: { enzymes: ['SapI'] } })
    if (isFailure(made)) throw new Error(made.reason)
    return made
  })()

  /** The finished construct and the assembly map of a plan whose second part carries every case, relative to its first base; turned: the part lies reversed, so its annotations are turned with it. */
  function cloningNotes(turned: boolean, document: 'construct' | 'map'): (name: string) => Record<string, string[]> | undefined {
    const list: PartAnnotation[] = CASES.map((c, i) => ({
      name: c.name,
      type: 'misc_feature',
      start: c.whole ? 300 + i * 14 : 300,
      end: c.whole ? 300 + i * 14 + 9 : 300 + (turned ? SHOWN_OF_THE_CUT_ONE.turned : SHOWN_OF_THE_CUT_ONE.asItLies) - 1,
      strand: 1,
      qualifiers: c.qualifiers,
      ...(c.arrowheadType ? { arrowheadType: c.arrowheadType } : {}),
      ...(c.whole ? {} : { clipped: true, clippedStart: true, fullLength: 21 }),
    }))
    const parts = [{ id: PART, annotations: turned ? reversedAnnotations(list, PART_LENGTH) : list }]
    const features = document === 'construct' ? productOfPlan(plan, 'p', [], parts).features : assemblyMapOfPlan(plan, 'm', parts).features
    // the map says "in this product" where the construct says "in this part": the same sentence about a different document
    return (name) => {
      const notes = features.find((f) => f.name === name)?.notes
      return notes && document === 'map' ? { ...notes, ...(notes.note ? { note: notes.note.map((t) => t.replace('in this product;', 'in this part;')) } : {}) } : notes
    }
  }

  for (const turned of [false, true]) {
    it(`${turned ? 'a reversed part' : 'a part as it lies'}: the Golden Gate product, the finished construct and the assembly map give the same notes, and the ones the arrangement says`, () => {
      const gg = goldenGateNotes(turned)
      const construct = cloningNotes(turned, 'construct')
      const map = cloningNotes(turned, 'map')
      for (const c of CASES) {
        const shown = nameShown(c, turned)
        const expected = turned ? c.turned : c.expected
        expect(gg(shown), `Golden Gate, ${c.name}`).toEqual(expected)
        expect(construct(shown), `finished construct, ${c.name}`).toEqual(expected)
        expect(map(shown), `assembly map, ${c.name}`).toEqual(expected)
      }
    })
  }
})

// "One definition, many calls": a producer that writes the steps out again can drift from the others unseen. Every call of the steps in the app is the call inside `productFeatureOf`.
describe('the steps of carrying an annotation into a product are written once', () => {
  const SRC = join(__dirname, '..', '..')
  const files = (dir: string): string[] =>
    readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
      const p = join(dir, e.name)
      if (e.isDirectory()) return files(p)
      return /\.tsx?$/.test(e.name) && !/\.test\.tsx?$/.test(e.name) ? [p] : []
    })
  // the text of every source file, read once; only a file that names the function is parsed (the whole tree through the parser is slow on a loaded machine)
  let texts: Map<string, string> | null = null
  /** Where a function is CALLED in the app (not defined, not imported): file and name of the function that holds the call. */
  function callsOf(name: string): string[] {
    texts ??= new Map(files(SRC).map((file) => [file, readFileSync(file, 'utf8')]))
    const out: string[] = []
    for (const [file, text] of texts) {
      if (!text.includes(name)) continue
      const sf = ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true, file.endsWith('x') ? ts.ScriptKind.TSX : ts.ScriptKind.TS)
      const holder = (n: ts.Node): string => {
        for (let p: ts.Node | undefined = n.parent; p; p = p.parent) if (ts.isFunctionDeclaration(p) && p.name) return p.name.text
        return '(module)'
      }
      const visit = (n: ts.Node) => {
        if (ts.isCallExpression(n) && ts.isIdentifier(n.expression) && n.expression.text === name) out.push(`${relative(SRC, file).replace(/\\/g, '/')}: ${holder(n)}`)
        ts.forEachChild(n, visit)
      }
      visit(sf)
    }
    return out.sort()
  }

  it('markClipped and directionOfArrowhead are called by productFeatureOf and by nothing else', () => {
    expect(callsOf('markClipped')).toEqual(['tools/cloning/partAnnotations.ts: productFeatureOf'])
    expect(callsOf('directionOfArrowhead')).toEqual(['tools/cloning/partAnnotations.ts: productFeatureOf'])
  })

  it('a one-sided arrow is turned in one place, reversedAnnotation, for the cloning parts and for the Golden Gate product alike', () => {
    expect(callsOf('mirroredQualifiers')).toEqual(['tools/cloning/partAnnotations.ts: reversedAnnotation'])
  })

  it('an annotation is clipped to a stretch of a circle in one place, annotationPieces: Golden Gate fragments, parts cut from a source, the preview of a selection, the exons of a joined annotation', () => {
    expect(callsOf('annotationPieces')).toEqual(['tools/goldengate/assemble.ts: clipToExtent', 'util/rangeGeometry.ts: clipToRangeWithEnds', 'util/rangeGeometry.ts: joinedAnnotationPieces'])
    expect(callsOf('clipToRangeWithEnds')).toEqual(['tools/cloning/partAnnotations.ts: annotationsInRange', 'util/rangeGeometry.ts: clipToRange'])
  })

  it('the exons of a joined annotation are read in one place, joinedSegmentsOf, and clipped to a stretch in one place, joinedAnnotationPieces: the library index, the parts cut from a source, the Golden Gate fragments', () => {
    expect(callsOf('joinedSegmentsOf')).toEqual(['search/librarySearch.ts: toFeature', 'tools/cloning/partAnnotations.ts: annotationsInRange', 'tools/codon/optimizedConstruct.ts: optimizedConstructOf', 'tools/goldengate/assemble.ts: clipToExtent'])
    expect(callsOf('joinedAnnotationPieces')).toEqual(['tools/cloning/partAnnotations.ts: annotationsInRange', 'tools/goldengate/assemble.ts: clipToExtent'])
  })

  // revised 29.11.2026 (issue #219): the map a Designer export writes is a fourth document that carries the annotations of its blocks' sources into it
  // revised again 29.11.2026 (issue #219): the view under the blocks of a Designer window draws the annotations of a part with the same function, so that a cut one carries the same sign there as in the files
  // revised 30.11.2026: the new construct of the Codon window (optimizedConstruct.ts) carries the annotations of the construct it was read from, with the same function
  it('the three products, the map of a Designer export, the view under its blocks and the new construct of the Codon window make their features with productFeatureOf', () => {
    expect(callsOf('productFeatureOf')).toEqual(['designer/blockSequenceData.ts: blockSequenceData', 'designer/designFile.ts: designToSkeletonSequence', 'tools/cloning/assemblyMap.ts: featuresOfAmplicon', 'tools/cloning/cloningProduct.ts: productOfPlan', 'tools/codon/optimizedConstruct.ts: optimizedConstructOf', 'tools/goldengate/assemble.ts: productOf'])
  })
})
