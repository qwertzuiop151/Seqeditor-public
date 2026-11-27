// A failed read or write is reported in words, never with the sentence Electron wraps round the system error (22.11.2026).
import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { errorTextOf, fileErrorText } from './fileErrorText'

const wrapped = (channel: string, system: string) => new Error(`Error invoking remote method '${channel}': Error: ${system}`)

describe('fileErrorText', () => {
  it('a file another program holds, as the save of a .sbd reports it', () => {
    const err = wrapped('save:writeBytes', "EBUSY: resource busy or locked, open 'F:\\lab\\pDC128.sbd'")
    expect(fileErrorText(err, 'write')).toBe('F:\\lab\\pDC128.sbd is held by another program.')
    expect(fileErrorText(err, 'write', 'F:\\lab\\pDC128.sbd')).toBe('F:\\lab\\pDC128.sbd is held by another program.')
  })

  it('the other known causes, for writing and for reading', () => {
    expect(fileErrorText(wrapped('save:write', "EPERM: operation not permitted, open 'F:\\a.gb'"), 'write')).toBe('No permission to write F:\\a.gb.')
    expect(fileErrorText(wrapped('save:write', "ENOSPC: no space left on device, write 'F:\\a.gb'"), 'write')).toBe('No space left on the drive of F:\\a.gb.')
    expect(fileErrorText(wrapped('save:write', "ENOENT: no such file or directory, open 'W:\\gone\\a.gb'"), 'write')).toBe('The folder of W:\\gone\\a.gb does not exist.')
    expect(fileErrorText(wrapped('quickopen:readFile', "ENOENT: no such file or directory, stat 'W:/a.xlsx'"), 'read', 'W:/a.xlsx')).toBe('The file is not at W:/a.xlsx.')
    expect(fileErrorText(new Error('EACCES: permission denied'), 'read', 'W:/a.xlsx')).toBe('No permission to read W:/a.xlsx.')
  })

  it('anything else: the system text without the wrapper, and never an empty message', () => {
    expect(fileErrorText(wrapped('save:write', 'Text is not written to a .sbd file'), 'write')).toBe('Text is not written to a .sbd file')
    expect(fileErrorText('dialog failed', 'write')).toBe('dialog failed')
    expect(fileErrorText(new Error(''), 'write')).toBe('The file could not be written.')
    expect(fileErrorText(new Error(''), 'read', 'W:/a.xlsx')).toBe('W:/a.xlsx could not be read.')
    expect(errorTextOf(wrapped('x:y', 'EBUSY: busy'))).toBe('EBUSY: busy')
  })

  it('no save path shows a raw error message any more', () => {
    for (const file of ['../workspace/Workspace.tsx', './saveGenbank.ts', './saveTextAs.ts', '../tools/linearmap/savePptxNatively.ts', '../workspace/openAndSaveOutcomes.ts']) {
      const src = readFileSync(new URL(file, import.meta.url), 'utf8')
      expect(src, file).not.toMatch(/toastr\?\.error\(\(err as Error\)\.message/)
      expect(src, file).toContain('fileErrorText(')
    }
  })
})
