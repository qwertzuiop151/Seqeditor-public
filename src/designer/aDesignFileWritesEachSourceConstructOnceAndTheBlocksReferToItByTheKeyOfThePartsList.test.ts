// Issue #219 (29.11.2026, his decision for the size of a saved design): a .seqdesign file writes each SOURCE construct once, however many blocks were cut from it. The table of sources at the end of
// the file is keyed by the key of the parts list (`sourceKey` of assemblyParts.ts, no second key) and has the entries of its stored sources; a block refers to it with the three fields a stored part
// of the parts list holds (`tk` the key, `ts` the part's start in the source, `tc` its topology); reading rebuilds the identical part. The prototype format was never released: the inline form
// of the first prototype is not read. Expectations are worked out by hand from the stretches written below.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { memoryStorage } from '../enzymes/localStorageMock'
import { replaceAssemblyParts, resetAssemblyPartsCache, sourceKey } from '../tools/cloning/assemblyParts'
import { blockPartFromJson, blockPartOf, blockPartSignature, sourcesFromJson } from './blockPart'
import { designToJson, jsonToDesign } from './designFile'
import { fillBox, makeBox } from './designModel'
import type { Design } from './designTypes'

// the source A (circular, 40 bp) as four blocks of ten, and the source B (linear, 30 bp) as three
const A1 = 'AAAACCCCGG'
const A2 = 'TTTTAAAACC'
const A3 = 'CCGGGGTTTT'
const A4 = 'ACGTACGTAC'
const SRC_A = A1 + A2 + A3 + A4
const B1 = 'GATTACAGAT'
const B2 = 'TACAGATTAC'
const B3 = 'AGATTACAGA'
const SRC_B = B1 + B2 + B3

const fromA = (name: string, part: string, start: number) => blockPartOf({ name, sequence: part, source: `srcA: ${start + 1}-${start + part.length}`, template: { sequence: SRC_A, circular: true, start } }, name)
const fromB = (name: string, part: string, start: number) => blockPartOf({ name, sequence: part, source: `srcB: ${start + 1}-${start + part.length}`, template: { sequence: SRC_B, circular: false, start } }, name)

function design(parts: ReturnType<typeof blockPartOf>[]): Design {
  let d: Design = { designVersion: 1, title: 'plan', boxes: parts.map((_, i) => makeBox({ id: `b${i}`, name: `Block ${i + 1}`, color: '#7FB2E5' })) }
  parts.forEach((p, i) => (d = fillBox(d, `b${i}`, p)))
  return d
}
const parsed = (d: Design) => JSON.parse(designToJson(d)) as { sources?: Record<string, { sequence: string; circular: boolean }>; boxes: { part?: Record<string, unknown> }[] }
const occurrences = (text: string, what: string) => text.split(what).length - 1

describe('two blocks cut from ONE source', () => {
  const d = design([fromA('P', A1, 0), fromA('Q', A3, 20)])

  it('the source is in the file once, in the table of sources, under the key of the parts list', () => {
    const text = designToJson(d)
    expect(occurrences(text, SRC_A)).toBe(1)
    const keyA = sourceKey(SRC_A, true)
    expect(keyA.startsWith('40:')).toBe(true)
    expect(Object.keys(parsed(d).sources!)).toEqual([keyA])
    expect(parsed(d).sources![keyA]).toEqual({ sequence: SRC_A, circular: true })
  })

  it('each block refers to it: the key, its own start in the source, the topology; nothing of the source is inline', () => {
    const keyA = sourceKey(SRC_A, true)
    const [p, q] = parsed(d).boxes.map((b) => b.part!)
    expect([p.tk, p.ts, p.tc]).toEqual([keyA, 0, true])
    expect([q.tk, q.ts, q.tc]).toEqual([keyA, 20, true])
    expect(p).not.toHaveProperty('template')
    expect(designToJson(d)).not.toContain('"template"')
    // the part's own bases stay with the block (A1 and A3 are ten bases each)
    expect(p.sequence).toBe(A1)
    expect(q.sequence).toBe(A3)
  })

  it('reading rebuilds the identical parts: bases, source line, feature, template with its start and its topology', () => {
    const back = jsonToDesign(designToJson(d))
    expect(back.boxes.map((b) => b.part)).toEqual(d.boxes.map((b) => b.part))
    expect(back.boxes[1].part?.template).toEqual({ sequence: SRC_A, circular: true, start: 20 })
  })
})

