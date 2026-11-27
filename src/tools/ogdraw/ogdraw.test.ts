// Unit tests of the pure parts of the OGDRAW port. The whole drawing is checked against the original Perl by
// dev/ogdraw/ogdraw-vs-original-perl-gate.mjs; these pin the rules the gate's inputs may not reach.
import { describe, expect, it } from 'vitest'
import {
  CHONDRIOME_CLASSES, DEFAULT_CLASSES, PLASTOME_CLASSES, TYPE_CLASSES, classesFor, drawableClass, extractFeatureName, guessOrganelle, isDefaultDrawable, tidyUpName,
} from './ogdrawClasses'
import { cleanUpLabels, combineOverlapping, drawCircularMap, identifyClusters, readCircularFeatureList, type CircFeature } from './ogdrawCircular'
import { drawLinearMap, relocateOverlappingLabels, screenForOverlaps, BoundingBox, type LinFeature } from './ogdrawLinear'
import { arcTurn, perlNumEq, usFormatNumber, type ArcPrim, type OgdrawDrawing, type PolygonPrim } from './ogdrawModel'
import { bpEnd, bpStart, bpStrand, parseGenbankLocation, type OgdrawFeature, type OgdrawRecord } from './ogdrawRecord'
import { ogdrawToSvg } from './ogdrawSvg'

const rec = (features: OgdrawFeature[], over: Partial<OgdrawRecord> = {}): OgdrawRecord => ({
  length: 36000, sequence: 'GC'.repeat(9000) + 'AT'.repeat(9000), circular: true, definition: 'Testus chloroplast, complete genome.',
  organism: 'Testus exemplaris', locusName: 'TEST1', features, ...over,
})
const gene = (name: string, start: number, end: number, strand = 1, type = 'gene'): OgdrawFeature =>
  ({ type, parts: [{ start, end, strand }], split: false, qualifiers: { gene: [name] } })

describe('classes', () => {
  it('guesses the organelle from the definition as _guess_organelle does', () => {
    expect(guessOrganelle('Nicotiana tabacum plastid, complete genome.')).toBe('chloroplast')
    expect(guessOrganelle('Pisum mitochondrion, complete genome.')).toBe('mitochondrial')
    expect(guessOrganelle('Leishmania kinetoplast maxicircle')).toBe('kinetoplast')
    expect(guessOrganelle('pUC19 cloning vector')).toBe('unknown')
    expect(classesFor('chloroplast')).toBe(PLASTOME_CLASSES)
    expect(classesFor('mitochondrial')).toBe(CHONDRIOME_CLASSES)
    expect(classesFor('kinetoplast')).toBe(DEFAULT_CLASSES)
  })
  it('takes the FIRST matching class, type and pattern unanchored and case-insensitive', () => {
    expect(drawableClass(PLASTOME_CLASSES, { type: 'gene', name: 'psbA' })?.fullname).toBe('photosystem II')
    expect(drawableClass(PLASTOME_CLASSES, { type: 'gene', name: 'MatK' })?.fullname).toBe('clpP, matK')
    expect(drawableClass(PLASTOME_CLASSES, { type: 'CDS', name: 'orf42' })?.fullname).toBe('ORFs')
    expect(drawableClass(PLASTOME_CLASSES, { type: 'CDS', name: 'psbA' })).toBeNull()
    expect(drawableClass(PLASTOME_CLASSES, { type: 'tRNA', name: 'anything' })?.color).toEqual([22, 41, 131])
    // the operon class has no drawflag
    expect(drawableClass(PLASTOME_CLASSES, { type: '_operon_', name: 'x' })).toBeNull()
    expect(drawableClass(DEFAULT_CLASSES, { type: '_operon_', name: 'x' })?.fullname).toBe('polycistronic transcripts')
    expect(drawableClass(CHONDRIOME_CLASSES, { type: 'gene', name: 'nad4' })?.color).toEqual([255, 236, 0])
  })
  it('checks "other genes" against the first N built-in plastome classes, N = the own table size', () => {
    // Default has 11 classes: plastome classes 0..10 reach 'other' but not ycf (11)
    expect(isDefaultDrawable('unknown', DEFAULT_CLASSES.length, { type: 'gene', name: 'psaA' })).toBe(true)
    expect(isDefaultDrawable('unknown', DEFAULT_CLASSES.length, { type: 'gene', name: 'ycf1' })).toBe(false)
    expect(isDefaultDrawable('chloroplast', PLASTOME_CLASSES.length, { type: 'gene', name: 'ycf1' })).toBe(true)
  })
  it('names a feature as _extract_feature_name does', () => {
    expect(extractFeatureName('CDS', { gene: ['rps12'], note: ['ORF70C'] })).toBe('ORF70C')
    expect(extractFeatureName('gene', { gene: ['rps12'], note: ['ORF70C'] })).toBe('rps12')
    expect(extractFeatureName('misc_feature', { note: ['a', 'b'], product: ['p'] })).toBe('b')
    expect(extractFeatureName('misc_feature', {})).toBe('N/D')
  })
  it('tidies names like _tidy_up_name', () => {
    expect(tidyUpName('16S ribosomal RNA')).toBe('rrn16')
    expect(tidyUpName('tRNA-His(gug)')).toBe('trnH-GUG')
    expect(tidyUpName('trnH(gug)')).toBe('trnH-GUG')
    expect(tidyUpName('tRNA-Leu')).toBe('trnL')
    expect(tidyUpName('codon recognized: CAC')).toBe('trnH -CAC')
  })
})

