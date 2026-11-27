// What a part keeps of its source's annotations, and that the finished construct of a plan annotates what the originals did: every feature
// and primer inside a part is at its place in the product, turned round with a reverse-complemented part, and nothing is silently changed.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { annotationsInRange, markClipped, reversedAnnotations, type PartAnnotation } from './partAnnotations'
import { addAssemblyPart, getAssemblyParts, resetAssemblyPartsCache, reverseAssemblyPart } from './assemblyParts'
import { planCloning } from './planCloning'
import { productOfPlan } from './cloningProduct'
import { ALL_SITES, randomDna } from './cloningTestSequences'
import { isFailure } from './cloningTypes'

// an OVE-shaped sequenceData: features and primers keyed by id
const sd = (features: Record<string, object>, primers: Record<string, object> = {}) => ({ features, primers })

describe('which annotations a range holds', () => {
  const data = sd(
    {
      a: { id: 'a', name: 'inside', type: 'CDS', start: 120, end: 180, strand: 1, notes: { gene: ['abc'], note: 'one note' } },
      b: { id: 'b', name: 'left edge', type: 'misc_feature', start: 80, end: 130, strand: -1, notes: {} },
      c: { id: 'c', name: 'outside', type: 'CDS', start: 400, end: 450, strand: 1, notes: {} },
      d: { id: 'd', name: 'whole record', type: 'source', start: 0, end: 999, strand: 1, notes: {} },
      e: { id: 'e', name: 'oAnneals', type: 'PCR_primer', start: 140, end: 160, strand: -1, notes: {} },
    },
    {
      f: { id: 'f', name: 'half a primer', type: 'primer_bind', start: 90, end: 110, forward: true, notes: {} },
      g: { id: 'g', name: 'whole primer', type: 'primer_bind', start: 150, end: 170, forward: false, notes: {} },
    },
  )
  const got = annotationsInRange(data, { start: 100, end: 199 }, 1000)

  it('keeps what lies inside, relative to the range, with the strand and every qualifier as it was', () => {
    const a = got.find((x) => x.name === 'inside')!
    expect([a.start, a.end, a.strand, a.type]).toEqual([20, 80, 1, 'CDS'])
    expect(a.qualifiers).toEqual({ gene: ['abc'], note: ['one note'] })
    expect(a.clipped).toBeUndefined()
  })
  it('draws a feature that reaches beyond the range up to its edge and says so', () => {
    const b = got.find((x) => x.name === 'left edge')!
    expect([b.start, b.end, b.strand, b.clipped]).toEqual([0, 30, -1, true])
  })
  it('says on which end the original goes on, and how long it is', () => {
    const r = annotationsInRange(
      sd({
        l: { id: 'l', name: 'cutL', type: 'CDS', start: 80, end: 130, strand: 1, notes: {} },
        r: { id: 'r', name: 'cutR', type: 'CDS', start: 180, end: 230, strand: 1, notes: {} },
        b: { id: 'b', name: 'cutBoth', type: 'CDS', start: 50, end: 260, strand: -1, notes: {} },
        w: { id: 'w', name: 'whole', type: 'CDS', start: 120, end: 180, strand: 1, notes: {} },
      }),
      { start: 100, end: 199 },
      1000,
    )
    const side = (n: string) => {
      const a = r.find((x) => x.name === n)!
      return [a.clippedStart ?? false, a.clippedEnd ?? false, a.fullLength]
    }
    expect(side('cutL')).toEqual([true, false, 51])
    expect(side('cutR')).toEqual([false, true, 51])
    expect(side('cutBoth')).toEqual([true, true, 211])
    expect(side('whole')).toEqual([false, false, undefined]) // a whole annotation carries no clip information at all
  })
  it('a feature across the origin of the source is measured from its own first base', () => {
    // 950 to 30 on a 1000 bp source is 81 bp; the range 960 to 20 holds its bases 10 to 70
    const r = annotationsInRange(sd({ w: { id: 'w', name: 'wraps', type: 'rep_origin', start: 950, end: 30, strand: 1, notes: {} } }), { start: 960, end: 20 }, 1000)
    expect(r[0]).toMatchObject({ clippedStart: true, clippedEnd: true, fullLength: 81 })
  })
  it('drops what is outside, the whole-record source feature, and a primer annotation that is only partly inside', () => {
    expect(got.map((x) => x.name).sort()).toEqual(['inside', 'left edge', 'oAnneals', 'whole primer'])
  })
  it('both primer buckets are read: a PCR_primer among the features and a primer_bind among the primers', () => {
    expect(got.find((x) => x.name === 'oAnneals')).toBeDefined()
    expect(got.find((x) => x.name === 'whole primer')!.strand).toBe(-1)
  })
  it('a primer annotation across the edge of the range is dropped, by its type (PCR_primer, the type the app writes for an oligo, among the features) and by its bucket; a feature across the same edge is kept and cut', () => {
    const r = annotationsInRange(
      sd(
        {
          pl: { id: 'pl', name: 'oLeft', type: 'PCR_primer', start: 80, end: 130, strand: 1, notes: {} },
          pr: { id: 'pr', name: 'oRight', type: 'PCR_primer', start: 180, end: 230, strand: -1, notes: {} },
          pb: { id: 'pb', name: 'oBoth', type: 'PCR_primer', start: 50, end: 260, strand: 1, notes: {} },
          pi: { id: 'pi', name: 'oInside', type: 'PCR_primer', start: 120, end: 140, strand: 1, notes: {} },
          fl: { id: 'fl', name: 'featLeft', type: 'misc_feature', start: 80, end: 130, strand: 1, notes: {} },
        },
        // in the bucket of primers the annotation is a primer whatever its type says
        { bk: { id: 'bk', name: 'oBucket', type: 'misc_feature', start: 90, end: 120, forward: true, notes: {} } },
      ),
      { start: 100, end: 199 },
      1000,
    )
    expect(r.map((x) => x.name).sort()).toEqual(['featLeft', 'oInside'])
    expect(r.find((x) => x.name === 'oInside')).toMatchObject({ start: 20, end: 40, strand: 1 })
    expect(r.find((x) => x.name === 'featLeft')).toMatchObject({ start: 0, end: 30, clipped: true, clippedStart: true })
  })
  it('the same across the origin of a circular source: a primer over both edges of the range is dropped, one wholly inside it (across the origin as well) stays', () => {
    const r = annotationsInRange(
      sd({
        over: { id: 'o1', name: 'oOver', type: 'PCR_primer', start: 950, end: 30, strand: 1, notes: {} },
        wrapped: { id: 'o2', name: 'oWrapped', type: 'PCR_primer', start: 990, end: 10, strand: -1, notes: {} },
      }),
      { start: 960, end: 20 },
      1000,
    )
    // the range 960 to 20 is 61 bases: 990 is its base 30, 10 is its base 50
    expect(r.map((x) => [x.name, x.start, x.end, x.strand])).toEqual([['oWrapped', 30, 50, -1]])
  })
  it('a range across the origin of a circular source counts on past the origin, and a feature across it stays one piece', () => {
    const wrapData = sd({ w: { id: 'w', name: 'wraps', type: 'rep_origin', start: 950, end: 30, strand: 1, notes: {} }, x: { id: 'x', name: 'after', type: 'CDS', start: 40, end: 60, strand: 1, notes: {} } })
    const r = annotationsInRange(wrapData, { start: 900, end: 99 }, 1000)
    const w = r.find((x) => x.name === 'wraps')!
    expect([w.start, w.end, w.clipped]).toEqual([50, 130, undefined])
    expect(r.find((x) => x.name === 'after')).toMatchObject({ start: 140, end: 160 })
  })
  it('a two-headed or headless arrow (how the parser keeps /direction) is kept', () => {
    const r = annotationsInRange(sd({ q: { id: 'q', name: 'flank', type: 'misc_feature', start: 5, end: 20, strand: 1, notes: {}, arrowheadType: 'NONE' } }), { start: 0, end: 50 }, 100)
    expect(r[0].arrowheadType).toBe('NONE')
  })
})

