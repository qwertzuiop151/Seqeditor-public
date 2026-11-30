// Issue #219 (29.11.2026, his wish: add a feature or another result directly from the result list of Search library to Custom cloning and to a Designer block). A result row names a stretch of a
// file of the picked folders; the part is made from the FILE (read when the row is used) by the one function every part is made by, and placed by the one pair of functions every part is placed by
//: the same part as the same stretch taken from an open window, in the list of Custom cloning, in the block that waits, or in the block the user chose.
// The record is a small GenBank text written below; every expectation is worked out by hand from it, and the hits come from the real search (`searchLibrary`), as the rows do.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('../io/quickOpen', () => ({ readFolderFile: vi.fn() }))

import { readFolderFile } from '../io/quickOpen'
import { memoryStorage } from '../enzymes/localStorageMock'
import { parseSequenceFile } from '../io/parseSequenceFile'
import { cancelWaiting, registerDesignTarget, resetDesignTargetsForTest, waitForSequence } from '../designer/designBlockTargets'
import { fillBox, makeBox } from '../designer/designModel'
import type { Design } from '../designer/designTypes'
import { ASSEMBLY_PARTS_CHANGED_EVENT, OPEN_CUSTOM_CLONING_EVENT, getAssemblyParts, resetAssemblyPartsCache } from '../tools/cloning/assemblyParts'
import { partOfSequenceData } from '../tools/cloning/addToAssembly'
import { addHitToAssembly, addHitToBlock, partOfLibraryHit, rangeOfHit, STALE_HIT_MESSAGE } from './addLibraryHitToCloning'
import { flattenHits, searchLibrary, toSearchRecord, type FlatHit, type SearchMode, type SearchRecord } from './librarySearch'
import type { QuickOpenFolder } from '../io/quickOpen'

// 60 bases in six blocks of ten, so that every stretch below can be read off by hand:
//   1-10 ATGAAACCCG   11-20 GGTTTAAACC   21-30 CGGGTTTAAA   31-40 CCCGGGATAT   41-50 CGCGTATATG   51-60 CATGCATGCA
const SEQUENCE = 'ATGAAACCCGGGTTTAAACCCGGGTTTAAACCCGGGATATCGCGTATATGCATGCATGCA'
const GENBANK = [
  `LOCUS       pTest                     ${SEQUENCE.length} bp    DNA     circular SYN 01-JAN-2026`,
  'FEATURES             Location/Qualifiers',
  '     promoter        11..30',
  '                     /label="P1"',
  '                     /note="upstream element"',
  '     CDS             complement(41..52)',
  '                     /label="rev gene"',
  '     primer_bind     5..14',
  '                     /label="oligoX"',
  'ORIGIN',
  `        1 ${SEQUENCE.toLowerCase().match(/.{1,10}/g)!.join(' ')}`,
  '//',
].join('\n')

const FOLDER = { name: 'Lab' } as unknown as QuickOpenFolder
const fileOf = (text: string) => new File([text], 'pTest.gb')

async function recordOf(text = GENBANK): Promise<SearchRecord> {
  return toSearchRecord(await parseSequenceFile(fileOf(text)), { folderIdx: 0, folderName: 'Lab', rel: 'parts/pTest.gb', displayName: 'pTest.gb' })
}
/** The row the real search puts first for a query. */
async function firstRow(mode: SearchMode, text: string, record?: SearchRecord): Promise<FlatHit> {
  const rec = record ?? (await recordOf())
  const rows = flattenHits(searchLibrary([rec], { mode, text }))
  expect(rows.length, `${mode} ${text}`).toBeGreaterThan(0)
  return rows[0]
}

describe('the range of a row', () => {
  it('is 0-based inclusive (the rows are 1-based) and named after the feature in a feature search only', () => {
    expect(rangeOfHit({ start: 11, end: 30, label: 'P1' }, 'feature')).toEqual({ start: 10, end: 29, name: 'P1' })
    expect(rangeOfHit({ start: 31, end: 40, label: 'CCCGGGATAT' }, 'sequence')).toEqual({ start: 30, end: 39, name: undefined })
    expect(rangeOfHit({ start: 3, end: 6, label: 'MKV' }, 'protein').name).toBeUndefined()
  })

  it('keeps an origin-spanning row as a range across the origin (end before start)', () => {
    expect(rangeOfHit({ start: 57, end: 3, label: 'x' }, 'feature')).toEqual({ start: 56, end: 2, name: 'x' })
  })
})

