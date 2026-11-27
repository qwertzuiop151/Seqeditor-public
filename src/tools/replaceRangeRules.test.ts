// What a tool window may write back into its construct (review findings cs1-04 / cs2-03 and cs1-06 / cs2-07, whole-app review stage 2): the bases it was computed from must still be there,
// and only a primer with a CHANGED base under it is dropped.
import { describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'
import { changedRuns, firstStalePosition, planReplacement, primersOverChangedBases } from './replaceRangeRules'
import { spliceRange } from '../util/rangeGeometry'

describe('firstStalePosition: does the construct still hold the bases the proposal was made from?', () => {
  const seq = 'ACGTACGTACGTACGTACGT'
  it('says nothing is stale when the bases are there, in any case', () => {
    expect(firstStalePosition(seq, 4, 11, 'ACGTACGT')).toBeNull()
    expect(firstStalePosition(seq.toLowerCase(), 4, 11, 'ACGTACGT')).toBeNull() // the file's case is not a change
    expect(firstStalePosition(seq, 4, 11, 'acgtacgt')).toBeNull()
  })

  it('names the first base that differs, as a construct position', () => {
    expect(firstStalePosition(seq, 4, 11, 'ACGTAGGT')).toBe(9)
    expect(firstStalePosition(seq, 4, 11, 'TCGTACGA')).toBe(4)
  })

  it('finds an upstream deletion: the same range now holds other bases (the Replace that corrupted the CDS)', () => {
    const gene = 'ATGAAACCCGGGTTTTAA'
    const before = `GGGGGGGGGG${gene}CCCCCCCCCC` // gene at 10..27
    const after = before.slice(0, 5) + before.slice(8) // three bases deleted upstream: the gene is at 7..24
    expect(firstStalePosition(before, 10, 27, gene)).toBeNull()
    expect(firstStalePosition(after, 10, 27, gene)).not.toBeNull()
  })

  it('reads a range across the origin of a circular construct', () => {
    const circ = 'TTTTGGGGCCCCAAAA'
    // 14..3 = AAAA of the end, then TTTT of the start... positions 14,15,0,1,2,3
    expect(firstStalePosition(circ, 14, 3, 'AATTTT')).toBeNull()
    expect(firstStalePosition(circ, 14, 3, 'AATTGT')).toBe(2)
  })

  it('a different length is different at the start of the range', () => {
    expect(firstStalePosition(seq, 4, 11, 'ACGTACG')).toBe(4)
  })

  it('a construct that became shorter than the stored range is stale too (the click used to do nothing and say nothing)', () => {
    expect(firstStalePosition('ACGTACGTAC', 30, 80, 'A'.repeat(51))).toBe(30)
    expect(firstStalePosition('ACGTACGTAC', 4, 20, 'ACGTAC')).not.toBeNull()
  })
})

describe('changedRuns', () => {
  it('lists the runs of changed bases, not the stretch between the first and the last change', () => {
    expect(changedRuns('AAAAAAAAAA', 'AAGAAAAATA')).toEqual([{ start: 2, end: 2 }, { start: 8, end: 8 }])
    expect(changedRuns('AAAAAAAAAA', 'GGAAAAAAAA')).toEqual([{ start: 0, end: 1 }])
    expect(changedRuns('AAAAAAAAAA', 'AAAAAAAATT')).toEqual([{ start: 8, end: 9 }])
  })
  it('does not count a change of case', () => {
    expect(changedRuns('AAAAAAAAAA', 'aaaaaaaaaa')).toEqual([])
    expect(changedRuns('AAAAAAAAAA', 'aaGaaaaaaa')).toEqual([{ start: 2, end: 2 }])
  })
})

describe('primersOverChangedBases: one write from the first to the last edit drops only the primers over a changed base', () => {
  // the shape of the review's case: edits at 125 and 524, 399 bases apart; primers over each edit, one between them, one far outside
  const N = 1000
  const primers = {
    p1: { id: 'p1', name: 'oOverEdit1', start: 114, end: 139 },
    p2: { id: 'p2', name: 'oBetween', start: 279, end: 298 },
    p3: { id: 'p3', name: 'oOverEdit2', start: 514, end: 539 },
    p4: { id: 'p4', name: 'oOutside', start: 899, end: 918 },
  }
  const runs = [{ start: 125, end: 125 }, { start: 524, end: 524 }]

  it('names the two primers that lie over an edit, and leaves the one between them', () => {
    const hit = primersOverChangedBases({}, primers, runs, N)
    expect(hit.names.sort()).toEqual(['oOverEdit1', 'oOverEdit2'])
    expect(hit.primerIds.sort()).toEqual(['p1', 'p3'])
  })

  it('the one stretch of the write would have dropped it (what the dialog said before)', () => {
    // a single run from the first to the last edit is the old behaviour: oBetween is inside it
    const whole = primersOverChangedBases({}, primers, [{ start: 125, end: 524 }], N)
    expect(whole.names).toContain('oBetween')
  })

  it('counts a primer over several changed bases once, and also takes the primers of the features bucket (PCR_primer)', () => {
    const features = { f1: { id: 'f1', name: 'oOwn', type: 'PCR_primer', start: 120, end: 140 }, f2: { id: 'f2', name: 'cds', type: 'CDS', start: 0, end: 900 } }
    const hit = primersOverChangedBases(features, primers, [{ start: 125, end: 126 }, { start: 130, end: 130 }], N)
    expect(hit.primerIds).toEqual(['p1'])
    expect(hit.featureIds).toEqual(['f1']) // a CDS over the same bases stays valid
    expect(hit.names).toEqual(['oOverEdit1', 'oOwn'])
  })

  it('drops nothing when no base changes', () => {
    expect(primersOverChangedBases({}, primers, [], N)).toEqual({ primerIds: [], featureIds: [], names: [] })
  })
})

describe('Workspace.replaceRange asks the plan of the write', () => {
  const ws = readFileSync(new URL('../workspace/Workspace.tsx', import.meta.url), 'utf8')
  const start = ws.indexOf('replaceRange: (editorName, start, end, newSeq, opts) => {')
  const block = ws.slice(start, ws.indexOf('// issue #50: reuse the SAME reveal path'))

  it('asks it with the bases the window expects, before it asks anything, and refuses with a message', () => {
    expect(start).toBeGreaterThan(0)
    expect(block).toMatch(/planReplacement\(\{ sequence: sd\.sequence, features: sd\.features, primers: sd\.primers \}, start, end, newSeq, opts\?\.expected\)/)
    expect(block.indexOf('planReplacement(')).toBeLessThan(block.indexOf('confirm('))
    expect(block).toMatch(/plan\.refused === 'stale'/)
    expect(block).toMatch(/nothing was changed\. Reopen the module/)
  })

  it('the plan checks the expected bases before it splices: a construct that became shorter than the stored range is told, not left with a silent return', () => {
    expect(planReplacement({ sequence: 'ACGTACGT' }, 6, 11, 'ACGTAC', 'GGGGGG')).toEqual({ refused: 'stale', position: 6 })
  })

  it('the plan names the primers that lie over a CHANGED base, not those that lie between two distant changes of one write', () => {
    const seq = 'A'.repeat(100)
    const primers = {
      first: { id: 'first', name: 'oFirst', start: 0, end: 19, forward: true },
      between: { id: 'between', name: 'oBetween', start: 40, end: 59, forward: true },
      last: { id: 'last', name: 'oLast', start: 80, end: 99, forward: true },
    }
    const plan = planReplacement({ sequence: seq, primers: primers as never }, 0, 99, 'C' + 'A'.repeat(98) + 'C')
    if (plan.refused) throw new Error('refused')
    expect(plan.changed).toBe(2)
    expect(plan.invalid.names).toEqual(['oFirst', 'oLast'])
  })

  it('resolves whether the construct was changed (false on Cancel and on every refusal)', () => {
    expect(block).not.toMatch(/\breturn\s*$/m) // no bare return left: every exit hands on a promise
    expect(block).toMatch(/return confirm\(\{/)
    expect(block).toMatch(/if \(ok\) applyEdit\(\)\s+return ok/)
  })

  it('a write still goes through spliceRange (the length is checked first), now with the case of the replaced bases', () => {
    expect(spliceRange('AAAA', 1, 2, 'CC')).toBe('ACCA')
    expect(planReplacement({ sequence: 'AAAA' }, 1, 2, 'CC')).toMatchObject({ next: 'ACCA', changed: 2 })
    expect(planReplacement({ sequence: 'AAAA' }, 1, 2, 'C')).toEqual({ refused: 'length' })
  })
})
