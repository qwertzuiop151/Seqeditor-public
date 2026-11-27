// An arrowhead of a part's annotation becomes a /direction qualifier in the product and in the assembly map only where it says something (whole-app review stage 2, package 6: cc1b-05 and cc2-12). OVE's dialog leaves TOP
// (forward) or BOTTOM (reverse) on every feature it saves: one arrowhead along the strand is the default, the app's own writer writes no qualifier for it, and /direction="TOP" is no value of the INSDC vocabulary
// (LEFT, RIGHT, BOTH; NONE is the app's own extension). The product and the map wrote it for any arrowhead.
import { describe, expect, it } from 'vitest'
import { assemblyMapOfPlan } from './assemblyMap'
import { productOfPlan } from './cloningProduct'
import { annotationsInRange, directionOfArrowhead } from './partAnnotations'
import { planCloning } from './planCloning'
import { ALL_SITES, randomDna } from './cloningTestSequences'
import { isFailure } from './cloningTypes'

describe('directionOfArrowhead', () => {
  it('two arrowheads and none are a statement; one arrowhead along the strand is the default and says nothing', () => {
    expect(directionOfArrowhead('BOTH')).toEqual(['BOTH'])
    expect(directionOfArrowhead('NONE')).toEqual(['NONE'])
    expect(directionOfArrowhead('both')).toEqual(['BOTH'])
    expect(directionOfArrowhead('TOP')).toBeUndefined()
    expect(directionOfArrowhead('BOTTOM')).toBeUndefined()
    expect(directionOfArrowhead(undefined)).toBeUndefined()
    expect(directionOfArrowhead('')).toBeUndefined()
  })
})

describe('the product and the assembly map of a part with one feature of each arrowhead', () => {
  const SRC = 1500
  const src = randomDna(SRC, 11, ALL_SITES)
  const feat = (id: string, name: string, start: number, end: number, strand: 1 | -1, arrowheadType?: string) => ({ id, name, type: 'CDS', start, end, strand, notes: {}, ...(arrowheadType ? { arrowheadType } : {}) })
  const sd = {
    features: {
      f1: feat('f1', 'fTOP', 250, 350, 1, 'TOP'),
      f2: feat('f2', 'fBOTTOM', 400, 500, -1, 'BOTTOM'),
      f3: feat('f3', 'fBOTH', 550, 650, 1, 'BOTH'),
      f4: feat('f4', 'fNONE', 680, 720, 1, 'NONE'),
      f5: feat('f5', 'fPLAIN', 740, 780, 1),
    },
    primers: {},
  }
  const ann = annotationsInRange(sd as never, { start: 200, end: 799 }, SRC)
  const parts = [
    { id: 'A', name: 'A', sequence: src.slice(200, 800), template: { sequence: src, circular: true, start: 200 } },
    { id: 'B', name: 'B', sequence: randomDna(650, 12, ALL_SITES) },
    { id: 'C', name: 'C', sequence: randomDna(600, 13, ALL_SITES) },
  ]
  const plan = planCloning(parts, { chemistry: 'gibson' })
  const directions = (features: { name: string; notes: Record<string, string[]> }[]) => Object.fromEntries(['fTOP', 'fBOTTOM', 'fBOTH', 'fNONE', 'fPLAIN'].map((n) => [n, features.find((f) => f.name === n)?.notes.direction ?? null]))

  it('set-up: the part carries all five with their arrowheads', () => {
    expect(isFailure(plan)).toBe(false)
    expect(ann.map((a) => `${a.name}:${a.arrowheadType}`).sort()).toEqual(['fBOTH:BOTH', 'fBOTTOM:BOTTOM', 'fNONE:NONE', 'fPLAIN:undefined', 'fTOP:TOP'])
  })

  it('the product names a direction for BOTH and NONE only', () => {
    if (isFailure(plan)) return
    const product = productOfPlan(plan, 'built', [], [{ id: 'A', annotations: ann }])
    expect(directions(product.features)).toEqual({ fTOP: null, fBOTTOM: null, fBOTH: ['BOTH'], fNONE: ['NONE'], fPLAIN: null })
  })

  it('and so does the assembly map', () => {
    if (isFailure(plan)) return
    const map = assemblyMapOfPlan(plan, 'map', [{ id: 'A', annotations: ann }])
    expect(directions(map.features)).toEqual({ fTOP: null, fBOTTOM: null, fBOTH: ['BOTH'], fNONE: ['NONE'], fPLAIN: null })
  })

  it('a /direction the original carried as a qualifier stays as it was', () => {
    if (isFailure(plan)) return
    const withQualifier = ann.map((a) => (a.name === 'fTOP' ? { ...a, qualifiers: { ...a.qualifiers, direction: ['RIGHT'] } } : a))
    const product = productOfPlan(plan, 'built', [], [{ id: 'A', annotations: withQualifier }])
    expect(directions(product.features).fTOP).toEqual(['RIGHT'])
  })
})
