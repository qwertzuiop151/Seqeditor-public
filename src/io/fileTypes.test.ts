// Issue #130: a JPEG opened as a construct — a window with seven rows of "bases" and no complaint.
// The list of formats existed, but only as a dialog FILTER, and a filter is a suggestion: its "All
// files" row, a drag-and-drop, an Explorer double-click and a name typed into the box all walk past
// it. These pin the list as a RULE, and pin what the refusal is allowed to claim.
import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'
import { SUPPORTED_EXTS, isSupportedFile, unsupportedFileMessage } from './fileTypes'

describe('isSupportedFile', () => {
  it('accepts every format the app offers, in either case', () => {
    for (const ext of SUPPORTED_EXTS) {
      expect(isSupportedFile(`pDC083${ext}`)).toBe(true)
      expect(isSupportedFile(`pDC083${ext.toUpperCase()}`)).toBe(true)
    }
  })

  it('refuses the reported case and its neighbours', () => {
    for (const name of ['photo.jpg', 'photo.jpeg', 'scan.png', 'notes.docx', 'run.xlsx', 'archive.zip'])
      expect(isSupportedFile(name)).toBe(false)
  })

  it('refuses a file with no extension — the format cannot be told, which is not the same as knowing it is wrong', () => {
    expect(isSupportedFile('pDC083')).toBe(false)
    expect(isSupportedFile('.gitignore')).toBe(false)
  })

  it('is not fooled by a supported extension appearing anywhere but the end', () => {
    expect(isSupportedFile('my.gb.backup')).toBe(false)
    expect(isSupportedFile('gb.jpg')).toBe(false)
    // ...and a real one still passes with dots in the name
    expect(isSupportedFile('pDC083.v2.final.gbk')).toBe(true)
  })
})

describe('unsupportedFileMessage', () => {
  it('names the extension that was rejected and the formats that are read', () => {
    const m = unsupportedFileMessage('photo.jpg')
    expect(m).toContain('.jpg')
    expect(m).toContain('.gb')
    expect(m).toContain('.sbd')
  })

  it('says the extension is missing rather than pretending to have read the file', () => {
    expect(unsupportedFileMessage('photo')).toContain('no file extension')
  })

  it('claims only what was tested — never that the content is not DNA', () => {
    const m = unsupportedFileMessage('photo.jpg').toLowerCase()
    for (const overclaim of ['not a sequence', 'not dna', 'invalid sequence', 'corrupt'])
      expect(m).not.toContain(overclaim)
  })
})

describe('the lists outside this module that must hold every format it opens', () => {
  // electron/main.cjs keeps its own list for an Explorer double-click / "Open with" (it cannot import
  // a TypeScript module). It had drifted: `.seqaln` was openable in the app and missing there.
  const listIn = (file: string, name: string): string[] => {
    const src = readFileSync(new URL(file, import.meta.url), 'utf8')
    const body = new RegExp(`const ${name} = \\[([^\\]]*)\\]`).exec(src)?.[1] ?? ''
    return [...body.matchAll(/'([^']+)'/g)].map((m) => m[1])
  }

  it('the main process opens every format the renderer opens', () => {
    const openable = listIn('../../electron/main.cjs', 'OPENABLE')
    expect(openable.length).toBeGreaterThan(0)
    for (const ext of SUPPORTED_EXTS) expect(openable, `OPENABLE lacks ${ext}`).toContain(ext)
  })

  it('the folder walker\'s fallback list holds every format Quick-open lists', () => {
    const fallback = listIn('../../electron/quickOpenFs.cjs', 'DEFAULT_EXTS')
    expect(fallback.length).toBeGreaterThan(0)
    for (const ext of SUPPORTED_EXTS.filter((e) => e !== '.txt')) expect(fallback, `DEFAULT_EXTS lacks ${ext}`).toContain(ext)
  })

  it('FASTQ is among them under both of its extensions', () => {
    expect(isSupportedFile('contig.fastq')).toBe(true)
    expect(isSupportedFile('reads_R1_001.FQ')).toBe(true)
  })
})

describe('the rule is asked where files enter, not only where the dialog is built', () => {
  const ws = readFileSync(new URL('../workspace/Workspace.tsx', import.meta.url), 'utf8')
  const parser = readFileSync(new URL('./parseSequenceFile.ts', import.meta.url), 'utf8')

  it('refuses in openFileAtRange, which every on-disk open goes through', () => {
    expect(ws).toMatch(/openFileAtRange[\s\S]{0,400}isSupportedFile\(file\.name\)/)
  })

  it('and again at the decode path, for the folder walkers that never touch the Workspace', () => {
    expect(parser).toMatch(/isSupportedFile\(file\.name\)/)
  })
})