describe('numbers', () => {
  it('compares angles as Perl eq does (15 significant digits)', () => {
    expect(perlNumEq(0.1 + 0.2, 0.3)).toBe(true)
    expect(perlNumEq(1.0000000000001, 1.0000000000002)).toBe(false)
  })
  it('formats lengths with commas and resolves PostScript arc ends', () => {
    expect(usFormatNumber(155943)).toBe('155,943')
    expect(usFormatNumber(999)).toBe('999')
    expect(arcTurn(350, 10)).toBe(370)
    expect(arcTurn(10, 350)).toBe(350)
  })
})

describe('locations in BioPerl order', () => {
  it('keeps complement(join(A,B)) as A,B and reverses join(complement(B),complement(A))', () => {
    const a = parseGenbankLocation('complement(join(<5097..5314,6175..>6214))')
    expect(a.parts.map((p) => [p.start, p.end, p.strand])).toEqual([[5097, 5314, -1], [6175, 6214, -1]])
    const b = parseGenbankLocation('join(complement(6175..6214),complement(5097..5314))')
    expect(b.parts.map((p) => p.start)).toEqual([5097, 6175])
  })
  it('gives a mixed-strand join no strand, and a join over the origin start > end', () => {
    const m = parseGenbankLocation('join(complement(72224..72337),141775..142568)')
    expect(bpStrand(m)).toBeUndefined()
    const o = parseGenbankLocation('complement(join(100855..155943,1..72224))')
    expect([bpStart(o), bpEnd(o), bpStrand(o)]).toEqual([100855, 72224, -1])
    expect(parseGenbankLocation('complement(6..80)')).toEqual({ split: false, parts: [{ start: 6, end: 80, strand: -1 }] })
  })
})

