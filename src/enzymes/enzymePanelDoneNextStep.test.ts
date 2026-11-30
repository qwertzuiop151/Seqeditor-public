// UI prototype R61 (28.11.2026): in the Enzymes dialog, Done is blue once enzymes are chosen (the one next step), grey-normal before.
import { expect, it } from 'vitest'
import fs from 'node:fs'
import path from 'node:path'

it('Done turns blue with a chosen enzyme set', () => {
  const src = fs.readFileSync(path.join(__dirname, 'EnzymePanel.tsx'), 'utf8')
  expect(src).toContain("className={filter.length > 0 ? 'bp3-button bp3-intent-primary' : 'bp3-button'} onClick={onClose}")
})