describe('the part a result row gives', () => {
  beforeEach(() => vi.mocked(readFolderFile).mockImplementation(async () => fileOf(GENBANK)))
  afterEach(() => vi.mocked(readFolderFile).mockReset())

  it('a feature row: the feature is the part, named after it; its source is the file and the stretch; the whole file is the PCR template, starting where the part starts', async () => {
    const row = await firstRow('feature', 'P1')
    expect([row.start, row.end, row.label]).toEqual([11, 30, 'P1'])
    const taken = (await partOfLibraryHit(FOLDER, row, 'feature'))!
    // bases 11-30 are 11-20 and 21-30
    expect(taken.input.sequence).toBe('GGTTTAAACC' + 'CGGGTTTAAA')
    expect(taken.input.name).toBe('P1')
    expect(taken.feature).toBe('P1')
    expect(taken.input.source).toBe('pTest.gb: 11-30')
    expect(taken.input.template).toMatchObject({ sequence: SEQUENCE, start: 10 })
    expect(taken.input.template?.sequence).toHaveLength(60)
    // the feature P1 stands over the whole part; the primer 5-14 is cut by the left edge and falls away; the cds 41-52 lies outside
    expect(taken.input.annotations?.map((a) => [a.name, a.type, a.start, a.end, a.strand])).toEqual([['P1', 'promoter', 0, 19, 1]])
    expect(taken.input.annotations?.[0].qualifiers).toMatchObject({ note: ['upstream element'] })
  })

  it('a feature on the reverse strand: the bases are the forward strand of the stretch, the annotation keeps its strand', async () => {
    const row = await firstRow('feature', 'rev gene')
    expect([row.start, row.end, row.forward]).toEqual([41, 52, false])
    const taken = (await partOfLibraryHit(FOLDER, row, 'feature'))!
    // bases 41-52: 41-50 CGCGTATATG, 51-52 CA
    expect(taken.input.sequence).toBe('CGCGTATATG' + 'CA')
    expect(taken.input.name).toBe('rev gene')
    expect(taken.input.annotations?.map((a) => [a.name, a.start, a.end, a.strand])).toEqual([['rev gene', 0, 11, -1]])
  })

  it('a row of a sequence search names no feature: the part is named after the file and the stretch, and carries the annotations that lie inside it', async () => {
    const row = await firstRow('sequence', 'CCCGGGATAT')
    expect([row.start, row.end]).toEqual([31, 40])
    const taken = (await partOfLibraryHit(FOLDER, row, 'sequence'))!
    expect(taken.input.sequence).toBe('CCCGGGATAT')
    expect(taken.input.name).toBe('pTest.gb 31-40')
    expect(taken.feature).toBeUndefined()
    expect(taken.input.annotations).toEqual([]) // nothing of the file's annotations lies in 31-40 as a whole
  })

  it('the part is the one `partOfSequenceData` makes of the record of the file: nothing is made in a second way (the same input, field for field)', async () => {
    const row = await firstRow('feature', 'P1')
    const viaRow = (await partOfLibraryHit(FOLDER, row, 'feature'))!
    const direct = partOfSequenceData(await parseSequenceFile(fileOf(GENBANK)), 'pTest.gb', { start: 10, end: 29, name: 'P1' })!
    expect(viaRow).toEqual(direct)
  })

  it('a row that spans the origin gives the stretch across it: the end of the file, then its start', async () => {
    // positions 57-60 are TGCA (51-60 is CATGCATGCA: C51 A52 T53 G54 C55 A56 T57 G58 C59 A60), positions 1-3 are ATG
    const record = await recordOf()
    const row: FlatHit = { start: 57, end: 3, forward: true, label: 'across the origin', detail: 'misc_feature', record }
    const taken = (await partOfLibraryHit(FOLDER, row, 'feature'))!
    expect(taken.input.sequence).toBe('TGCA' + 'ATG')
    expect(taken.input.source).toBe('pTest.gb: 57-3')
  })

  it('nothing is made where the file no longer holds at the row what the index holds there (a file edited since the scan), and nothing is said about the bases', async () => {
    const record = await recordOf()
    const edited = GENBANK.replace('ggtttaaacc', 'ggtttaaaca') // base 20 changed in the file; the index still has the old record
    vi.mocked(readFolderFile).mockImplementation(async () => fileOf(edited))
    const row = await firstRow('feature', 'P1', record)
    expect(await partOfLibraryHit(FOLDER, row, 'feature')).toBeNull()
    // an edit outside the stretch does not matter: the stretch is what is compared
    vi.mocked(readFolderFile).mockImplementation(async () => fileOf(GENBANK.replace('catgcatgca', 'catgcatgcc')))
    expect(await partOfLibraryHit(FOLDER, row, 'feature')).not.toBeNull()
    expect(STALE_HIT_MESSAGE).toBe('The file has changed since the folders were scanned. Rescan to update the results.')
  })
})

