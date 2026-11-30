// UI prototype D3 (28.11.2026): with nothing selected, the status bar names the way to a selection and the right-click menu.
// Read from the source: SelectionStatusBar imports the editor slice, whose module graph drags OVE's CSS into node.
import { expect, it } from 'vitest'
import fs from 'node:fs'
import path from 'node:path'

it('names selecting, clicking a feature and the right-click menu, without a dash (#41)', () => {
  const src = fs.readFileSync(path.join(__dirname, 'SelectionStatusBar.tsx'), 'utf8')
  const hint = /export const NO_SELECTION_HINT = '([^']*)'/.exec(src)?.[1] ?? ''
  expect(hint).toMatch(/select a region/)
  expect(hint).toMatch(/click a feature/)
  expect(hint).toMatch(/right-click/)
  expect(hint).not.toMatch(/[—–]/)
  expect(src).toContain('{NO_SELECTION_HINT}')
})
