// The gate that decides whether a module is offered, and the sentence that explains it.
//
// Both come from ONE declaration on purpose (see moduleNeeds.ts). What this pins is the part that
// would rot silently: a reason that stops matching the condition actually tested, which is a project
// rule and the exact complaint this feature answers: the user cannot tell why, or which conditions
// would have to be met (2026-08-31).
import { describe, it, expect } from 'vitest'
import fs from 'node:fs'
import path from 'node:path'
import { moduleUnavailableReason, moduleNeedsLabel, type ModuleNeeds } from './moduleNeeds'

const nothing = { hasConstruct: false, hasSelection: false }
const construct = { hasConstruct: true, hasSelection: false }
const selected = { hasConstruct: true, hasSelection: true }

describe('the gate', () => {
  it('lets a module that needs nothing run on an empty workspace', () => {
    expect(moduleUnavailableReason('none', nothing)).toBeNull()
  })

  it('asks for a construct before anything else, whatever the gate', () => {
    expect(moduleUnavailableReason('construct', nothing)).toBe('Open a construct first')
    // The selection gate must NOT ask for a selection when there is not even a window to select in:
    // naming the second condition first sends the user looking for the wrong thing.
    expect(moduleUnavailableReason('selection', nothing)).toBe('Open a construct first')
  })

  it('asks for a selection only once a construct is open', () => {
    expect(moduleUnavailableReason('construct', construct)).toBeNull()
    expect(moduleUnavailableReason('selection', construct)).toBe('Select a region first')
    expect(moduleUnavailableReason('selection', selected)).toBeNull()
  })

  it('says what to DO, not what is absent', () => {
    // A reason is an instruction. "Needs a selection" restates the state the user can already see;
    // the imperative is the half that helps, and it must not address the reader as "you"
    //.
    for (const state of [nothing, construct]) {
      for (const gate of ['construct', 'selection'] as const) {
        const reason = moduleUnavailableReason(gate, state)
        if (!reason) continue
        expect(reason).toMatch(/^(Open|Select)/)
        expect(reason.toLowerCase()).not.toContain('you')
      }
    }
  })
})

describe('the row label', () => {
  const needs: ModuleNeeds = { target: 'a selected coding range', gate: 'selection' }

  it('shows what the module acts on while it is available', () => {
    expect(moduleNeedsLabel(needs, null)).toBe('a selected coding range')
  })

  it('shows the missing condition instead — never both', () => {
    const reason = 'Select a stretch of sequence first'
    expect(moduleNeedsLabel(needs, reason)).toBe(reason)
    expect(moduleNeedsLabel(needs, reason)).not.toContain(needs.target)
  })
})

// Checked on the SOURCE, because the registry drags @teselagen/ove/ove.css into the node
// environment and cannot be imported here — the same constraint barItemSearch.test.ts works under.
describe('every registered module declares what it acts on', () => {
  const SRC = path.resolve(__dirname, '..')

  it('every ToolDef carries a target and a gate', () => {
    const registry = fs.readFileSync(path.join(SRC, 'tools/registry.ts'), 'utf8')
    const toolFiles = [...registry.matchAll(/from '([^']+)'/g)]
      .map((m) => m[1])
      .filter((p) => p.endsWith('Tool'))
      .map((p) => path.join(SRC, 'tools', `${p}.tsx`).replace(`tools${path.sep}..${path.sep}`, ''))

    expect(toolFiles.length).toBeGreaterThanOrEqual(7)
    for (const file of toolFiles) {
      const src = fs.readFileSync(file, 'utf8')
      const m = src.match(/needs:\s*\{\s*target:\s*'([^']+)',\s*gate:\s*'(none|construct|selection)'\s*\}/)
      expect(m, `${path.basename(file)} must declare needs: { target, gate }`).toBeTruthy()
      // A target that only repeats the module's name teaches nothing: "Optimal digest acts on an
      // optimal digest". It has to name the THING in the document.
      // 'none' is the one short value allowed: a module that takes no input says so.
    }
  })

  it('every hand-written bar item passes a target too', () => {
    const src = fs.readFileSync(path.join(SRC, 'workspace/barItems.tsx'), 'utf8')
    // Counted by SHAPE rather than by counting the word `launcher(`, which also matches the
    // function's own declaration and the registry-driven call — the first version of this
    // assertion did exactly that and failed on a file that was complete.
    const inlineNeeds = [...src.matchAll(/target:\s*'[^']+',\s*gate:\s*'(none|construct|selection)'/g)]
    // Five hand-written launchers since 2026-11-19: BLAST, Enzymes, Enzymes cutting here, Annotate primers, Designer.
    // (Undo, Redo and Help were three more until then; they are no bar items any more.)
    expect(inlineNeeds.length, 'each hand-written launcher declares its own needs').toBeGreaterThanOrEqual(5)

    // There are no controls with a dropdown of their own in the bar any more (View, Translation and Font size are the
    // display options behind the gear since 2026-11-19), so nothing here can lack a target.
    expect(src).not.toMatch(/\bcontrol\(/)

    // And the registry-driven tools hand over their OWN declaration, the same contract keywords follow.
    expect(src).toContain('t.needs')
  })
})
