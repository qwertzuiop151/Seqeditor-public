// What a tool window may write back into the construct it was made from keeps the construct's LETTER CASE (whole-app review stage 2, cs1-16 = cs2-08; 23.11.2026: the case of a file is
// information, it is kept and saved). The Codon and Silent windows work on an upper-cased copy of the construct and hand back upper-case bases: written as they come, a lower-case file (NCBI style)
// had the whole selection of Codon "Replace selection" turned to upper case (780 unchanged bases in the reader's file) and Silent "Apply" every base from the first to the last edit (400 bases for
// two changed ones), while the dialog said "Change 2 bases?". The plan of a write (`planReplacement`) is the one function Workspace.replaceRange and the headless review runner both ask.
import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { planReplacement, spliceKeepingCase, withCaseOfReplacedBases } from './replaceRangeRules'

const lettersThatDiffer = (a: string, b: string) => [...a].filter((c, i) => c !== b[i]).length

describe('withCaseOfReplacedBases', () => {
  it('gives every base the case of the base it replaces', () => {
    expect(withCaseOfReplacedBases('acgt', 'TTGA')).toBe('ttga')
    expect(withCaseOfReplacedBases('ACGT', 'ttga')).toBe('TTGA')
    expect(withCaseOfReplacedBases('AAccccGG', 'AATTCCGG')).toBe('AAttccGG') // upper-case exons around a lower-case stretch keep both
  })

  it('leaves a replacement of another length as it is (the splice refuses it)', () => {
    expect(withCaseOfReplacedBases('acgt', 'TTG')).toBe('TTG')
  })
})

describe('spliceKeepingCase', () => {
  it('writes into a lower-case construct in lower case: two changed bases are two changed letters', () => {
    const seq = 'aaaaccccgggggggtttt'.padEnd(40, 'a')
    const replacement = 'CCTCGGGGCGGT' // 12 bases over [4, 15] ('ccccgggggggt' in the construct): the 3rd and the 9th differ
    const next = spliceKeepingCase(seq, 4, 15, replacement)
    expect(next).not.toBeNull()
    expect(next).toBe(seq.slice(0, 4) + 'cctcggggcggt' + seq.slice(16))
    expect(lettersThatDiffer(seq, next!)).toBe(2)
  })

  it('keeps an upper-case construct upper case', () => {
    const seq = 'AAAACCCCGGGGTTTT'
    expect(spliceKeepingCase(seq, 4, 11, 'CCTCGGGG')).toBe('AAAACCTCGGGGTTTT')
  })

  it('works over the origin of a lower-case circular construct', () => {
    // [6, 1] covers the bases 6, 7, 0, 1 ('ttaa'); the first two bases of the replacement go to 6 and 7, the last two to 0 and 1
    expect(spliceKeepingCase('aaccggtt', 6, 1, 'CCGG')).toBe('ggccggcc')
  })

  it('refuses what spliceRange refuses: a range outside the construct and a replacement of another length', () => {
    expect(spliceKeepingCase('aaccggtt', 6, 20, 'CC')).toBeNull()
    expect(spliceKeepingCase('aaccggtt', 2, 5, 'CCG')).toBeNull()
  })
})

describe('planReplacement', () => {
  const lower = 'ggatccaagcttgaattcaaaaaaaaaa'
  it('counts and writes only the bases that change, in the case of the construct', () => {
    const plan = planReplacement({ sequence: lower }, 0, 17, 'GGATCCAAGCTTGAATTC'.replace('GAATTC', 'GAGTTC'))
    expect(plan.refused).toBeUndefined()
    if (plan.refused) return
    expect(plan.changed).toBe(1)
    expect(lettersThatDiffer(lower, plan.next)).toBe(1)
    expect(plan.next).toBe('ggatccaagcttgagttcaaaaaaaaaa')
  })

  it('refuses a write over a construct that has changed since the window was made (the first difference is named)', () => {
    const plan = planReplacement({ sequence: lower }, 0, 5, 'GGATCC', 'GGATCT')
    expect(plan).toEqual({ refused: 'stale', position: 5 })
  })

  it('refuses a range outside the construct and a replacement of another length', () => {
    expect(planReplacement({ sequence: lower }, 100, 105, 'GGATCC')).toEqual({ refused: 'outside' })
    expect(planReplacement({ sequence: lower }, 0, 5, 'GGATC')).toEqual({ refused: 'length' })
  })

  it('names the primer annotations a changed base lies under and no others', () => {
    const primers = {
      a: { id: 'a', name: 'oA', start: 0, end: 5, forward: true },
      b: { id: 'b', name: 'oB', start: 20, end: 27, forward: true },
    }
    const plan = planReplacement({ sequence: lower, primers: primers as never }, 0, 17, 'GGATCCAAGCTTGAATTT')
    expect(plan.refused).toBeUndefined()
    if (plan.refused) return
    expect(plan.invalid.names).toEqual([]) // the one change is at base 17; oA lies over 0-5, oB over 20-27
    const hit = planReplacement({ sequence: lower, primers: primers as never }, 0, 17, 'AGATCCAAGCTTGAATTC')
    if (hit.refused) throw new Error('refused')
    expect(hit.invalid.names).toEqual(['oA'])
  })
})

describe('Workspace.replaceRange asks the plan', () => {
  it('and does not splice by itself any more', () => {
    const ws = readFileSync(new URL('../workspace/Workspace.tsx', import.meta.url), 'utf8')
    const body = ws.slice(ws.indexOf('replaceRange: (editorName, start, end, newSeq, opts) => {'), ws.indexOf('// issue #50: reuse the SAME reveal path'))
    expect(body).toContain('planReplacement(')
    expect(body).not.toContain('spliceRange(')
  })
})
