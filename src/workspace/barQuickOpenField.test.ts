// UI prototype N2 (28.11.2026): the bar's Quick-open field looks like a search field for constructs (glyph, width, wording).
import { expect, it } from 'vitest'
import fs from 'node:fs'
import path from 'node:path'

it('the bar field has the search glyph, 250 px and says what is typed into it', () => {
  const src = fs.readFileSync(path.join(__dirname, 'QuickOpen.tsx'), 'utf8')
  expect(src).toContain("'Open a construct by name…'")
  // revised with UI prototype 5: the bar field is an input group that can carry the next-step look (src/ui/nextStepField.tsx)
  expect(src).toContain("`bp3-input-group bp3-small ${nextFieldClass(isNext)}`")
  expect(src).toContain('{!hero && <span className="bp3-icon bp3-icon-search app-next-field__glyph" aria-hidden="true" />}')
  expect(src).toContain('const inputStyle: CSSProperties = { width: 250, fontSize: 13 }')
})
