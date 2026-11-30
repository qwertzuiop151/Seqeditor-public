// Designer review 29.11.2026, finding 10: the edit row's Delete had a red style of its own and the "+" handles were unstyled
// buttons. Both have the app's one button look.
import { expect, it } from 'vitest'
import fs from 'node:fs'
import path from 'node:path'

it('Delete and the + handles are Blueprint buttons without a look of their own', () => {
  const src = fs.readFileSync(path.join(__dirname, 'DesignEditor.tsx'), 'utf8')
  expect(src).not.toContain('deleteBtnStyle')
  expect(src).toContain('<button type="button" className="bp3-button bp3-icon-trash" onClick={onDelete}')
  const handle = src.slice(src.indexOf('function InsertHandle('), src.indexOf('function DropGap('))
  expect(handle).toContain('className="bp3-button bp3-small"')
  expect(handle).not.toMatch(/background: 'transparent'|color: '#9fb2c8'/)
})