describe('three blocks cut from TWO sources, one of them linear', () => {
  const d = design([fromA('P', A1, 0), fromB('T', B2, 10), fromA('Q', A3, 20)])

  it('the table has one entry per source, in the order the sources first occur, and each source stands in the file once', () => {
    const keyA = sourceKey(SRC_A, true)
    const keyB = sourceKey(SRC_B, false)
    expect(keyB.startsWith('30:')).toBe(true)
    expect(keyB.endsWith(':linear')).toBe(true)
    expect(Object.keys(parsed(d).sources!)).toEqual([keyA, keyB])
    const text = designToJson(d)
    expect(occurrences(text, SRC_A)).toBe(1)
    expect(occurrences(text, SRC_B)).toBe(1)
    expect(parsed(d).boxes.map((b) => [b.part!.tk, b.part!.ts, b.part!.tc])).toEqual([[keyA, 0, true], [keyB, 10, false], [keyA, 20, true]])
  })

  it('reading rebuilds each block from its own source: the linear source stays linear, the circular ones circular', () => {
    const back = jsonToDesign(designToJson(d))
    expect(back.boxes.map((b) => b.part?.template)).toEqual([
      { sequence: SRC_A, circular: true, start: 0 },
      { sequence: SRC_B, circular: false, start: 10 },
      { sequence: SRC_A, circular: true, start: 20 },
    ])
    expect(back.boxes.map((b) => b.part)).toEqual(d.boxes.map((b) => b.part))
  })

  it('the same bases taken once from a circular and once from a linear document are two sources, each with its own topology', () => {
    const both = design([fromA('P', A1, 0), blockPartOf({ name: 'L', sequence: A2, source: 'srcA: 11-20', template: { sequence: SRC_A, circular: false, start: 10 } }, 'L')])
    const keys = Object.keys(parsed(both).sources!)
    expect(keys).toEqual([sourceKey(SRC_A, true), sourceKey(SRC_A, false)])
    expect(keys[1]).toBe(keys[0] + ':linear')
    const back = jsonToDesign(designToJson(both))
    expect(back.boxes.map((b) => b.part?.template?.circular)).toEqual([true, false])
  })
})

describe('the keys are the keys of the parts list', () => {
  const store = new Map<string, string>()
  beforeEach(() => {
    store.clear()
    vi.stubGlobal('localStorage', memoryStorage(store))
    vi.stubGlobal('window', { dispatchEvent: () => true })
    resetAssemblyPartsCache()
  })
  afterEach(() => vi.unstubAllGlobals())

  it('the same three parts, put on the list of Custom cloning, are stored under the same keys with the same entries and the same three fields', () => {
    const parts = [fromA('P', A1, 0), fromB('T', B2, 10), fromA('Q', A3, 20)]
    replaceAssemblyParts(parts.map((p) => ({ name: p.feature ?? '', sequence: p.sequence, source: p.source, template: p.template })))
    const listSources = JSON.parse(store.get('seqeditor.assembly.sources.v1')!) as Record<string, unknown>
    const listParts = JSON.parse(store.get('seqeditor.assembly.parts.v1')!) as { tk: string; ts: number; tc: boolean }[]
    const file = parsed(design(parts))
    expect(file.sources).toEqual(listSources)
    expect(file.boxes.map((b) => [b.part!.tk, b.part!.ts, b.part!.tc])).toEqual(listParts.map((p) => [p.tk, p.ts, p.tc]))
  })
})

