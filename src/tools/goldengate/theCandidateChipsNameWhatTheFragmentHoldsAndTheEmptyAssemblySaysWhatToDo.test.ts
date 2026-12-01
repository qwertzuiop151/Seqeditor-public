// UI prototype P11: the Golden Gate window said "No parts selected." in the empty assembly (a state, not an action: nothing said that a click on a row of the list adds the part), and its chips
// ("Missing: G to A", "After C", "Before A") carried only the plasmid name, the content of the fragment in a tooltip. The empty assembly says "Select a fragment to start the assembly."; a chip shows the first
// annotation names of its fragment after the plasmid. The window cannot be mounted in the node tests (it reaches the OVE store): the pure parts are run, and a source guard checks that the window uses them.
import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { CHIP_CONTENT_NAMES, chipContent } from './candidateChips'
import { noAssemblyMessage } from './assemblyState'

const view = readFileSync(new URL('./GoldenGateView.tsx', import.meta.url), 'utf8').replace(/\r\n/g, '\n')

describe('what a chip says after the plasmid', () => {
  it('the first annotation names of the fragment, joined, and nothing for a fragment that holds none', () => {
    expect(chipContent({ contains: ['monomeric derivative of DsRed', 'NOS terminator', 'ccdB'] })).toBe('monomeric derivative of DsRed, NOS terminator')
    expect(chipContent({ contains: ['UBQ10 promoter'] })).toBe('UBQ10 promoter')
    expect(chipContent({ contains: [] })).toBe('')
    expect(CHIP_CONTENT_NAMES).toBe(2)
  })

  it('the number of names is a parameter of the one function, not a copy', () => {
    expect(chipContent({ contains: ['a', 'b', 'c'] }, 1)).toBe('a')
    expect(chipContent({ contains: ['a', 'b', 'c'] }, 3)).toBe('a, b, c')
  })
})

describe('the window', () => {
  it('prints the content on the chip beside the plasmid name, truncated, and keeps the full list in the tooltip', () => {
    expect(view).toMatch(/\{chipContent\(g\.first\) && \(\s*<span style=\{\{[^}]*textOverflow: 'ellipsis'[^}]*\}\}>\{chipContent\(g\.first\)\}<\/span>/)
    expect(view).toMatch(/g\.first\.contains\.slice\(0, 6\)\.join\(', '\)/) // the tooltip keeps up to six
  })

  it('shows the empty-assembly sentence at normal contrast, as the instruction it is', () => {
    expect(noAssemblyMessage(0)).toBe('Select a fragment to start the assembly.')
    expect(view).toMatch(/\{!state && <div style=\{\{ fontSize: 13 \}\}>\{noAssemblyMessage\(selectedParts\.length\)\}<\/div>\}/)
  })

  it('the blue button of the empty window (add the folder) is still there: the shared data-link button, with the tooltip that says which folder it is', () => {
    expect(view).toMatch(/<ChooseFolderButton what="kit folder" onChoose=\{\(\) => void folderSet\.addFolder\(\)\} title="The folder with the plasmids of this system; subfolders are included" \/>/)
  })
})
