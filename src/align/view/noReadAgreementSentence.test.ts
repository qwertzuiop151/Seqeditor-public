// INVERTED assertion: the per-read agreement sentence ("differs from the construct
// between …") was shown in 2.11.0 and rejected on sight as clutter: the view itself shows
// where the differences are (2026-10-10), the same ruling as #110. The alignment window must not
// print a sentence per read about where it differs; the coloured bases already show it.
import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'

const src = (f: string) => readFileSync(resolve(__dirname, f), 'utf8')

describe('no per-read agreement sentence in the alignment window', () => {
  it('the panel does not render describeAgreement', () => {
    expect(src('AlignmentPanel.tsx')).not.toMatch(/describeAgreement/)
  })
  // The rows are built in ONE place since 2026-11-03 (alignmentRows.ts, shared with the fixtures page).
  it('the host does not pass the agreement label to the panel', () => {
    expect(src('AlignmentToolView.tsx')).not.toMatch(/agreement: q\.agreement/)
    expect(src('alignmentRows.ts')).not.toMatch(/agreement: q\.agreement/)
  })
  it('the origin seam IS still passed (it draws, it does not talk)', () => {
    expect(src('alignmentRows.ts')).toMatch(/originSplitAfterBase: q\.originSplitAfterBase/)
    expect(src('AlignmentToolView.tsx')).toMatch(/readRowsOf\(/)
  })
})
