// UI prototype N4 (28.11.2026), a NAMING PROPOSAL for his decision: the PowerPoint module is named after its result, so it no longer
// shares the name of the editor tab "Linear Map".
import { expect, it } from 'vitest'
import fs from 'node:fs'
import path from 'node:path'

it('the module is called "Slide map (PowerPoint)" and its window "Slide map: <construct>"', () => {
  const src = fs.readFileSync(path.join(__dirname, 'linearMapTool.tsx'), 'utf8')
  expect(src).toContain("label: 'Slide map (PowerPoint)',")
  expect(src).toContain('title: `Slide map: ${ctx.docTitle}`')
})
