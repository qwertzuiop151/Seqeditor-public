// The range choice of the Annotate primers dialog (17.11.2026): the labels, which range the matcher gets,
// and that the dialog (which the node test environment cannot mount) is wired to it.
import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { scopeOf, selectionScopeLabel, wholeSequenceLabel } from './annotatePrimersScope'
import { hitsWithinSelection, matchOligos } from './oligoMatch'

describe('annotate primers: selection or whole sequence', () => {
  it('names a one-base selection as one base', () => {
    expect(selectionScopeLabel({ start: 1233, end: 1233 }, 8729)).toBe('Selection 1,234-1,234 (1 bp)')
  })

  it('names an ordinary selection and one across the origin', () => {
    expect(selectionScopeLabel({ start: 99, end: 125 }, 8729)).toBe('Selection 100-126 (27 bp)')
    expect(selectionScopeLabel({ start: 8699, end: 119 }, 8729)).toBe('Selection 8,700-120 (150 bp, across the origin)')
  })

  it('names the whole sequence with its length', () => {
    expect(wholeSequenceLabel(8729)).toBe('Whole sequence (8,729 bp)')
  })

  it('scopes to the selection unless there is none or the whole sequence was chosen', () => {
    const sel = { start: 5, end: 5 }
    expect(scopeOf(sel, false)).toBe(sel)
    expect(scopeOf(sel, true)).toBeNull()
    expect(scopeOf(null, false)).toBeNull()
    expect(scopeOf(null, true)).toBeNull()
  })

  it('the reported case: one selected base holds no primer, the whole sequence holds it', () => {
    const oligo = 'GATTACAGATTACAGATTACA'
    const construct = 'CCGGTTAACCGGTTAACCGG' + oligo + 'TTGGCCAATTGGCCAATTGG'
    const full = matchOligos(construct, true, [{ name: 'o1', sequence: oligo }], { mode: 'full' })
    expect(full.hits).toHaveLength(1)
    const oneBase = scopeOf({ start: 25, end: 25 }, false)
    expect(hitsWithinSelection(full.hits, oneBase!, construct.length)).toHaveLength(0)
    // the other choice hands the matcher no range at all
    expect(scopeOf({ start: 25, end: 25 }, true)).toBeNull()
  })

  it('the dialog offers both ranges as a choice and matches within the chosen one', () => {
    const src = readFileSync(new URL('../workspace/AnnotatePrimersDialog.tsx', import.meta.url), 'utf8')
    expect(src).toContain('role="radiogroup" aria-label="Range"')
    expect(src).toContain('selectionScopeLabel(selection, construct.length)')
    expect(src).toContain('wholeSequenceLabel(construct.length)')
    expect(src).toContain('const scope = scopeOf(selection, wholeSequence)')
    expect(src).toContain('hitsWithinSelection(full.hits, scope, construct.length)')
    expect(src).toContain('inSelection: !!scope')
    // the matcher must not be narrowed by the raw selection any more, or the choice would change nothing
    expect(src).not.toContain('hitsWithinSelection(full.hits, selection,')
    // the dialog opens on the selection every time
    expect(src).toMatch(/if \(open\) setWholeSequence\(false\)/)
  })
})