describe('an annotation of a linear sequence that OVE coerced to end at the length of the sequence', () => {
  // OVE sets the end of an annotation whose start lies after its end, on a LINEAR sequence, to the length of the sequence: here 90..100 on 100 bases
  const coerced = sd({ c: { id: 'c', name: 'coerced', type: 'CDS', start: 90, end: 100, strand: 1, notes: {} } })

  it('is cut at the last base and says it goes on past it: one piece, no piece at the first base', () => {
    const pieces = annotationsInRange(coerced, { start: 0, end: 99 }, 100)
    expect(pieces).toHaveLength(1)
    const [a] = pieces
    expect([a.start, a.end, a.clippedStart ?? false, a.clippedEnd ?? false, a.fullLength]).toEqual([90, 99, false, true, 11])
  })

  it('in a part that begins inside it, goes on past the part\'s left end as well', () => {
    const [a] = annotationsInRange(coerced, { start: 95, end: 99 }, 100)
    expect([a.start, a.end, a.clippedStart ?? false, a.clippedEnd ?? false, a.fullLength]).toEqual([0, 4, true, true, 11])
  })
})

describe('turning a part round', () => {
  it('mirrors positions, turns the strand and a one-sided arrow, and twice gives the original back', () => {
    const original: PartAnnotation[] = [
      { name: 'a', type: 'CDS', start: 10, end: 40, strand: 1 as const, qualifiers: { direction: ['RIGHT'] } },
      { name: 'b', type: 'misc_feature', start: 0, end: 5, strand: -1 as const, qualifiers: {} },
    ]
    const flipped = reversedAnnotations(original, 100)
    expect(flipped.find((x) => x.name === 'a')).toMatchObject({ start: 59, end: 89, strand: -1, qualifiers: { direction: ['LEFT'] } })
    expect(flipped.find((x) => x.name === 'b')).toMatchObject({ start: 94, end: 99, strand: 1 })
    const back = reversedAnnotations(flipped, 100).map((x) => [x.name, x.start, x.end, x.strand, x.qualifiers]).sort((p, q) => String(p[0]).localeCompare(String(q[0])))
    expect(back).toEqual(original.map((x) => [x.name, x.start, x.end, x.strand, x.qualifiers]))
  })
  it('turns the side the original goes on round with the part', () => {
    const [a] = reversedAnnotations([{ name: 'a', type: 'CDS', start: 0, end: 30, strand: 1, qualifiers: {}, clipped: true, clippedStart: true, fullLength: 80 }], 100)
    expect([a.clippedStart ?? false, a.clippedEnd ?? false, a.fullLength]).toEqual([false, true, 80])
  })
})

