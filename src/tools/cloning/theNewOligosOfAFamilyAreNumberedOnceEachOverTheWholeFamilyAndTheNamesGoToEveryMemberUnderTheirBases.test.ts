// "Number oligos" and "Add to oligo tables" in a FAMILY act on the new oligos of ALL the members (oligoListActions.ts oligosOfFamily, PlanResult `family`): the oligos of the family are called outside the window by
// the rule of one plan (the lab's name or the name given stays, a planners' number carries the product's name), the numbering gives ONE number to each distinct sequence of the family, in the order of the family
// list, and a name given to an oligo is written into the document of every member (cloningFamily.withOligoNameGiven), so that each member names the same bases the same way.
import { describe, expect, it } from 'vitest'
import type { StoredOligoTable } from '../../io/oligoTableStore'
import { numberNewOligos, oligosOfFamily } from './oligoListActions'
import { runCloningFamilyJob } from './cloningFamilyJob'
import { withMemberAdded, withOligoNameGiven } from './cloningFamily'
import type { CloningDocument } from './cloningDocument'
import type { CloningPlanJob } from './cloningPlanJob'
import { randomDna } from './cloningTestSequences'
import type { CloningPart } from './cloningTypes'

const part = (id: string, len: number, seed: number): CloningPart => ({ id, name: id, sequence: randomDna(len, seed) })
const job = (module: CloningPart): CloningPlanJob => ({ parts: [part('Backbone', 2000, 11), part('Part1', 600, 12), module, part('Part3', 700, 13)], options: { chemistry: 'gibson', gibson: { stages: 'single' } } })
const list = (names: string[]): StoredOligoTable => ({ name: 'oDC_list.xlsx', path: 'C:\\lists\\oDC_list.xlsx', parse: { oligos: names.map((name, i) => ({ name, sequence: 'ACGT'.repeat(5 + i) })), skipped: 0, sheetName: 'Sheet1' } })

describe('the oligos of a family as they are called outside the window', () => {
  it('keeps the lab’s name and a name given, and puts the product name in front of a planners’ number', () => {
    const out = oligosOfFamily(
      [
        { name: 'oJF12', sequence: 'AAAA', existing: true },
        { name: 'oDC330', sequence: 'CCCC', existing: false },
        { name: 'Primer 3', sequence: 'GGGG', existing: false },
      ],
      'pDC150',
    )
    expect(out).toEqual([
      { name: 'oJF12', sequence: 'AAAA', existing: true },
      { name: 'oDC330', sequence: 'CCCC', existing: false },
      { name: 'pDC150 Primer 3', sequence: 'GGGG', existing: false },
    ])
  })
})

describe('Number oligos over a family', () => {
  const MODULES = [part('Module2a', 450, 21), part('Module2b', 520, 22), part('Module2c', 580, 23)]
  const outcome = runCloningFamilyJob({ members: MODULES.map(job), order: [0, 1, 2] })
  const fresh = outcome.oligos.filter((o) => !o.existing)

  it('gives one number to each distinct sequence of the whole family, in the order of the family list, after what the list holds now', async () => {
    const renamed: Array<[string, string]> = []
    const result = await numberNewOligos({
      chosen: list(['oDC001', 'oDC002']),
      refreshFiles: async () => [list(['oDC001', 'oDC002', 'oDC003'])],
      newOligos: oligosOfFamily(outcome.oligos.map((o) => ({ name: o.name, sequence: o.sequence, existing: o.existing })), 'Series').filter((o) => !o.existing),
      rename: (s, n) => renamed.push([s, n]),
    })
    expect(result.level).toBe('success')
    // as many numbers as distinct new oligos of the family, ascending without a gap from the next free one
    expect(renamed.map(([, n]) => n)).toEqual(fresh.map((_, i) => `oDC${String(4 + i).padStart(3, '0')}`))
    // each sequence of the family once, and the oligos that every member uses come first
    expect(renamed.map(([s]) => s)).toEqual(fresh.map((o) => o.sequence))
    expect(new Set(renamed.map(([s]) => s)).size).toBe(renamed.length)
    // an oligo that is only in the plan of ANOTHER member is numbered too: that is what the family adds to the numbering of one plan
    const ofFirst = new Set(outcome.plan && !('failed' in outcome.plan) ? outcome.plan.primers.map((p) => p.sequence.toUpperCase()) : [])
    expect(renamed.some(([s]) => !ofFirst.has(s))).toBe(true)
  })

  it('writes a name given to an oligo into every member, so that each member names the same bases the same way', () => {
    const doc = (parts: CloningPart[]): CloningDocument => ({ parts: parts.map((p) => ({ ...p, source: p.name })), method: 'gibson', steps: 'auto', enzymes: null, overhangs: {}, junctionEnzymes: {}, list: { name: '', annotateParts: true, productName: '' }, oligoNames: {}, plan: null })
    const first = job(MODULES[0])
    const family = withMemberAdded(null, { doc: doc(first.parts), job: first })
    const named = withOligoNameGiven(family, fresh[0].sequence, 'oDC004')
    for (const m of named.members) expect(m.doc.oligoNames).toEqual({ [fresh[0].sequence.toUpperCase()]: 'oDC004' })
  })
})
