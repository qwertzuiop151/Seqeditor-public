// Issue #219 (29.11.2026): the selected block that holds a sequence shows it in the real Sequence View under the blocks, with the annotations of the part. What the view is handed is the block's bases AS THE
// DESIGN USES THEM (the reverse complement where the block is reversed, the annotations mirrored with it: the same as Export GenBank writes and Send to Custom cloning hands over) and nothing for a block without a
// sequence. Expected values are worked out by hand from the stretches written here; the reverse complement is checked against a map of its own (`rc` of cloningTestSequences).
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { rc } from '../tools/cloning/cloningTestSequences'
import type { PartAnnotation } from '../tools/cloning/partAnnotations'
import { blockPartOf } from './blockPart'
import { blockSequenceData } from './blockSequenceData'
import { fillBox, makeBox } from './designModel'
import { MIN_SEQUENCE_VIEW_HEIGHT, MIN_TOP_OF_THE_WINDOW, SEQUENCE_VIEW_HEIGHT_KEY, UNMEASURED_SEQUENCE_VIEW_HEIGHT, readSequenceViewWish, sequenceViewHeight, writeSequenceViewWish } from './designerSequenceViewSize'
import type { DesignBox } from './designTypes'
import { memoryStorage } from '../enzymes/localStorageMock'

const ann = (a: Partial<PartAnnotation> & Pick<PartAnnotation, 'name' | 'start' | 'end'>): PartAnnotation => ({ type: 'misc_feature', strand: 1, qualifiers: {}, ...a })

// a 10 bp part: GGATCCTTTA (reverse complement TAAAGGATCC) with a feature on bases 6-9 (TTTA), a primer on 0-3 (GGAT) on the minus strand and a feature that goes on past the right end
const PART = 'GGATCCTTTA'
const filled = (direction?: DesignBox['direction']): DesignBox => {
  const part = blockPartOf({
    name: 'x',
    sequence: PART,
    source: 'p: 1-10',
    annotations: [
      ann({ name: 'primer-a', type: 'primer_bind', start: 0, end: 3, strand: -1 }),
      ann({ name: 'cds', type: 'CDS', start: 2, end: 9, strand: 1, clipped: true, clippedEnd: true, fullLength: 30 }),
      ann({ name: 'tail', type: 'misc_feature', start: 6, end: 9 }),
    ],
  })
  const d = fillBox({ designVersion: 1, title: 't', boxes: [makeBox({ id: 'b', name: 'Block', direction })] }, 'b', part)
  return d.boxes[0]
}

describe('what the view is handed', () => {
  it('is nothing for a block without a sequence', () => {
    expect(blockSequenceData(makeBox({ id: 'b' }))).toBeNull()
  })

  it('is the bases and the annotations of the part as they stand, for a block that is not reversed; the primers go to the primer track', () => {
    const d = blockSequenceData(filled())!
    expect(d.sequence).toBe(PART)
    expect(d.circular).toBe(false)
    expect(d.features.map((f) => [f.name, f.type, f.start, f.end, f.strand])).toEqual([
      ['cds>', 'CDS', 2, 9, 1], // the original goes on past its right end: the sign of every product
      ['tail', 'misc_feature', 6, 9, 1],
    ])
    expect(d.primers.map((p) => [p.name, p.start, p.end, p.strand])).toEqual([['primer-a', 0, 3, -1]])
  })

  it('is the reverse complement with every annotation mirrored for a reversed block: positions, strand and the cut end', () => {
    expect(rc(PART)).toBe('TAAAGGATCC') // the map of the test and the literal worked out by hand agree
    const d = blockSequenceData(filled('reverse'))!
    expect(d.sequence).toBe('TAAAGGATCC')
    // length 10: cds 2-9 becomes 10-1-9 = 0 to 10-1-2 = 7 on the minus strand and now goes on past its LEFT end; tail 6-9 becomes 0-3; the primer 0-3 becomes 6-9 on the plus strand
    expect(d.features.map((f) => [f.name, f.start, f.end, f.strand])).toEqual([
      ['<cds', 0, 7, -1],
      ['tail', 0, 3, -1],
    ])
    expect(d.primers.map((p) => [p.name, p.start, p.end, p.strand])).toEqual([['primer-a', 6, 9, 1]])
    // the bases under the mirrored tail are the reverse strand of the part's 6-9 (TTTA), which is TAAA
    expect(d.sequence.slice(0, 4)).toBe(rc(PART.slice(6, 10)))
  })

  it('orientation none and forward both show the part as it is', () => {
    expect(blockSequenceData(filled('none'))!.sequence).toBe(PART)
    expect(blockSequenceData(filled('forward'))!.sequence).toBe(PART)
  })

  it('every annotation has an id of its own, a direction flag that agrees with its strand, and the primer colours of the maps', () => {
    const d = blockSequenceData(filled())!
    const all = [...d.features, ...d.primers]
    expect(new Set(all.map((a) => a.id)).size).toBe(all.length)
    for (const a of all) expect(a.forward).toBe(a.strand !== -1)
    expect(d.primers[0].color).toBeTruthy()
    expect(d.features[0].color).toBeUndefined()
  })
})

describe('the height of the view', () => {
  it('takes the lower half of the window where nothing is remembered', () => {
    expect(sequenceViewHeight(null, 800)).toBe(400)
    expect(sequenceViewHeight(null, 801)).toBe(401) // rounded
  })

  it('takes a remembered height as a wish: at least the floor, at most what the window leaves under its top', () => {
    expect(sequenceViewHeight(500, 800)).toBe(500)
    expect(sequenceViewHeight(700, 800)).toBe(800 - MIN_TOP_OF_THE_WINDOW)
    expect(sequenceViewHeight(30, 800)).toBe(MIN_SEQUENCE_VIEW_HEIGHT)
  })

  it('the floor wins over the ceiling in a window too low for both', () => {
    expect(sequenceViewHeight(null, 300)).toBe(MIN_SEQUENCE_VIEW_HEIGHT) // 300 - 230 = 70, below the floor
    expect(sequenceViewHeight(400, 300)).toBe(MIN_SEQUENCE_VIEW_HEIGHT)
  })

  it('a window that is not measured yet takes the wish as it is, or a fixed height', () => {
    expect(sequenceViewHeight(null, 0)).toBe(UNMEASURED_SEQUENCE_VIEW_HEIGHT)
    expect(sequenceViewHeight(555, 0)).toBe(555)
  })

  describe('remembered between sessions', () => {
    const store = new Map<string, string>()
    beforeEach(() => {
      store.clear()
      vi.stubGlobal('localStorage', memoryStorage(store))
    })
    afterEach(() => vi.unstubAllGlobals())

    it('is read back as written (rounded), and nothing is remembered before it is written', () => {
      expect(readSequenceViewWish()).toBeNull()
      writeSequenceViewWish(412.6)
      expect(store.get(SEQUENCE_VIEW_HEIGHT_KEY)).toBe('413')
      expect(readSequenceViewWish()).toBe(413)
    })

    it('what is stored and is no height is no wish', () => {
      for (const bad of ['"tall"', '-5', '0', 'null', '{"h":4}', 'not json']) {
        store.set(SEQUENCE_VIEW_HEIGHT_KEY, bad)
        expect(readSequenceViewWish(), bad).toBeNull()
      }
    })
  })
})