describe('feature list and label disentangling (circular)', () => {
  it('sorts by label angle, descending, in degrees', () => {
    const list = readCircularFeatureList(rec([gene('psaA', 1000, 2000), gene('psbA', 9000, 9500)]))
    expect(list.map((f) => f.name)).toEqual(['psbA', 'psaA'])
    expect(list[1].labelAngle).toBeCloseTo(((1000 / 36000) * 360 + (2000 / 36000) * 360) / 2, 12)
  })
  it('defect b: a feature across the origin is labelled on its own arc (1.1.1: half a turn away)', () => {
    // a join over the origin of a sequence shorter than MIN_SPLIT_SIZE stays one feature (a longer one is cut into its parts)
    const f: OgdrawFeature = { type: 'gene', parts: [{ start: 2900, end: 3000, strand: 1 }, { start: 1, end: 100, strand: 1 }], split: true, qualifiers: { gene: ['psaZ'] } }
    const small = { length: 3000, sequence: 'A'.repeat(3000) }
    const fixed = readCircularFeatureList(rec([f], small))[0]
    const raw = readCircularFeatureList(rec([f], small), { fixOriginLabel: false })[0]
    expect(raw.labelAngle).toBeCloseTo(180, 0)
    expect(fixed.labelAngle < 1 || fixed.labelAngle > 359).toBe(true)
  })
  it('identifies runs of labels closer than the minimum and spreads them around their centre', () => {
    const labels = [{ name: 'a', angle: 50, ID: 0 }, { name: 'b', angle: 49.9, ID: 1 }, { name: 'c', angle: 49.8, ID: 2 }, { name: 'd', angle: 20, ID: 3 }]
    const { clusters, found } = identifyClusters(1.1, labels)
    expect(found).toBe(true)
    expect(clusters).toEqual([{ start: 0, startID: 0, end: 2, endID: 2 }])
    expect(combineOverlapping(clusters)).toEqual(clusters)
  })
  it('pulls three crowded outside labels apart by MIN_OPT_OUTER (1.2 degrees)', () => {
    const feats = [gene('psaA', 5000, 5010), gene('psaB', 5011, 5020), gene('psaC', 5021, 5030), gene('psbZ', 20000, 20100, -1)]
    const s = { record: rec(feats), organelle: 'chloroplast' as const, classes: PLASTOME_CLASSES, featureList: readCircularFeatureList(rec(feats)), tidy: false }
    // one inside label must cluster too, or the loop stops (the Perl only looks at the inside flag)
    s.featureList.push({ ...s.featureList.find((f) => f.name === 'psbZ')!, ID: 99, name: 'psbY', labelAngle: s.featureList.find((f) => f.name === 'psbZ')!.labelAngle - 0.1 } as CircFeature)
    s.featureList.sort((a, b) => b.labelAngle - a.labelAngle)
    cleanUpLabels(s)
    const opt = ['psaC', 'psaB', 'psaA'].map((n) => s.featureList.find((f) => f.name === n)!.optimizedAngle!)
    expect(opt[0] - opt[1]).toBeCloseTo(1.2, 9)
    expect(opt[1] - opt[2]).toBeCloseTo(1.2, 9)
    const centre = (s.featureList.find((f) => f.name === 'psaC')!.labelAngle + s.featureList.find((f) => f.name === 'psaA')!.labelAngle) / 2
    expect((opt[0] + opt[2]) / 2).toBeCloseTo(centre, 9)
  })
})

describe('label disentangling (linear)', () => {
  const lin = (name: string, start: number, extent: number, strand = 1): LinFeature =>
    ({ name, start, extent, type: 'gene', strand, ID: 0, rotated: false, labelBox: new BoundingBox((start + extent) / 2 + 12.5 - 10, strand === 1 ? 335 : 257, 20, 8) })
  it('turns colliding labels upright and spreads upright runs CHAR_HEIGHT apart on the shifted line', () => {
    const fs = [lin('aaa', 100, 104), lin('bbb', 105, 109), lin('ccc', 110, 114)]
    screenForOverlaps(fs)
    expect(fs.every((f) => f.rotated)).toBe(true)
    relocateOverlappingLabels(1, fs)
    expect(fs.map((f) => f.labelBox.y)).toEqual([380, 380, 380])
    expect(fs[1].labelBox.x - fs[0].labelBox.x).toBe(8)
    expect(fs[2].labelBox.x - fs[1].labelBox.x).toBe(8)
  })
})

describe('whole maps', () => {
  const feats = [gene('psaA', 1000, 3000), gene('rbcL', 5000, 6400, -1), { ...gene('trnH', 7000, 7075, -1, 'tRNA') }, gene('foo1', 9000, 9900)]
  it('circular: blocks, labels, main circle, centre text and a legend of the classes found', () => {
    const r = drawCircularMap(rec(feats), { gcGraph: true, ir: { iraStart: 10000, iraEnd: 14000, irbStart: 20000, irbEnd: 24000 } })
    const texts = r.drawing.primitives.filter((p) => p.kind === 'text').map((p) => (p as { text: string }).text)
    expect(texts).toEqual(expect.arrayContaining(['psaA', 'rbcL', 'trnH', 'foo1', 'Testus exemplaris', 'chloroplast genome', '36,000 bp', 'other genes', 'transfer RNAs']))
    expect(texts).not.toContain('ribosomal RNAs')
    expect(r.drawing.primitives.filter((p) => p.role === 'gc')).toHaveLength(1 + 3600)
    expect(r.drawing.primitives.filter((p) => p.kind === 'circletext').map((p) => (p as { text: string }).text)).toEqual(['IRA', 'IRB', 'SSC', 'LSC'])
    expect(ogdrawToSvg(r.drawing)).toMatch(/^<svg[\s\S]*<\/svg>\n$/)
  })
  it('linear: boxes on both sides of the strand and a separate legend page', () => {
    const r = drawLinearMap(rec(feats, { circular: false }))
    expect(r.drawing.width).toBe(1200)
    expect(r.drawing.height).toBe(600)
    const boxes = r.drawing.primitives.filter((p) => p.kind === 'box')
    expect(boxes.length).toBeGreaterThanOrEqual(6)
    expect(r.legend.width).toBe(300)
    expect(r.legend.primitives.some((p) => p.kind === 'text' && p.text === 'photosystem I')).toBe(true)
  })
  it('defect a: a long cis-spliced gene (gene = one range, CDS = join over > 3.5 kb) stays drawn', () => {
    const mito: OgdrawFeature[] = [
      gene('nad4', 2000, 10000, -1),
      { type: 'CDS', parts: [{ start: 2000, end: 2100, strand: -1 }, { start: 6000, end: 6300, strand: -1 }, { start: 9500, end: 10000, strand: -1 }], split: true, qualifiers: { gene: ['nad4'] } },
    ]
    const r = { definition: 'Testus mitochondrion, complete genome.' }
    const fixed = drawCircularMap(rec(mito, r))
    const raw = drawCircularMap(rec(mito, r), { fixLongSplicedGenes: false })
    const has = (d: typeof fixed) => d.drawing.primitives.some((p) => p.kind === 'text' && p.text === 'nad4')
    expect(has(fixed)).toBe(true)
    expect(has(raw)).toBe(false)
  })
})

