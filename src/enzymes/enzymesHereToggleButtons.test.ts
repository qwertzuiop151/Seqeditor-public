// UI prototype F11 / R61 (28.11.2026): in "Enzymes cutting here" each enzyme is a toggle button (state by shape: tick + pressed form),
// the grey "Add to map" says why beside it, and it is blue only once an enzyme is selected (the one next step, a project rule).
import { expect, it } from 'vitest'
import fs from 'node:fs'
import path from 'node:path'

const src = fs.readFileSync(path.join(__dirname, 'EnzymesInSelectionDialog.tsx'), 'utf8')

it('enzymes are Blueprint toggle buttons with a tick when selected', () => {
  expect(src).toContain("className={on ? 'bp3-button bp3-small bp3-active bp3-icon-tick' : 'bp3-button bp3-small'}")
})
it('the grey Add to map has its reason beside it and turns blue only when it can act', () => {
  expect(src).toContain('Select at least one enzyme from the list.')
  expect(src).toContain("className={active.size > 0 ? 'bp3-button bp3-intent-primary' : 'bp3-button'}")
})
