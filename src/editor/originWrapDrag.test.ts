// Issues #115 / #116 -- a drag that goes BACK behind its own anchor selected the arc across base 1
// instead of the short stretch between the two points (on 2000 bp, 1990 were selected
// statt 10").
//
// This does NOT re-implement the rule in order to test it. It lifts the functions that decide a
// drag's outcome straight out of the INSTALLED OVE bundle and runs them, so what is asserted here
// is the code that ships -- and a checkout whose node_modules never received the patch fails on the
// extraction rather than passing against a copy (the #38 stale-patch trap, and a project rule: two
// implementations where one is a port of the other are ONE measurement, not two).
//
// THE LAST TESTS ARE THE IMPORTANT ONES. The first version of this fix asked the rule at the two
// CALL SITES, which also feed the first step of a drag and every shift-click -- and that step was
// never broken. It was caught by asking whether one could still select across base 1; measured,
// an origin-spanning shift-click had gone from 20 bases to 1980. The rule now applies only while a
// drag is CONTINUING, and the guards below fail if it ever creeps back out.
import { describe, it, expect } from 'vitest'
import { readFileSync, existsSync } from 'node:fs'
import { resolve } from 'node:path'
import { normalizePositionByRangeLength, getRangeLength } from '@teselagen/range-utils'

const BUNDLE = resolve(__dirname, '../../node_modules/@teselagen/ove/index.es.js')
const LEN = 2000 // the reported example
/** What OVE passes for a CIRCULAR sequence: wrapping is permitted in principle. */
const CIRCULAR = false
/** ...and for a linear one, where a wrapping selection cannot exist at all. */
const LINEAR = true

/** A top-level function's source, from `function NAME(` to the closing brace in column 0. */
function extract(js: string, name: string): string {
  const start = js.indexOf('function ' + name + '(')
  if (start < 0) throw new Error('OVE bundle carries no ' + name + ' -- is the patch applied?')
  const end = js.indexOf('\n}\n', start)
  if (end < 0) throw new Error('could not find the end of ' + name)
  return js.slice(start, end + 2)
}

interface Range { start: number; end: number }
interface Drag {
  seqEditorNoWrapWhileDragging: (doNotWrapOrigin: boolean, sel: Range | null) => boolean
  handleSelectionEndGrabbed: (o: Record<string, unknown>) => void
  handleSelectionStartGrabbed: (o: Record<string, unknown>) => void
  handleNoSelectionLayerYet: (o: Record<string, unknown>) => void
  grabbed: () => string | undefined
}

function loadDrag(): Drag | null {
  if (!existsSync(BUNDLE)) return null
  const js = readFileSync(BUNDLE, 'utf8')
  const names = [
    'seqEditorNoWrapWhileDragging',
    'handleNoSelectionLayerYet',
    'handleSelectionEndGrabbed',
    'handleSelectionStartGrabbed',
  ]
  const bodies = names.map((n) => extract(js, n)).join('\n')
  // The handlers write two module-scope drag variables; give them somewhere to live.
  const make = new Function(
    'deps',
    'const { normalizePositionByRangeLength, getRangeLength } = deps;\n' +
      'const __name = (f) => f;\n' +
      'let selectionStartOrEndGrabbed, caretPositionOnDragStart;\n' +
      bodies +
      '\nreturn { ' + names.join(', ') + ', grabbed: () => selectionStartOrEndGrabbed };',
  ) as (deps: unknown) => Drag
  return make({ normalizePositionByRangeLength, getRangeLength })
}

const drag = loadDrag()

/** Run one drag-CONTINUATION step against the real handler and return the selection it wrote. */
function step(
  d: Drag,
  which: 'end' | 'start',
  selectionLayer: Range,
  nearestCaretPos: number,
  doNotWrapOrigin = CIRCULAR,
): Range | null {
  let out: Range | null = null
  const fn = which === 'end' ? d.handleSelectionEndGrabbed : d.handleSelectionStartGrabbed
  fn({
    caretPosition: -1,
    selectionLayer,
    nearestCaretPos,
    sequenceLength: LEN,
    doNotWrapOrigin,
    selectionLayerUpdate: (r: Range) => { out = r },
    caretPositionUpdate: () => {},
  })
  return out
}

/** The FIRST step of a drag -- and the same path a shift-click takes. */
function fromCaret(
  d: Drag,
  caretPosition: number,
  nearestCaretPos: number,
  doNotWrapOrigin = CIRCULAR,
): Range | null {
  let out: Range | null = null
  d.handleNoSelectionLayerYet({
    caretPosition,
    nearestCaretPos,
    sequenceLength: LEN,
    doNotWrapOrigin,
    selectionLayerUpdate: (r: Range) => { out = r },
  })
  return out
}

