// "Open in source construct" (03.12.2026): a part opens the construct it was taken from with the stretch it was taken from selected, from the record that is KEPT WITH THE PART (the whole source as GenBank text with
// its annotations), so that it works where the original file is gone, for a part that was turned round, and for a part across the origin of a circular source. The record and the stretch are compared with the
// SEQUENCE the part was cut out of, read back with the reader of the library (not with the code that wrote it): the stretch of the record that the window selects must be the bases of the part.
import { genbankToJson } from '@teselagen/bio-parsers'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { memoryStorage } from '../../enzymes/localStorageMock'
import { revComp } from '../../util/dna'
import { partOfSequenceData } from './addToAssembly'
import { MAX_STORED_RECORD_BASES, addAssemblyPart, getAssemblyParts, partsOfStoredForm, resetAssemblyPartsCache, reversedPart, storedFormOf, type AssemblyPart } from './assemblyParts'
import { randomDna } from './cloningTestSequences'
import { sourceToOpen } from './sourceToOpen'

const SOURCE = randomDna(1200, 33).toUpperCase()
const FEATURES = {
  f1: { id: 'f1', name: 'promoter X', type: 'promoter', start: 100, end: 400, strand: 1, notes: {} },
  f2: { id: 'f2', name: 'gene Y', type: 'CDS', start: 500, end: 900, strand: 1, notes: {} },
}
const record = (sequence = SOURCE, circular = true) => ({ name: 'pTest', sequence, circular, features: FEATURES, primers: {} })

/** The bases of `sequence` from `start` to `end` inclusive, across the origin where `start > end`. */
const stretch = (sequence: string, start: number, end: number): string => (start <= end ? sequence.slice(start, end + 1) : sequence.slice(start) + sequence.slice(0, end + 1))
const readBack = (text: string) => (genbankToJson(text) as { parsedSequence: { sequence: string; circular: boolean; features: { name: string }[] } }[])[0].parsedSequence

describe('Open in source construct', () => {
  const store = new Map<string, string>()
  beforeEach(() => {
    store.clear()
    vi.stubGlobal('localStorage', memoryStorage(store))
    resetAssemblyPartsCache()
  })
  afterEach(() => vi.unstubAllGlobals())

  const taken = (range: { start: number; end: number; name?: string }, data = record(), title = 'pTest.sbd'): AssemblyPart => addAssemblyPart(partOfSequenceData(data, title, range)!.input)

  it('keeps the whole source with the part: its record as GenBank text, with the sequence and the annotations of the source', () => {
    const part = taken({ start: 200, end: 460, name: 'part A' })
    expect(part.template?.name).toBe('pTest.sbd')
    expect(typeof part.template?.genbank).toBe('string')
    const read = readBack(part.template!.genbank!)
    expect(read.sequence.toUpperCase()).toBe(SOURCE)
    expect(read.circular).toBe(true)
    expect(read.features.map((f) => f.name).sort()).toEqual(['gene Y', 'promoter X'])
  })

  it('opens the record as a GenBank file named after the source, on the stretch the part was taken from', () => {
    const part = taken({ start: 200, end: 460, name: 'part A' })
    const s = sourceToOpen(part)!
    expect(s.filename).toBe('pTest.gb')
    expect(s.complete).toBe(true)
    expect(s.select).toEqual({ start: 200, end: 460 })
    expect(stretch(readBack(s.text).sequence.toUpperCase(), s.select.start, s.select.end)).toBe(part.sequence)
  })

  it('lands on the stretch of a part that was turned round: the part is the reverse strand of that stretch, and the record is the source as it was', () => {
    const turned = reversedPart(taken({ start: 200, end: 460, name: 'part A' }))
    const s = sourceToOpen(turned)!
    const original = stretch(readBack(s.text).sequence.toUpperCase(), s.select.start, s.select.end)
    expect(turned.sequence).toBe(revComp(original))
    expect(s.select).toEqual({ start: 200, end: 460 })
    // turned twice, it is the part it was
    expect(sourceToOpen(reversedPart(turned))!.select).toEqual({ start: 200, end: 460 })
  })

  it('lands across the origin of a circular source, where the part does', () => {
    const part = taken({ start: 1100, end: 79, name: 'across' })
    expect(part.sequence).toBe(SOURCE.slice(1100) + SOURCE.slice(0, 80))
    const s = sourceToOpen(part)!
    expect(s.select).toEqual({ start: 1100, end: 79 })
    expect(stretch(readBack(s.text).sequence.toUpperCase(), s.select.start, s.select.end)).toBe(part.sequence)
    const turned = sourceToOpen(reversedPart(part))!
    expect(stretch(readBack(turned.text).sequence.toUpperCase(), turned.select.start, turned.select.end)).toBe(revComp(reversedPart(part).sequence))
  })

  it('lands right on a linear source, turned round or not', () => {
    const part = taken({ start: 50, end: 300 }, record(SOURCE, false))
    const s = sourceToOpen(reversedPart(part))!
    expect(readBack(s.text).circular).toBe(false)
    expect(revComp(stretch(readBack(s.text).sequence.toUpperCase(), s.select.start, s.select.end))).toBe(reversedPart(part).sequence)
  })

  it('travels in the stored form of the list and of a saved window: the same record comes back, once per source however many parts were taken from it', () => {
    taken({ start: 200, end: 460, name: 'A' })
    taken({ start: 600, end: 700, name: 'B' })
    const { stored, sources } = storedFormOf(getAssemblyParts())
    expect(Object.keys(sources)).toHaveLength(1)
    const again = partsOfStoredForm(JSON.parse(JSON.stringify(stored)), JSON.parse(JSON.stringify(sources)))
    expect(again.map((p) => p.template?.genbank)).toEqual(getAssemblyParts().map((p) => p.template?.genbank))
    expect(again.every((p) => p.template?.name === 'pTest.sbd')).toBe(true)
    // one window per source: both parts open the same record
    expect(new Set(again.map((p) => sourceToOpen(p)!.identity)).size).toBe(1)
  })

  it('shows the bases of the source where the record is not kept (a list stored before this, or a source too large): a record of the template with the stretch selected', () => {
    const part = taken({ start: 200, end: 460, name: 'part A' })
    const old: AssemblyPart = { ...part, template: { ...part.template!, genbank: undefined } }
    const s = sourceToOpen(old)!
    expect(s.complete).toBe(false)
    expect(stretch(readBack(s.text).sequence.toUpperCase(), s.select.start, s.select.end)).toBe(part.sequence)
    const big = partOfSequenceData(record(randomDna(MAX_STORED_RECORD_BASES + 1000, 5).toUpperCase()), 'genome.gb', { start: 10, end: 60 })!
    expect(big.input.template).toBeDefined()
    expect(big.input.template?.genbank).toBeUndefined()
  })

  it('has nothing to open for a part that was not taken from a construct', () => {
    expect(sourceToOpen({ sequence: 'ACGT', source: 'a block', template: undefined })).toBeNull()
  })
})
