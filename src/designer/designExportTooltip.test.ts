// Designer review 29.11.2026, finding 7: the export's result was not explained (a file is written, one feature per block over N
// placeholders, and it opens). The tooltip says so; with no block the tooltip is the reason instead (B2).
import { expect, it } from 'vitest'
import fs from 'node:fs'
import path from 'node:path'
import { EXPORT_TOOLTIP } from './designFile'

it('Export GenBank says what it writes and that the file opens', () => {
  // revised 29.11.2026 (issue #219): a block that holds a sequence writes its bases, the others the placeholders
  expect(EXPORT_TOOLTIP).toBe('Writes a GenBank file with one feature per block: the sequence of a block that holds one, placeholder bases (N) proportional to block width for the others; opens the file')
  const src = fs.readFileSync(path.join(__dirname, 'DesignEditor.tsx'), 'utf8')
  expect(src).toContain('title={exportReason ?? EXPORT_TOOLTIP}')
})