describe('defect c: the element after a removed long join is checked too', () => {
  it('an intron join across the origin that follows its gene join is split like the gene (Z00044 rps12)', () => {
    const L = 36000
    const join = (type: string): OgdrawFeature => ({
      type, parts: [{ start: 26000, end: L, strand: -1 }, { start: 1, end: 9000, strand: -1 }], split: true, qualifiers: { gene: ['rps12'] },
    })
    const r = rec([join('gene'), join('intron')], { length: L })
    const whole = (list: CircFeature[]) => list.filter((f) => f.type === 'intron' && f.start > f.extent)
    expect(whole(readCircularFeatureList(r, { fixSkippedElement: false }))).toHaveLength(1)
    expect(whole(readCircularFeatureList(r))).toHaveLength(0)
    // the intron's parts are there instead
    expect(readCircularFeatureList(r).filter((f) => f.type === 'intron')).toHaveLength(2)
  })
})

describe('plasmid mode (draw all chosen)', () => {
  const plasmid: OgdrawFeature[] = [
    { ...gene('psaA', 100, 400), type: 'CDS', index: 0 },
    { type: 'promoter', parts: [{ start: 500, end: 600, strand: 1 }], split: false, qualifiers: { label: ['pTac'] }, index: 1 },
    { type: 'terminator', parts: [{ start: 2000, end: 2100, strand: -1 }], split: false, qualifiers: { label: ['T1'] }, index: 2 },
    { type: 'rep_origin', parts: [{ start: 2500, end: 2900, strand: 1 }], split: false, qualifiers: { label: ['ColE1'] }, index: 3 },
    { ...gene('bla', 1000, 1800, -1), index: 4 },
    { ...gene('bla', 1000, 1800, -1), type: 'CDS', index: 5 },
    { type: 'misc_feature', parts: [{ start: 3000, end: 3050, strand: 1 }], split: false, qualifiers: { note: ['spacer'] }, index: 6 },
  ]
  const r = rec(plasmid, { length: 4000, sequence: 'A'.repeat(4000), definition: 'Cloning vector pDEMO', organism: null, locusName: 'pDEMO' })
  const texts = (d: OgdrawDrawing) => d.primitives.flatMap((p) => (p.kind === 'text' ? [p.text] : []))
  it('strict 1.1.1 draws only what OGDRAW classifies', () => {
    const t = texts(drawCircularMap(r).drawing)
    expect(t).toContain('unknown organism')
    expect(t).not.toContain('pTac')
  })
  it('draws every chosen annotation, organelle names in their class, the rest by type, with one legend row per type', () => {
    const res = drawCircularMap(r, { drawAllChosen: true, title: 'pDEMO construct' })
    const t = texts(res.drawing)
    expect(t).toEqual(expect.arrayContaining(['psaA', 'pTac', 'T1', 'ColE1', 'bla', 'spacer', 'pDEMO construct', 'Cloning vector pDEMO']))
    expect(t).not.toContain('unknown organism')
    // OGDRAW's rows first (reverse table order), then one row per type, alphabetically; the Default table (no organelle) has no psa class
    expect(t.slice(t.indexOf('4,000 bp') + 1)).toEqual(['other genes', 'origin of replication', 'CDS', 'miscellaneous feature', 'promoter', 'terminator'])
    // gene bla and its CDS are chosen: drawn once (the gene, "other genes")
    expect(res.drawing.primitives.filter((p) => p.kind === 'text' && p.role === 'label' && (p as { text: string }).text === 'bla')).toHaveLength(1)
  })
  it('on a plastome a chosen CDS whose name matches a gene class gets that class and colour', () => {
    const cp = rec([{ ...gene('psaA', 100, 400), type: 'CDS' }, { ...gene('accD', 600, 900), type: 'CDS' }], { length: 4000, sequence: 'A'.repeat(4000) })
    const res = drawCircularMap(cp, { drawAllChosen: true })
    expect(res.drawing.primitives.find((p) => p.kind === 'arc' && p.name === 'psaA' && p.role === 'feature')!.color).toEqual([0, 102, 44])
    // REVISED 24.11.2026 (main session, a project rule): on an organelle genome a CDS that matches no named class is one of OGDRAW's
    // "other genes" (violet), as its gene feature would be in OGDRAW; it used to keep the CDS type colour
    expect(res.drawing.primitives.find((p) => p.kind === 'arc' && p.name === 'accD' && p.role === 'feature')!.color).toEqual([171, 37, 157])
    expect(texts(res.drawing)).toEqual(expect.arrayContaining(['photosystem I', 'other genes', 'Testus exemplaris']))
    expect(texts(res.drawing)).not.toContain('CDS')
    expect(TYPE_CLASSES.cds.color).not.toEqual([171, 37, 157])
    // strict mode draws neither (OGDRAW's classes ask for type gene)
    expect(texts(drawCircularMap(cp).drawing)).not.toContain('psaA')
  })
  it('draws only the chosen ones, linear too, with a legend of the shown classes only', () => {
    const lin = drawLinearMap(r, { drawAllChosen: true, chosen: [1, 2] })
    const t = texts(lin.drawing)
    expect(t).toEqual(expect.arrayContaining(['pTac', 'T1', 'pDEMO', 'Cloning vector pDEMO']))
    expect(t).not.toContain('psaA')
    expect(texts(lin.legend)).toEqual(['promoter', 'terminator'])
    expect(lin.legend.height).toBe(20 + 2 * 15)
  })
  it('type colours differ in lightness, not only in hue (red-green colour-weak readers)', () => {
    const lum = ([r, g, b]: readonly number[]) => {
      const c = (v: number) => { const s = v / 255; return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4 }
      return 0.2126 * c(r) + 0.7152 * c(g) + 0.0722 * c(b)
    }
    const main = ['cds', 'promoter', 'terminator', 'misc_feature', 'primer_bind', 'rbs'].map((k) => lum(TYPE_CLASSES[k].color))
    for (let i = 0; i < main.length; i++) for (let j = i + 1; j < main.length; j++) expect(Math.abs(main[i] - main[j])).toBeGreaterThan(0.05)
  })
})

