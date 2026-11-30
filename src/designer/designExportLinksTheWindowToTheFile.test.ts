// Designer review 29.11.2026, B4: every export opened another window with the same title, none of them linked to the written file
// (Save in it asked again). The export now goes through the GenBank Save As, learns the path, and the window is that file's window.
import { afterEach, describe, expect, it, vi } from 'vitest'
import fs from 'node:fs'
import path from 'node:path'
import { designToGenbankSkeleton, exportDesignGenbankAs } from './designFile'
import { createEmptyDesign, renameBox, setTitle } from './designModel'

afterEach(() => vi.unstubAllGlobals())

describe('the Designer export knows the file it wrote', () => {
  const design = () => {
    const d = setTitle(createEmptyDesign(), 'pUC19-sketch')
    return renameBox(d, d.boxes[0].id, 'lacZ alpha')
  }

  it('offers <title>.gb, writes the skeleton there and returns the path with the same text', async () => {
    const saveDialog = vi.fn(async () => 'C:\\Designs\\pUC19-sketch.gb')
    const writeFile = vi.fn(async () => true)
    vi.stubGlobal('window', { toastr: { success: vi.fn(), error: vi.fn() }, seqEditorNative: { saveDialog, writeFile } })
    const d = design()
    const out = await exportDesignGenbankAs(d)
    expect(saveDialog).toHaveBeenCalledWith('pUC19-sketch.gb')
    expect(writeFile).toHaveBeenCalledWith('C:\\Designs\\pUC19-sketch.gb', designToGenbankSkeleton(d))
    expect(out).toEqual({ text: designToGenbankSkeleton(d), name: 'pUC19-sketch.gb', path: 'C:\\Designs\\pUC19-sketch.gb' })
  })

  it('a cancelled dialog exports nothing', async () => {
    const writeFile = vi.fn(async () => true)
    vi.stubGlobal('window', { toastr: { success: vi.fn(), error: vi.fn() }, seqEditorNative: { saveDialog: vi.fn(async () => null), writeFile } })
    expect(await exportDesignGenbankAs(design())).toBeNull()
    expect(writeFile).not.toHaveBeenCalled()
  })

  it('the skeleton is the app GenBank writer text: one feature per block, the block name as label', () => {
    const gb = designToGenbankSkeleton(design())
    expect(gb).toMatch(/^LOCUS/)
    expect(gb).toContain('/label="lacZ alpha"')
  })

  it('the workspace opens the export as the window of the written path and replaces an open window of that path', () => {
    const src = fs.readFileSync(path.join(__dirname, '..', 'workspace', 'Workspace.tsx'), 'utf8')
    const body = src.slice(src.indexOf('const exportAndOpenDesign = async'), src.indexOf('// FB-21: a design window (de)registers'))
    expect(body).toContain('const out = await exportDesignGenbankAs(design, prompt)')
    expect(body).toContain('const key = identityOfPath(out.path)')
    expect(body).toMatch(/if \(isDirty\(existing\)\) \{[\s\S]*await confirm\(/)
    expect(body).toContain('forceClose(existing)')
    expect(body).toContain('openInNewWindow(file, { path: out.path })')
    // and openInNewWindow takes that path as the window's identity, source and save target
    expect(src).toContain('const srcPath = opts?.path ?? sourcePathOf(file)')
    expect(src).toContain('docOpenKey.current[id] = opts?.path ? identityOfPath(opts.path) : openIdentityOf(file, opts?.sourceKey)')
  })
})