describe('naming what a cut left of an annotation', () => {
  it('leaves a whole annotation as it is', () => {
    const notes = { note: ['x'] }
    expect(markClipped('gfp', notes, { start: false, end: false, shown: 60, total: 60 }, 'part')).toEqual({ name: 'gfp', notes })
  })
  it('puts the sign of GenBank\'s partial locations by the name: < where the original goes on past the left end, > past the right end', () => {
    expect(markClipped('gfp', {}, { start: true, end: false, shown: 40, total: 60 }, 'part').name).toBe('<gfp')
    expect(markClipped('gfp', {}, { start: false, end: true, shown: 40, total: 60 }, 'part').name).toBe('gfp>')
    expect(markClipped('gfp', {}, { start: true, end: true, shown: 40, total: 60 }, 'part').name).toBe('<gfp>')
  })
  it('adds a note after the ones the annotation had, and says where it lies', () => {
    const m = markClipped('gfp', { note: ['kept'] }, { start: false, end: true, shown: 40, total: 60 }, 'product')
    expect(m.notes.note).toEqual(['kept', 'Partial annotation: 40 of 60 bp are in this product; the original continues past its right end.'])
    expect(markClipped('gfp', {}, { start: true, end: true, shown: 5, total: 60 }, 'part').notes.note![0]).toMatch(/past both its ends\.$/)
  })
  it('uses no dash in what it says', () => {
    const m = markClipped('gfp', {}, { start: true, end: true, shown: 5, total: 60 }, 'part')
    expect(JSON.stringify(m)).not.toMatch(/[–—]/)
  })
})

