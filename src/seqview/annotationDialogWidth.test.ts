// Drift guard for the "Edit feature" dialog's width (issue #124, 2026-08-28).
//
// The first attempt at "make it twice as wide" set a CSS class and shipped in v1.54.0 as a NO-OP,
// which is why this file exists rather than a comment. Two independent reasons the stylesheet could
// never decide it, both in OVE:
//
//   1. The dialog is registered `isDraggable: true`, so `wrapDialog` renders
//      `ResizableDraggableDialog`, which sizes an Rnd box from `this.props.width` — CSS on the inner
//      Blueprint element cannot widen the box around it.
//   2. OVE ships `.tg-bp3-dialog-resizable-draggable .bp3-dialog-container .bp3-dialog {width:100%}`
//      (specificity 0,3,0), which outranks any single class of ours (0,1,0) regardless.
//
// So the assertion is on the PROP, in the patch AND in node_modules — the #38 stale-patch case,
// where the checked-in patch is right but the installed bundle never received it, is precisely how
// a fix like this reaches an exe as a no-op a second time. The CSS half is asserted INVERTED
//: the requirement turned round, so the test did too, instead of being deleted.
import { describe, it, expect } from 'vitest'
import { readFileSync, existsSync } from 'node:fs'
import { resolve } from 'node:path'

const root = resolve(__dirname, '../..')
const BUNDLE = resolve(root, 'node_modules/@teselagen/ove/index.es.js')

/** The `width:` inside showAddOrEditAnnotationDialog's dialogProps -> 800 */
function dialogWidth(js: string): number | null {
  const start = js.indexOf('function showAddOrEditAnnotationDialog(')
  if (start < 0) return null
  // The whole dialogProps object lives within the next ~2 kB; stop before initialValues so a width
  // belonging to some other option cannot be picked up.
  const region = js.slice(start, start + 4000).split('initialValues')[0]
  const m = /^\+?\s*width:\s*(\d+)\s*,/m.exec(region)
  return m ? Number(m[1]) : null
}

describe('the annotation dialog is widened by a PROP, not by CSS', () => {
  it('the OVE fork source sets the width prop', () => {
    const patch = readFileSync(resolve(root, 'vendor/ove/index.es.js'), 'utf8')
    expect(dialogWidth(patch)).toBe(800)
  })

  it('the INSTALLED bundle carries the same width (stale-patch guard, #38)', () => {
    if (!existsSync(BUNDLE)) return // no node_modules in this checkout — nothing to contradict
    expect(dialogWidth(readFileSync(BUNDLE, 'utf8'))).toBe(800)
  })

  it('no stylesheet claims to set that width any more (#124 was exactly that claim)', () => {
    const css = readFileSync(resolve(root, 'src/index.css'), 'utf8')
    expect(/^\s*\.seqEditorWideAnnotationDialog\s*\{/m.test(css)).toBe(false)
  })

  it('and the patch does not hand the dialog that class either', () => {
    const patch = readFileSync(resolve(root, 'vendor/ove/index.es.js'), 'utf8')
    expect(patch).not.toContain('seqEditorWideAnnotationDialog')
  })
})
