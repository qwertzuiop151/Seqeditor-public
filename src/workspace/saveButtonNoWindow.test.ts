// UI prototype F12 (28.11.2026): Save is grey with nothing in front and says why, instead of a lingering toast after the press.
import { expect, it } from 'vitest'
import fs from 'node:fs'
import path from 'node:path'

it('Save is disabled without a focused window, and the tooltip names the reason', () => {
  const src = fs.readFileSync(path.join(__dirname, 'TopBar.tsx'), 'utf8')
  const block = src.slice(src.indexOf('bp3-icon-floppy-disk'), src.indexOf('bp3-icon-floppy-disk') + 400)
  // a window that holds nothing a file could keep (an assembly without parts) greys Save out as well, with its own reason as the title (workspace/toolDocuments.ts)
  expect(block).toContain('disabled={!props.focusedId || !!props.saveBlockedReason}')
  expect(block).toContain('No window is open.')
  expect(block).toContain('props.saveBlockedReason ??')
})