describe('direction arrows (OGDRAW 1.2/1.3.1)', () => {
  it('two grey arrows at 12 o\'clock: outer counterclockwise, inner clockwise, as arcs plus arrowheads', () => {
    const d = drawCircularMap(rec([gene('psaA', 1000, 3000)]), { directionArrows: true }).drawing
    const arrows = d.primitives.filter((p) => p.role === 'strand-arrow')
    expect(arrows.map((p) => p.kind)).toEqual(['arc', 'polygon', 'arc', 'polygon'])
    expect(arrows.every((p) => p.color.join() === '180,180,180')).toBe(true)
    const [outer, outerHead, inner, innerHead] = arrows as [ArcPrim, PolygonPrim, ArcPrim, PolygonPrim]
    expect(outer.r).toBeGreaterThan(387.5)
    expect(inner.r).toBeLessThan(387.5)
    // the outer head lies to the left of 12 o'clock (counterclockwise), the inner one to the right (clockwise)
    expect(outerHead.points[2][0]).toBeLessThan(600)
    expect(innerHead.points[2][0]).toBeGreaterThan(600)
    expect(drawCircularMap(rec([gene('psaA', 1000, 3000)])).drawing.primitives.some((p) => p.role === 'strand-arrow')).toBe(false)
    expect(ogdrawToSvg(d)).toContain('<polygon')
  })
})