const wraps = (r: Range | null) => !!r && r.start > r.end
const bases = (r: Range | null) => (r ? getRangeLength(r, LEN) : 0)

describe('the drag rule taken out of the installed OVE bundle', () => {
  const d = drag as Drag

  it('the bundle is present and patched (the extraction IS the assertion)', () => {
    expect(drag).not.toBeNull()
  })

  it('#116 -- press at 100, drag right to 110, then back to 95: the SHORT stretch', () => {
    const first = fromCaret(d, 100, 110)
    // toMatchObject: the range also carries isFromRowView (see the scroll test below).
    expect(first).toMatchObject({ start: 100, end: 109 })
    expect(d.grabbed()).toBe('end')

    const now = step(d, 'end', first!, 95)
    expect(wraps(now)).toBe(false)
    expect(now).toMatchObject({ start: 95, end: 99 })
    expect(bases(now)).toBe(5) // not 1995
  })

  it('#115 -- drag right, then into the row ABOVE (a jump of one row back)', () => {
    const now = step(d, 'end', { start: 100, end: 109 }, 10)
    expect(wraps(now)).toBe(false)
    expect(now).toMatchObject({ start: 10, end: 99 })
  })

  it('the START handle behaves the same way in the other direction', () => {
    const now = step(d, 'start', { start: 100, end: 109 }, 130)
    expect(wraps(now)).toBe(false)
    expect(bases(now)).toBeLessThan(LEN / 2)
  })

  it('a genuine forward drag past half the plasmid still runs forward', () => {
    expect(step(d, 'end', { start: 100, end: 109 }, 1500)).toMatchObject({ start: 100, end: 1499 })
  })

  it('an ALREADY wrapping selection keeps wrapping when its handle is dragged', () => {
    // Made in the circular map or by clicking a feature across the origin: that wrap was meant.
    const sel = { start: 1990, end: 9 }
    expect(d.seqEditorNoWrapWhileDragging(CIRCULAR, sel)).toBe(false)
    const now = step(d, 'end', sel, 5)
    expect(now).toMatchObject({ start: 1990, end: 4 })
    expect(wraps(now)).toBe(true)
  })

  it('a LINEAR sequence is untouched -- it can hold no wrapping selection anyway', () => {
    expect(d.seqEditorNoWrapWhileDragging(LINEAR, { start: 100, end: 109 })).toBe(true)
    expect(d.seqEditorNoWrapWhileDragging(LINEAR, { start: 1990, end: 9 })).toBe(true)
    expect(d.seqEditorNoWrapWhileDragging(LINEAR, null)).toBe(true)
  })

  // ── the capability the first version of this fix quietly removed ───────────────────────────
  it('SELECTING ACROSS BASE 1 STILL WORKS: shift-click takes the short way round', () => {
    // Caret at 1990, shift-click at 10 on a 2000 bp plasmid: 20 bases across the origin is the
    // short arc and the obvious reading. Measured on the first version of the fix: 1980 bases.
    const sel = fromCaret(d, 1990, 10)
    expect(wraps(sel)).toBe(true)
    expect(sel).toMatchObject({ start: 1990, end: 9 })
    expect(bases(sel)).toBe(20)
  })

  it('...and the FIRST step of a drag keeps the same freedom', () => {
    expect(bases(fromCaret(d, 5, 1995))).toBeLessThan(LEN / 2) // the short arc, whichever way
  })

  it('a row-view selection is MARKED as such, or the view scrolls away from the click', () => {
    // Reported 2026-08-27: after a Shift+click selection across base 0 the view
    // jumped back to the very bottom. OVE scrolls to selectionLayer.start whenever
    // it changes, unless the range says isFromRowView. Across the origin start is the HIGH number,
    // so the view jumped to the last row. Harmless-looking for an ordinary shift-click, because
    // there the start is where you already are.
    const forward = fromCaret(d, 100, 110) as unknown as { isFromRowView?: boolean }
    const wrapping = fromCaret(d, 1990, 10) as unknown as { isFromRowView?: boolean }
    expect(forward.isFromRowView).toBe(true)
    expect(wrapping.isFromRowView).toBe(true)
  })

  it('the rule is asked in the two CONTINUATION handlers, and nowhere else', () => {
    const js = readFileSync(BUNDLE, 'utf8')
    // Exactly the two grabbed-handlers. A third would mean it had crept back onto the path that
    // handles the first drag step and the shift-click, which is how base-1 selection was lost.
    expect(js.split('const noWrap = seqEditorNoWrapWhileDragging(').length - 1).toBe(2)
    // ...and the call sites hand OVE's own answer down untouched.
    expect(js).toContain('doNotWrapOrigin: !sequenceData2.circular')
  })
})
