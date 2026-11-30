// UI prototype F14 (28.11.2026): no green button in the enzyme dialogs; "New enzyme" has the normal look, "Add enzyme" is the blue next step.
import { expect, it } from 'vitest'
import fs from 'node:fs'
import path from 'node:path'

it('the enzyme dialogs carry no intent-success', () => {
  for (const f of ['EnzymePanel.tsx', 'NewEnzymeDialog.tsx']) expect(fs.readFileSync(path.join(__dirname, f), 'utf8')).not.toContain('bp3-intent-success')
})
