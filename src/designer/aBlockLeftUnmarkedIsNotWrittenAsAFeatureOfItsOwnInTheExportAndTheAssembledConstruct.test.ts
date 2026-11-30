// Issue #219 (29.11.2026, his wish): per block a choice whether the block itself is written as a feature named after it. A block named "Promoter" that holds a part taken from a feature
// already carries that feature from its source, so the block's own feature would be a duplicate. A block marked "not annotated" (`unmarked`) writes no feature of its own, in the
// exported map and in the finished construct of Custom cloning; the annotations of its source stay. A block without a sequence has nothing that stands for it, so it is always written.
// Expected values are worked out by hand from the blocks written here, not taken from the code under test.
import { describe, expect, it } from 'vitest'
import { productOfPlan } from '../tools/cloning/cloningProduct'
import { ALL_SITES, randomDna } from '../tools/cloning/cloningTestSequences'
import { isFailure, type CloningPart } from '../tools/cloning/cloningTypes'
import type { PartAnnotation } from '../tools/cloning/partAnnotations'
import { planCloning } from '../tools/cloning/planCloning'
import { assemblyPartsOfDesign } from './designToAssembly'
import { designToJson, designToSkeletonSequence, jsonToDesign } from './designFile'
import { fillBox, makeBox, clearBoxPart } from './designModel'
import { blockPartOf } from './blockPart'
import type { Design } from './designTypes'

const ann = (name: string, start: number, end: number): PartAnnotation => ({ name, type: 'promoter', start, end, strand: 1, qualifiers: {} })

// block a (8 bp), carries the feature "CaMV 35S promoter" over its whole stretch; block b (6 bp), carries "gfp" over 0-5
function design(unmarkedA: boolean): Design {
  let d: Design = { designVersion: 1, title: 'plan', boxes: [makeBox({ id: 'a', name: 'Promoter' }), makeBox({ id: 'b', name: 'Gene' }), makeBox({ id: 'c', name: 'Terminator', length: 30 })] }
  d = fillBox(d, 'a', blockPartOf({ name: 'x', sequence: 'ACGTACGT', source: 'pA: 1-8', annotations: [ann('CaMV 35S promoter', 0, 7)] }, 'CaMV 35S promoter'))
  d = fillBox(d, 'b', blockPartOf({ name: 'x', sequence: 'GGATCC', source: 'pB: 1-6', annotations: [ann('gfp', 0, 5)] }))
  return unmarkedA ? { ...d, boxes: d.boxes.map((b) => (b.id === 'a' ? { ...b, unmarked: true } : b)) } : d
}
const names = (d: Design) => designToSkeletonSequence(d).features.map((f) => f.name)

describe('the exported map', () => {
  it('writes every block as a feature named after it, and the annotations of its sources, while no block is marked "not annotated"', () => {
    expect(names(design(false))).toEqual(['Promoter', 'CaMV 35S promoter', 'Gene', 'gfp', 'Terminator'])
  })

  it('leaves the block out where it is marked, keeps the annotation of its source at the same place, and every other block as before', () => {
    const sk = designToSkeletonSequence(design(true))
    expect(sk.features.map((f) => f.name)).toEqual(['CaMV 35S promoter', 'Gene', 'gfp', 'Terminator'])
    const cam = sk.features.find((f) => f.name === 'CaMV 35S promoter')!
    expect([cam.start, cam.end]).toEqual([0, 7]) // block a is bases 0 to 7
    const gfp = sk.features.find((f) => f.name === 'gfp')!
    expect([gfp.start, gfp.end]).toEqual([8, 13]) // block b starts at base 8
    expect(sk.sequence.slice(0, 14)).toBe('ACGTACGTGGATCC')
  })

  it('writes a block without a sequence even where the flag is set: nothing stands for it', () => {
    const d = design(true)
    const emptied = { ...d, boxes: d.boxes.map((b) => (b.id === 'c' ? { ...b, unmarked: true } : b)) }
    expect(names(emptied)).toContain('Terminator')
  })
})

describe('the design file and the model', () => {
  it('keeps the flag through saving and reopening, for a block that holds a sequence', () => {
    const back = jsonToDesign(designToJson(design(true)))
    expect(back.boxes.map((b) => !!b.unmarked)).toEqual([true, false, false])
  })

  it('does not take the flag over for a block without a sequence', () => {
    const d = design(true)
    const text = designToJson({ ...d, boxes: d.boxes.map((b) => (b.id === 'c' ? { ...b, unmarked: true } : b)) })
    expect(jsonToDesign(text).boxes.map((b) => !!b.unmarked)).toEqual([true, false, false])
  })

  it('is cleared with the sequence: a block that holds none again is written as before', () => {
    const cleared = clearBoxPart(design(true), 'a')
    expect(cleared.boxes[0].unmarked).toBeUndefined()
    expect(names(cleared)).toContain('Promoter')
  })
})

describe('the hand-over to Custom cloning and the assembled construct', () => {
  it('hands the flag over with the block that has it, and with no other', () => {
    const parts = assemblyPartsOfDesign(design(true))
    // blocks without a sequence refuse the hand-over: fill the third as well
    expect(parts).toEqual([])
    let d = design(true)
    d = fillBox(d, 'c', blockPartOf({ name: 'x', sequence: 'TTAATT', source: 'pC: 1-6' }))
    expect(assemblyPartsOfDesign(d).map((p) => !!p.unmarked)).toEqual([true, false, false])
  })

  it('writes no marker feature for a part that has the flag, and the marker of every other part, in the finished construct', () => {
    const parts: CloningPart[] = ['A', 'B', 'C'].map((name, i) => ({ id: name, name, sequence: randomDna(500, 61 + i, ALL_SITES) }))
    const plan = planCloning(parts, { chemistry: 'typeIIS', typeIIS: { enzymes: ['SapI'] } })
    if (isFailure(plan)) throw new Error(plan.reason)
    const source = [{ id: 'A', annotations: [ann('CaMV 35S promoter', 0, 499)], unmarked: true }, { id: 'B' }, { id: 'C' }]
    const marked = (list: typeof source) => productOfPlan(plan, 'p', [], list).features.filter((f) => /^part \d of the assembly/.test(f.notes.note?.[0] ?? '')).map((f) => f.name)
    expect(marked([{ id: 'A', annotations: [], unmarked: false } as never, { id: 'B' }, { id: 'C' }])).toEqual(['A', 'B', 'C'])
    expect(marked(source)).toEqual(['B', 'C'])
    // the annotation of the part's source is still written
    expect(productOfPlan(plan, 'p', [], source).features.some((f) => f.name === 'CaMV 35S promoter')).toBe(true)
  })
})
