// UI prototype P12: the right-click entry "Find PCR primers…" carried the name of a module that no longer exists under that name; the PCR module also designs new primers, and the old label never
// said so. The entry is "PCR primers for this region…" now, in the menu of a selection and in the menus of a feature and a part, from ONE constant (it stood as a literal in two places).
// A source guard: DocPane reaches the OVE store, whose css the node tests cannot load.
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { PCR_PRIMERS_MENU_LABEL } from './topBarEvents'

const pane = readFileSync(join(__dirname, 'DocPane.tsx'), 'utf8').replace(/\r\n/g, '\n')

describe('the right-click entry that opens the PCR module on a range', () => {
  it('is named for what it gives', () => {
    expect(PCR_PRIMERS_MENU_LABEL).toBe('PCR primers for this region…')
  })

  it('stands in the menu of a selection and in the menus of a feature and a part, all from the one constant', () => {
    expect(pane.match(/text: PCR_PRIMERS_MENU_LABEL, onClick: \(\) => findPrimersFor\(\{ start, end \}\)/g)?.length).toBe(2) // withRegionPrimersItem (feature, part) and the selection menu
    expect(pane).not.toMatch(/'Find PCR primers…'/) // the retired module name is no label any more
  })

  it('the three-dot rule of the labels: the entry opens a window, so it ends in an ellipsis (as "Enzymes cutting here…" does)', () => {
    expect(PCR_PRIMERS_MENU_LABEL.endsWith('…')).toBe(true)
  })
})