describe('the finished construct keeps the annotations of the parts', () => {
  const store = new Map<string, string>()
  beforeEach(() => {
    store.clear()
    vi.stubGlobal('localStorage', { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => void store.set(k, v), removeItem: (k: string) => void store.delete(k) })
    resetAssemblyPartsCache()
  })
  afterEach(() => vi.unstubAllGlobals())

  const make = () => {
    const sourceA = randomDna(900, 1, ALL_SITES)
    const sourceB = randomDna(900, 2, ALL_SITES)
    const dataA = sd({ g: { id: 'g', name: 'geneA', type: 'CDS', start: 150, end: 450, strand: 1, notes: { gene: ['A'] } } })
    const dataB = sd({ h: { id: 'h', name: 'geneB', type: 'CDS', start: 200, end: 500, strand: -1, notes: { gene: ['B'] } }, p: { id: 'p', name: 'oB', type: 'PCR_primer', start: 210, end: 230, strand: 1, notes: {} } })
    const a = addAssemblyPart({ name: 'A', sequence: sourceA.slice(100, 600), source: 'A', template: { sequence: sourceA, circular: true, start: 100 }, annotations: annotationsInRange(dataA, { start: 100, end: 599 }, 900) })
    const b = addAssemblyPart({ name: 'B', sequence: sourceB.slice(150, 650), source: 'B', template: { sequence: sourceB, circular: true, start: 150 }, annotations: annotationsInRange(dataB, { start: 150, end: 649 }, 900) })
    const c = addAssemblyPart({ name: 'C', sequence: randomDna(800, 3, ALL_SITES), source: 'C' })
    return { a, b, c }
  }
  const planOf = () => {
    const parts = getAssemblyParts()
    const plan = planCloning(parts.map((p) => ({ id: p.id, name: p.name, sequence: p.sequence, template: p.template })), { chemistry: 'gibson', gibson: {} })
    if (isFailure(plan)) throw new Error(plan.reason)
    return { plan, parts }
  }
  const feature = (product: ReturnType<typeof productOfPlan>, name: string) => product.features.find((f) => f.name === name)!

  it('every annotation is at the part\'s place in the construct, with its strand and qualifiers', () => {
    make()
    const { plan, parts } = planOf()
    const product = productOfPlan(plan, 'built', [], parts)
    const startA = plan.parts.flatMap((s) => s.members ?? []).find((m) => m.name === 'A')!.start
    const startB = plan.parts.flatMap((s) => s.members ?? []).find((m) => m.name === 'B')!.start
    expect(feature(product, 'geneA')).toMatchObject({ type: 'CDS', start: startA + 50, end: startA + 350, strand: 1, notes: { gene: ['A'] } })
    expect(feature(product, 'geneB')).toMatchObject({ start: startB + 50, end: startB + 350, strand: -1, notes: { gene: ['B'] } })
    expect(feature(product, 'oB')).toMatchObject({ type: 'PCR_primer', start: startB + 60, end: startB + 80 })
    // the bases under every annotation are the bases of the source annotated there (no coordinate slipped)
    expect(plan.target.slice(feature(product, 'geneA').start, feature(product, 'geneA').end + 1)).toBe(parts[0].sequence.slice(50, 351))
  })

  it('a part turned round brings its annotations along, mirrored and on the other strand', () => {
    const { b } = make()
    reverseAssemblyPart(b.id)
    const { plan, parts } = planOf()
    const product = productOfPlan(plan, 'built', [], parts)
    const startB = plan.parts.flatMap((s) => s.members ?? []).find((m) => m.name === 'B')!.start
    // geneB lay at 50-350 of a 500 bp part on the minus strand: turned round it lies at 149-449 on the plus strand
    expect(feature(product, 'geneB')).toMatchObject({ start: startB + 149, end: startB + 449, strand: 1 })
    expect(feature(product, 'oB')).toMatchObject({ start: startB + 419, end: startB + 439, strand: -1 })
  })

  it('an annotation the part cut short is named with a sign and carries a note, and turns with a part that is turned round; a whole one is untouched', () => {
    const sourceA = randomDna(900, 41, ALL_SITES)
    const dataA = sd({
      g: { id: 'g', name: 'geneA', type: 'CDS', start: 150, end: 450, strand: 1, notes: {} },
      c: { id: 'c', name: 'cutGene', type: 'CDS', start: 60, end: 180, strand: 1, notes: { note: ['original note'] } },
    })
    const a = addAssemblyPart({ name: 'A', sequence: sourceA.slice(100, 600), source: 'A', template: { sequence: sourceA, circular: true, start: 100 }, annotations: annotationsInRange(dataA, { start: 100, end: 599 }, 900) })
    addAssemblyPart({ name: 'B', sequence: randomDna(800, 42, ALL_SITES), source: 'B' })
    addAssemblyPart({ name: 'C', sequence: randomDna(800, 43, ALL_SITES), source: 'C' })
    const { plan, parts } = planOf()
    const product = productOfPlan(plan, 'built', [], parts)
    const startA = plan.parts.flatMap((s) => s.members ?? []).find((m) => m.name === 'A')!.start
    const cut = product.features.find((f) => f.name === '<cutGene')!
    expect(cut, 'the sign stands by the name').toBeTruthy()
    expect([cut.start, cut.end]).toEqual([startA, startA + 80]) // bases 100 to 180 of the source: the piece inside the part
    expect(cut.notes.note).toEqual(['original note', 'Partial annotation: 81 of 121 bp are in this part; the original continues past its left end.'])
    expect(product.features.some((f) => f.name === 'cutGene')).toBe(false)
    expect(feature(product, 'geneA').notes.note).toBeUndefined()
    // turned round, the part's left end is the other end of the molecule
    reverseAssemblyPart(a.id)
    const turned = planOf()
    const product2 = productOfPlan(turned.plan, 'built', [], turned.parts)
    expect(product2.features.some((f) => f.name === 'cutGene>')).toBe(true)
    expect(product2.features.some((f) => f.name === '<cutGene')).toBe(false)
  })

  it('a part without annotations adds none, and the parts themselves are still one annotation each', () => {
    make()
    const { plan, parts } = planOf()
    const product = productOfPlan(plan, 'built', [], parts)
    for (const n of ['A', 'B', 'C']) expect(feature(product, n).type).toBe('misc_feature')
    expect(product.features.filter((f) => f.type === 'CDS')).toHaveLength(2)
  })

  it('a part that IS one of its own features is marked by that feature once, not by a second bar of the same name', () => {
    const src = randomDna(900, 21, ALL_SITES)
    const data = sd({ g: { id: 'g', name: 'CaMV 35S promoter', type: 'promoter', start: 100, end: 399, strand: 1, notes: {} } })
    addAssemblyPart({ name: 'CaMV 35S promoter', sequence: src.slice(100, 400), source: 's', template: { sequence: src, circular: true, start: 100 }, annotations: annotationsInRange(data, { start: 100, end: 399 }, 900) })
    addAssemblyPart({ name: 'pDC 1-400', sequence: src.slice(500, 800), source: 's', template: { sequence: src, circular: true, start: 500 } })
    addAssemblyPart({ name: 'vec', sequence: randomDna(900, 22, ALL_SITES), source: 'v' })
    const { plan, parts } = planOf()
    const product = productOfPlan(plan, 'built', [], parts)
    expect(product.features.filter((f) => f.name === 'CaMV 35S promoter')).toHaveLength(1)
    expect(feature(product, 'CaMV 35S promoter').type).toBe('promoter')
    // a part that is no feature of its source keeps its own marker
    expect(feature(product, 'pDC 1-400').type).toBe('misc_feature')
    expect(feature(product, 'vec').type).toBe('misc_feature')
  })

  it('a part whose feature has another name or covers only a stretch of it keeps its own marker', () => {
    const src = randomDna(900, 23, ALL_SITES)
    const named = sd({ g: { id: 'g', name: 'promoter', type: 'promoter', start: 100, end: 399, strand: 1, notes: {} } })
    const stretch = sd({ h: { id: 'h', name: 'other', type: 'CDS', start: 510, end: 700, strand: 1, notes: {} } })
    addAssemblyPart({ name: 'P', sequence: src.slice(100, 400), source: 's', template: { sequence: src, circular: true, start: 100 }, annotations: annotationsInRange(named, { start: 100, end: 399 }, 900) })
    addAssemblyPart({ name: 'other', sequence: src.slice(500, 800), source: 's', annotations: annotationsInRange(stretch, { start: 500, end: 799 }, 900) })
    addAssemblyPart({ name: 'vec', sequence: randomDna(900, 24, ALL_SITES), source: 'v' })
    const { plan, parts } = planOf()
    const product = productOfPlan(plan, 'built', [], parts)
    expect(product.features.filter((f) => f.name === 'P').map((f) => f.type)).toEqual(['misc_feature'])
    expect(product.features.filter((f) => f.name === 'promoter')).toHaveLength(1)
    expect(product.features.filter((f) => f.name === 'other').map((f) => f.type).sort()).toEqual(['CDS', 'misc_feature'])
  })

  it('a part named like a feature that covers only its first half, or only its second half, keeps its own marker beside that feature', () => {
    const src = randomDna(900, 26, ALL_SITES)
    // the part "firstHalf" is bases 100 to 399 of the source (300 bp); the feature of its name covers its bases 0 to 149 (the first half): it starts where the part starts and ends before the part ends
    const first = sd({ g: { id: 'g', name: 'firstHalf', type: 'CDS', start: 100, end: 249, strand: 1, notes: {} } })
    // the part "secondHalf" is bases 500 to 799; the feature of its name covers its bases 150 to 299 (the second half): it ends where the part ends and starts after the part starts
    const second = sd({ h: { id: 'h', name: 'secondHalf', type: 'CDS', start: 650, end: 799, strand: 1, notes: {} } })
    addAssemblyPart({ name: 'firstHalf', sequence: src.slice(100, 400), source: 's', template: { sequence: src, circular: true, start: 100 }, annotations: annotationsInRange(first, { start: 100, end: 399 }, 900) })
    addAssemblyPart({ name: 'secondHalf', sequence: src.slice(500, 800), source: 's', template: { sequence: src, circular: true, start: 500 }, annotations: annotationsInRange(second, { start: 500, end: 799 }, 900) })
    addAssemblyPart({ name: 'vec', sequence: randomDna(900, 27, ALL_SITES), source: 'v' })
    const { plan, parts } = planOf()
    expect(parts[0].annotations).toMatchObject([{ name: 'firstHalf', start: 0, end: 149 }])
    expect(parts[1].annotations).toMatchObject([{ name: 'secondHalf', start: 150, end: 299 }])
    const product = productOfPlan(plan, 'built', [], parts)
    for (const name of ['firstHalf', 'secondHalf']) expect(product.features.filter((f) => f.name === name).map((f) => f.type).sort(), name).toEqual(['CDS', 'misc_feature'])
  })

  it('the annotations survive a restart', () => {
    make()
    resetAssemblyPartsCache()
    expect(getAssemblyParts()[0].annotations?.map((x) => x.name)).toEqual(['geneA'])
    expect(getAssemblyParts()[1].annotations?.map((x) => x.name).sort()).toEqual(['geneB', 'oB'])
  })

  it('a short part carried in a primer keeps its annotations at its own place', () => {
    const src = randomDna(700, 9, ALL_SITES)
    addAssemblyPart({ name: 'big', sequence: src.slice(0, 500), source: 's', template: { sequence: src, circular: true, start: 0 } })
    addAssemblyPart({ name: 'rbs', sequence: 'AAGGAGGTATAATAATGAAAA', source: 'r', annotations: [{ name: 'RBS site', type: 'RBS', start: 4, end: 9, strand: 1, qualifiers: {} }] })
    addAssemblyPart({ name: 'vec', sequence: randomDna(900, 10, ALL_SITES), source: 'v' })
    const { plan, parts } = planOf()
    const product = productOfPlan(plan, 'built', [], parts)
    const rbs = plan.parts.flatMap((s) => s.members ?? []).find((m) => m.name === 'rbs')!
    expect(feature(product, 'RBS site')).toMatchObject({ start: rbs.start + 4, end: rbs.start + 9 })
    expect(plan.target.slice(feature(product, 'RBS site').start, feature(product, 'RBS site').end + 1)).toBe('AGGTAT')
  })
})