describe('what happens to the part', () => {
  const store = new Map<string, string>()
  let events: string[]
  let messages: { kind: string; text: string; title: string }[]
  beforeEach(() => {
    store.clear()
    events = []
    messages = []
    vi.stubGlobal('localStorage', memoryStorage(store))
    const say = (kind: string) => (text: string, title: string) => void messages.push({ kind, text, title })
    vi.stubGlobal('window', { dispatchEvent: (e: Event) => void events.push(e.type), toastr: { success: say('success'), warning: say('warning'), error: say('error') } })
    resetAssemblyPartsCache()
    resetDesignTargetsForTest()
    vi.mocked(readFolderFile).mockImplementation(async () => fileOf(GENBANK))
  })
  afterEach(() => {
    vi.unstubAllGlobals()
    vi.mocked(readFolderFile).mockReset()
  })

  /** A fake design window (the real one is DesignEditor's): the design it holds. */
  function openDesign(title: string, names: string[]) {
    let design: Design = { designVersion: 1, title, boxes: names.map((n, i) => makeBox({ id: `${title}-${i}`, name: n })) }
    const reg = registerDesignTarget({
      design: () => design,
      fill: (id, part) => {
        const next = fillBox(design, id, part)
        if (next === design) return false
        design = next
        return true
      },
    })
    return { ...reg, get design() { return design } }
  }

  it('"Add to Custom cloning" appends the part to the list of Custom cloning and asks for its window; the message says which part and how many', async () => {
    await addHitToAssembly([FOLDER], await firstRow('feature', 'P1'), 'feature')
    const parts = getAssemblyParts()
    expect(parts.map((p) => [p.name, p.sequence, p.source])).toEqual([['P1', 'GGTTTAAACCCGGGTTTAAA', 'pTest.gb: 11-30']])
    // the list says it changed, then the window is asked for (opened, or raised where it is open)
    expect(events).toEqual([ASSEMBLY_PARTS_CHANGED_EVENT, OPEN_CUSTOM_CLONING_EVENT])
    expect(messages).toEqual([{ kind: 'success', text: 'P1 (20 bp) added to Custom cloning: 1 part.', title: 'Custom cloning' }])
    await addHitToAssembly([FOLDER], await firstRow('feature', 'rev gene'), 'feature')
    expect(getAssemblyParts().map((p) => p.name)).toEqual(['P1', 'rev gene'])
    expect(messages[1].text).toBe('rev gene (12 bp) added to Custom cloning: 2 parts.')
  })

  it('while a block waits for a sequence the same entry fills that block, and the list is left as it is', async () => {
    const w = openDesign('plan', ['Promoter', 'CDS'])
    waitForSequence(w.key, 'plan-0')
    await addHitToAssembly([FOLDER], await firstRow('feature', 'P1'), 'feature')
    expect(getAssemblyParts()).toEqual([])
    expect(events).toEqual([])
    expect(w.design.boxes[0].part?.sequence).toBe('GGTTTAAACCCGGGTTTAAA')
    expect(messages).toEqual([{ kind: 'success', text: '20 bp added to block "Promoter" of "plan".', title: 'Designer' }])
    cancelWaiting()
  })

  it('"Add to Designer block" fills the block that was chosen and leaves the list of Custom cloning alone; the part keeps its annotations and the construct it was cut from', async () => {
    const w = openDesign('plan', ['Promoter', 'CDS'])
    await addHitToBlock([FOLDER], await firstRow('feature', 'rev gene'), 'feature', w.key, 'plan-1')
    expect(getAssemblyParts()).toEqual([])
    const part = w.design.boxes[1].part!
    expect(part.sequence).toBe('CGCGTATATGCA')
    expect(part.template?.sequence).toBe(SEQUENCE)
    expect(part.annotations?.map((a) => [a.name, a.start, a.end, a.strand])).toEqual([['rev gene', 0, 11, -1]])
    expect(messages).toEqual([{ kind: 'success', text: '12 bp added to block "CDS" of "plan".', title: 'Designer' }])
  })

  it('a block that is no longer in the design is said so, and nothing is filled', async () => {
    const w = openDesign('plan', ['Promoter'])
    await addHitToBlock([FOLDER], await firstRow('feature', 'P1'), 'feature', w.key, 'gone')
    expect(messages).toEqual([{ kind: 'warning', text: 'The block is no longer in the design.', title: 'Designer' }])
  })

  it('a file that cannot be read says so with the reason, and nothing is added', async () => {
    const row = await firstRow('feature', 'P1')
    vi.mocked(readFolderFile).mockRejectedValue(new Error('EPERM: operation not permitted'))
    await addHitToAssembly([FOLDER], row, 'feature')
    expect(getAssemblyParts()).toEqual([])
    expect(messages.map((m) => [m.kind, m.title])).toEqual([['error', 'Could not read file']])
    expect(events).toEqual([])
  })

  it('a folder that is no longer in the list is said so, and nothing is read', async () => {
    const row = await firstRow('feature', 'P1')
    await addHitToAssembly([], row, 'feature')
    expect(vi.mocked(readFolderFile)).not.toHaveBeenCalled()
    expect(messages).toEqual([{ kind: 'warning', text: 'The folder of this result is no longer in the list.', title: 'Search library' }])
  })

  it('a row of a file that changed since the scan adds nothing and says so', async () => {
    const row = await firstRow('feature', 'P1')
    vi.mocked(readFolderFile).mockImplementation(async () => fileOf(GENBANK.replace('ggtttaaacc', 'ggtttaaaca')))
    await addHitToAssembly([FOLDER], row, 'feature')
    expect(getAssemblyParts()).toEqual([])
    expect(messages).toEqual([{ kind: 'warning', text: STALE_HIT_MESSAGE, title: 'Search library' }])
    expect(events).toEqual([])
  })
})
