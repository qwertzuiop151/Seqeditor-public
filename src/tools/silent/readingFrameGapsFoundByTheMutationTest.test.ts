// Gaps in the tests of readingFrame.ts that the mutation test of the silent core found (stage 2, package 6, follow-up order of 25.11.2026). Each block names the fault that no test noticed (the id
// of dev/whole-app-review/stage2/package6/mutation-test/mutations-silent-core.mjs) and fails against it.
import { describe, expect, it } from 'vitest'
import { codingFramesForSelection } from '../../util/readingFrame'

describe('sil-39: the exons of a joined feature across the origin are listed in the order of the feature, from its start', () => {
  it('three exons of a feature that starts on 91 and runs over the origin of a 100 bp circle: 90..95, 97..99, 0..4, whatever order they are given in', () => {
    const exons = [{ start: 0, end: 4 }, { start: 97, end: 99 }, { start: 90, end: 95 }]
    const feature = { id: 'c', name: 'c', type: 'CDS', start: 90, end: 4, strand: 1, locations: exons }
    const frames = codingFramesForSelection([feature], { start: 92, end: 93 }, 100)
    expect(frames).toHaveLength(1)
    expect(frames[0].segments).toEqual([{ start: 90, end: 95 }, { start: 97, end: 99 }, { start: 0, end: 4 }])
    expect(frames[0].length).toBe(6 + 3 + 5)
  })
})