describe('what a block without a template, or with a reference that leads nowhere, does', () => {
  it('a block without a template has none of the three fields, and a design without any template has no table', () => {
    const d = design([blockPartOf({ name: 'x', sequence: A1, source: 'typed' }, 'X')])
    const f = parsed(d)
    expect(f.sources).toBeUndefined()
    expect(f.boxes[0].part).not.toHaveProperty('tk')
    expect(f.boxes[0].part).not.toHaveProperty('ts')
    expect(f.boxes[0].part).not.toHaveProperty('tc')
    expect(jsonToDesign(designToJson(d)).boxes[0].part?.template).toBeUndefined()
  })

  it('a key that is not in the table, a start that is not in the source, or a table entry that is no source: the block keeps its bases and has no template', () => {
    const keyA = sourceKey(SRC_A, true)
    const sources = { [keyA]: { sequence: SRC_A, circular: true }, broken: { sequence: '12 34', circular: true }, noTopology: { sequence: SRC_A } }
    const read = (part: Record<string, unknown>) => blockPartFromJson({ sequence: A1, source: 's', ...part }, sourcesFromJson(sources))
    expect(read({ tk: keyA, ts: 0 })?.template).toEqual({ sequence: SRC_A, circular: true, start: 0 })
    expect(read({ tk: 'gone', ts: 0 })?.template).toBeUndefined()
    expect(read({ tk: keyA, ts: 40 })?.template).toBeUndefined() // the source is 40 bases long: 39 is the last start
    expect(read({ tk: keyA, ts: 39 })?.template?.start).toBe(39)
    expect(read({ tk: keyA, ts: -1 })?.template).toBeUndefined()
    expect(read({ tk: 'broken', ts: 0 })?.template).toBeUndefined()
    expect(read({ tk: 'noTopology', ts: 0 })?.template).toBeUndefined()
    expect(read({ tk: 'gone', ts: 0 })?.sequence).toBe(A1)
  })

  it('the part\'s own topology is read first, the table\'s where the part has none (as the parts list reads it)', () => {
    const keyA = sourceKey(SRC_A, true)
    const sources = sourcesFromJson({ [keyA]: { sequence: SRC_A, circular: true } })
    expect(blockPartFromJson({ sequence: A1, tk: keyA, ts: 0, tc: false }, sources)?.template?.circular).toBe(false)
    expect(blockPartFromJson({ sequence: A1, tk: keyA, ts: 0 }, sources)?.template?.circular).toBe(true)
  })

  it('the inline form of the first prototype (the whole template in the block) is not read: no compatibility code', () => {
    const old = JSON.stringify({ designVersion: 1, title: 'x', boxes: [{ id: 'box-1', name: 'A', length: 120, part: { sequence: A1, source: 'srcA: 1-10', template: { sequence: SRC_A, circular: true, start: 0 } } }] })
    const part = jsonToDesign(old).boxes[0].part
    expect(part?.sequence).toBe(A1)
    expect(part?.template).toBeUndefined()
  })

  it('the table is read in capitals, and a file without one reads as an empty table', () => {
    expect(sourcesFromJson({ k: { sequence: 'acgt', circular: false } })).toEqual({ k: { sequence: 'ACGT', circular: false } })
    expect(sourcesFromJson(undefined)).toEqual({})
    expect(sourcesFromJson('x')).toEqual({})
  })
})

describe('what the file costs', () => {
  // a source of 4,020 bases with a marker in the middle that no block holds, and five blocks of twenty bases cut from it
  const MARKER = 'GGGGGGGGGGCCCCCCCCCC'
  const BIG = 'ACGT'.repeat(500) + MARKER + 'ACGT'.repeat(500)
  const five = design([0, 40, 80, 120, 160].map((start) => blockPartOf({ name: 'b', sequence: 'ACGT'.repeat(5), source: `big: ${start + 1}-${start + 20}`, template: { sequence: BIG, circular: true, start } }, 'b')))

  it('five blocks from one source write it once: the marker that only the source holds is in the file once, and the file is less than twice the source', () => {
    expect(BIG).toHaveLength(4020)
    const text = designToJson(five)
    expect(occurrences(text, MARKER)).toBe(1)
    // the form that wrote the template into every block was five sources long (20,100 characters and more)
    expect(text.length).toBeLessThan(2 * BIG.length)
  })

  it('and the five blocks read back as they were', () => {
    expect(jsonToDesign(designToJson(five)).boxes.map((b) => b.part)).toEqual(five.boxes.map((b) => b.part))
  })

  it('the unsaved-changes comparison reads the same signature of a part before the file and after it', () => {
    const back = jsonToDesign(designToJson(five))
    expect(back.boxes.map((b) => blockPartSignature(b.part!))).toEqual(five.boxes.map((b) => blockPartSignature(b.part!)))
  })
})
