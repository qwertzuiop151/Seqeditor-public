// How the Golden Gate module is launched, and how its window hands a product on (review layer D, finding ggt-14): it works on the plasmids of its own folders and no construct, so the module list must not
// grey it out without a construct (needsDoc false, gate none), it is no singleton (launching it again opens a window of its own: what can be saved can be open several times, issue #242), and the product the window builds opens through the
// api's own openFile with BOTH arguments (the name and the GenBank text). Nothing pinned these: a flag turned the other way, or a wrapper that dropped the second argument, changed no other test.
// The window itself is stubbed (it reaches stylesheets the node tests cannot load); what is checked is the declaration and the wiring at the seam, as src/search/librarySearchTool.test.tsx does for the library search.
import { describe, expect, it, vi } from 'vitest'
import type { ReactElement } from 'react'

vi.mock('./GoldenGateView', () => ({ default: () => null }))

import { goldenGateTool } from './goldenGateTool'
import type { ToolContext, ToolResultApi } from '../toolTypes'

describe('the Golden Gate tool as the module list reads it', () => {
  it('needs no focused construct: it can be launched with nothing open, and says what it works on', () => {
    expect(goldenGateTool.needsDoc).toBe(false)
    expect(goldenGateTool.needs).toEqual({ target: 'a folder of plasmids', gate: 'none' })
  })

  it('is no singleton: running it again opens another window, which holds its own chosen parts (it raised the one it had before issue #242)', () => {
    expect(goldenGateTool.singleton).toBeFalsy()
  })

  it('is named by the id and the window kind the workspace and the module catalogue use, and is found by what it is for', () => {
    expect(goldenGateTool.id).toBe('golden-gate')
    expect(goldenGateTool.resultKind).toBe('golden-gate')
    expect(goldenGateTool.keywords).toEqual(expect.arrayContaining(['assemble', 'greengate', 'moclo', 'overhang']))
  })

  it('runs without a document and opens its window', async () => {
    const result = await goldenGateTool.run({} as ToolContext)
    expect(result).toEqual({ title: 'Modular cloning', payload: {} }) // the module was called Golden Gate assembly until 01.12.2026
  })
})

describe('the window of the Golden Gate tool', () => {
  const render = () => {
    const openFile = vi.fn()
    const api: ToolResultApi = { openFile, openExistingFile: vi.fn(), replaceRange: vi.fn(), selectRange: vi.fn(), pickPrimerFromMap: vi.fn(), openToolResult: vi.fn() }
    const el = goldenGateTool.renderResult({}, api) as ReactElement<{ onOpenFile: (filename: string, content: string) => void }>
    return { el, openFile }
  }

  it('opens the product it builds through the api, the name and the text both', () => {
    const { el, openFile } = render()
    el.props.onOpenFile('Assembly of 4 parts.gb', 'LOCUS       Assembly of 4 parts')
    expect(openFile).toHaveBeenCalledTimes(1)
    expect(openFile).toHaveBeenCalledWith('Assembly of 4 parts.gb', 'LOCUS       Assembly of 4 parts')
  })
})
