// UI prototype F10 / R61 (28.11.2026): Export GenBank is a real button, blue once a block exists (the one next step, a project rule).
import { expect, it } from 'vitest'
import fs from 'node:fs'
import path from 'node:path'

// Revised 29.11.2026 (Designer review, finding 5): blue only when there is something to export AND the design is past the fresh state,
// where Add block holds the blue; never both at once. Revised again 29.11.2026 (issue #219): once EVERY block holds a sequence, the next step is the
// hand-over to Custom cloning, which takes the blue (one blue button), so Export GenBank gives it up.
it('Export GenBank: a Blueprint button, blue once the design is past its untouched first block and while a block is still without sequence', () => {
  const src = fs.readFileSync(path.join(__dirname, 'DesignEditor.tsx'), 'utf8')
  expect(src).toContain("bp3-button bp3-small bp3-icon-export${exportReason === null && !fresh && !allFilled ? ' bp3-intent-primary' : ''}")
  expect(src).toContain("bp3-button bp3-small bp3-icon-send-to${allFilled ? ' bp3-intent-primary' : ''}")
  expect(src).toContain("bp3-button bp3-icon-add${fresh ? ' bp3-intent-primary' : ''}")
  expect(src).not.toContain('exportBtnStyle')
})
