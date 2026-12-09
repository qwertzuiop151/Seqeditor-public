// UI prototype R61, Golden Gate: of the buttons of the window only the ONE next required step is blue, and the blue moves with the state:
//   no folder ............................ Add kit folder…  (the folder of this window is a set of its own, not the plasmid folder: his word, 30.11.2026)
//   folder, no part, or parts without a closed ring ... none (the step is a click on a row of the list or on a chip, which are not buttons of the main action)
//   ring closed .......................... Open product
// Before, Open product was blue always (a faded blue while the ring was open, with its reason in a tooltip). The window cannot be mounted in the node tests (it reaches the OVE store): a source guard, and the
// pure rule that decides whether the product can be opened.
import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { productUnavailableReason } from './assemblyState'

const view = readFileSync(new URL('./GoldenGateView.tsx', import.meta.url), 'utf8').replace(/\r\n/g, '\n')

describe('the blue of the Golden Gate window', () => {
  it('the folder button is the blue of the empty window: the one shared folder data-link button, worded "Add kit folder…" because the folder of this window is not the plasmid folder', () => {
    expect(view).toMatch(/\{folderSet\.restored && folderSet\.folders\.length === 0 && \(\s*<div>\s*(\{\/\*[^]*?\*\/\}\s*)?<ChooseFolderButton what="kit folder" onChoose=\{\(\) => void folderSet\.addFolder\(\)\}/)
    expect(view).not.toContain('Choose plasmid folder')
    expect(view).not.toMatch(/Add plasmid folder/)
  })

  it('Open product is blue exactly when it can act: the same condition as its disabled state', () => {
    expect(view).toMatch(/className=\{opensAMap\(stepButton\(productOk\)\)\}( data-tour="[a-z-]+")? disabled=\{!productOk\}/) // the blue and the sign that it opens a map (opensAMap.ts)
    expect(view).not.toMatch(/bp3-intent-primary/) // no literal blue left: every blue of the window comes from stepButton
  })

  it('the buttons of the parts and the chips are ordinary, so the blue is never on two things at once', () => {
    expect(view).toMatch(/className="bp3-button bp3-small"\s+title=\{\[g\.members\.length > 1/) // the candidate chips
    expect(view.match(/stepButton\(/g)?.length).toBe(1) // Open product; the folder button is the shared data-link button
  })

  it('the reason the product is not available is still said (the title of the disabled button), and is null once a ring without a site is closed', () => {
    expect(productUnavailableReason(null, 'BsaI')).toBe('Requires a closed ring.')
    expect(productUnavailableReason({ sites: 2 }, 'BsaI')).toBe('The ring still carries BsaI sites.')
    expect(productUnavailableReason({ sites: 0 }, 'BsaI')).toBeNull()
  })
})
