// Regression for §16.1 of the 2026-07-25 review: codon-optimize froze the UI for 34 seconds.
//
// `optimizeSequence` is ~O(n³) — measured on the pure function: 1.2 kb 94 ms, 2.4 kb 801 ms,
// 4.8 kb 5.7 s, 9 kb 33.8 s — and `CodonView` runs it SYNCHRONOUSLY inside a `useMemo`. With
// nothing selected the tool fed the ENTIRE construct, guarded only by "< 3 bases", so opening a
// plasmid and pressing Codon-optimize blocked the window for half a minute. It also silently
// treated a whole plasmid as one reading frame and reported CAI/GC as if that were meaningful.
//
// The guard: ONE limit, MAX_OPTIMIZE_BASES, calibrated by measurement. The tool REFUSES above it —
// it never optimises a truncated prefix, which would be a wrong answer presented as a right one —
// and the message differs by intent: with no selection the advice is "select the CDS" (a whole
// plasmid is not a reading frame); with a selection it is "do it in parts".
import { describe, it, expect, beforeEach, vi } from 'vitest'
import { codonTool } from './codonTool'
import { MAX_OPTIMIZE_BASES } from './maxOptimizeBases'
import type { ToolContext } from '../toolTypes'

// The tool reads the CDS annotations of the editor for the reading frame (codingWindow.ts); this file is about the size guard, and the real store would pull OVE's
// stylesheet into the node run. An editor without annotations is what every case below is about.
vi.mock('../../ove/selectors', () => ({ getSeqData: () => undefined }))

const seq = (n: number) => 'ATG' + 'GCT'.repeat(Math.max(0, Math.floor((n - 6) / 3))) + 'TAA'
const ctx = (sequence: string, selection: ToolContext['selection'] = null): ToolContext => ({
  editorName: 'doc-1', sequence, circular: true, selection, docTitle: 'pDC128', openSequences: [],
})

const warnings: string[] = []
beforeEach(() => {
  warnings.length = 0
  vi.stubGlobal('window', {
    toastr: { warning: (msg: string, title: string) => warnings.push(`${title}: ${msg}`) },
  })
})

describe('codon-optimize size guard', () => {
  it('a short whole sequence still works with no selection (the ordinary CDS case)', async () => {
    const res = await codonTool.run(ctx(seq(900)))
    expect(res).not.toBeNull()
    expect(warnings).toEqual([])
  })

  it('REFUSES a whole plasmid with no selection, and says to select the CDS', async () => {
    const res = await codonTool.run(ctx(seq(9000)))
    expect(res).toBeNull() // was: 9 000 bp handed to a synchronous ~34 s computation
    expect(warnings.join(' ')).toMatch(/select the coding region/i)
  })

  it('a long SELECTION is refused above the cap, rather than run inline', async () => {
    const s = seq(9000)
    const res = await codonTool.run(ctx(s, { start: 0, end: 8000 }))
    expect(res).toBeNull()
    expect(warnings.join(' ')).toMatch(/exceeds the maximum of/i)
  })

  // Newcomer audit 2026-10-10: Ctrl+A then Codon optimization answered "Optimize the CDS in parts",
  // which sent the student off to split a plasmid. Selecting the WHOLE construct is the whole-plasmid
  // case and gets the advice that names the fix.
  it('a selection of the WHOLE construct is told to select the coding region, not to split it', async () => {
    const s = seq(9000)
    const res = await codonTool.run(ctx(s, { start: 0, end: s.length - 1 }))
    expect(res).toBeNull()
    expect(warnings.join(' ')).toMatch(/select the coding region/i)
    expect(warnings.join(' ')).not.toMatch(/in parts/i)
  })

  it('a selection just under the cap is accepted', async () => {
    const s = seq(9000)
    const res = await codonTool.run(ctx(s, { start: 0, end: MAX_OPTIMIZE_BASES - 200 }))
    expect(res).not.toBeNull()
    expect(warnings).toEqual([])
  })

  it('the cap is calibrated to keep the synchronous worst case bearable', () => {
    // Measured: 3 000 bp is ~1.0 s for a typical CDS and ~2.7 s for a tandem repeat (the
    // pathological case for repeatConstraint). 4 000 bp was 3.5 s; 9 000 bp was 33.8 s.
    expect(MAX_OPTIMIZE_BASES).toBeLessThanOrEqual(3000)
  })

  it('still rejects an empty/too-short input, and says what it actually checked', async () => {
    expect(await codonTool.run(ctx('AT'))).toBeNull()
    // A project rule: the old text said "select a coding region" over a "< 3 unambiguous bases"
    // test, which sent a diagnosis of the wrapped-selection bug below in the wrong direction.
    expect(warnings.join(' ')).not.toMatch(/coding region/i)
    expect(warnings.join(' ')).toMatch(/fewer than 3 unambiguous bases/i)
  })

  it('names the base count when a SELECTION is too short', async () => {
    const s = seq(900)
    expect(await codonTool.run(ctx(s, { start: 10, end: 11 }))).toBeNull()
    expect(warnings.join(' ')).toMatch(/2 unambiguous base\(s\).*at least 3/i)
  })

  // A project rule — the reported bug (2026-07-26): clicking an `ori` that crosses base 1 of a
  // circular plasmid gives a valid selection with start > end, and `slice(start, end + 1)` returns
  // '' for it, so the tool refused a region the user had plainly selected. Selecting the SAME
  // region by dragging worked, because a drag can never produce start > end. Both must behave alike.
  it('accepts an ORIGIN-SPANNING selection, same as the equivalent linear one', async () => {
    const s = seq(900) // 900 bp, circular
    const wrapped = await codonTool.run(ctx(s, { start: s.length - 300, end: 299 })) // 600 bp across the origin
    expect(warnings).toEqual([])
    expect(wrapped).not.toBeNull()
    const payload = wrapped!.payload as { inputSequence: string }
    expect(payload.inputSequence).toHaveLength(600)
    expect(payload.inputSequence).toBe((s.slice(s.length - 300) + s.slice(0, 300)).toUpperCase())
  })
})
