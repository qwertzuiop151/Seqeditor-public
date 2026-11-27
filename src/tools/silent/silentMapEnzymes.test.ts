// Picking an enzyme must not unmark the others (issue #123, 2026-08-28).
//
// The embedded map in the silent-mutation window marked either the picked enzymes OR — before any
// pick — every site that could be removed:
//
//     const mapEnzymeNames = pickedEnzymeNames.length > 0 ? pickedEnzymeNames : removableHere
//
// so the FIRST click on a cut site made every alternative disappear in one step, which is what got
// reported (as a filter being applied, since that is what it looks like from outside). The two are
// not competing statements — what is picked is already told apart by the proposal marks — so the
// set is now the union.
//
// The rule lives inline in a component that cannot be imported here (its module graph reaches the
// OVE store and `ove.css`, which the node environment cannot parse), so this is a source guard:
// the discarded expression must not come back, and the union must still be the one in place.
import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'

const src = readFileSync(resolve(__dirname, 'SilentMutationsView.tsx'), 'utf8')

describe('the silent-mutation map keeps the overview after a pick', () => {
  it('the replacing expression is gone', () => {
    expect(src).not.toMatch(/pickedEnzymeNames\.length\s*>\s*0\s*\?\s*pickedEnzymeNames\s*:\s*removableHere/)
  })

  it('picked and removable are unioned, picked first', () => {
    const m = /const mapEnzymeNames = useMemo\(\(\) => \{([\s\S]*?)\}, \[/.exec(src)
    expect(m).not.toBeNull()
    const body = m![1]
    expect(body).toContain('...pickedEnzymeNames')
    expect(body).toContain('removableHere.filter')
  })

  it('the union de-duplicates case-insensitively (one name, two spellings, #82)', () => {
    const m = /const mapEnzymeNames = useMemo\(\(\) => \{([\s\S]*?)\}, \[/.exec(src)
    expect(m![1]).toContain('toLowerCase()')
  })

  it('and the caption names both counts, not just the total', () => {
    expect(src).toContain('with a removable site')
    expect(src).toContain('selected enzyme')
  })
})

// ONE APPLY, NOT ONE PER BASE (2026-08-28: removing a site in silent mutations had no Apply
// button, only one per nucleotide change, which made no sense). The selection rule
// itself is unit-tested in proposalSelection.test.ts; these two are about the view, which cannot be
// imported here.
describe('the silent-mutation window applies a selection in one go', () => {
  it('there is no per-row Apply any more', () => {
    expect(src).not.toMatch(/onClick=\{\(\) => applyOne\(/)
    expect(src).not.toContain('const applyOne')
  })

  it('the two site goals get their own primary Apply button', () => {
    const block = src.split("{goal !== 'gc' && (")[2] ?? ''
    expect(block).toContain('bp3-intent-primary')
    expect(block).toContain('applyAll(')
    expect(block).toContain('selectedProposals')
  })

  it('and it is disabled while nothing is ticked, the protein would change, or a change has gone in (the proposals then describe the sequence before it)', () => {
    expect(src).toContain('disabled={!selectedProposals.length || !stillSilent || applied}')
  })

  it('the silence check runs on what would be WRITTEN, not on every row', () => {
    const m = /const stillSilent = useMemo\(([\s\S]*?)\n  \)/.exec(src)
    expect(m).not.toBeNull()
    expect(m![1]).toContain('selectedProposals')
  })
})

// SWITCHING THE GOAL CLEARS THE CHOSEN SITES (2026-08-28: switching from remove a site to add a site
// kept the enzyme chosen, but the choice should reset). A chip cannot mean
// the same thing on both sides of that switch — under *remove* it names a site that is there, under
// *introduce* one that is not.
describe('a goal switch resets the chosen sites', () => {
  it('the goal buttons go through switchGoal, not setGoal', () => {
    expect(src).toContain('onClick={() => switchGoal(g.id)}')
    expect(src).not.toMatch(/onClick=\{\(\) => setGoal\(g\.id\)\}/)
  })

  it('and switchGoal clears the chips, in state and in what is persisted', () => {
    const m = /const switchGoal = \(next: SilentGoal\) => \{([\s\S]*?)\n  \}/.exec(src)
    expect(m).not.toBeNull()
    expect(m![1]).toContain('setMotifs([])')
    expect(m![1]).toContain('saveAvoidMotifs([]')
  })

  it('but re-picking the goal already in force changes nothing', () => {
    const m = /const switchGoal = \(next: SilentGoal\) => \{([\s\S]*?)\n  \}/.exec(src)
    expect(m![1]).toContain('if (next === goal) return')
  })
})
