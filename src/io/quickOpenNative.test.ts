// FB-27 — directly exercises the native Quick-open path: the main-process fs helper
// (against a real temp dir) and the renderer routing (with a stubbed Electron bridge).
import { describe, it, expect, vi, afterEach } from 'vitest'
import { mkdtempSync, writeFileSync, mkdirSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
// The main-process fs glue (CommonJS, no electron import) — testable in plain Node.
import { listFolder, readFileBytes } from '../../electron/quickOpenFs.cjs'
import { isQuickOpenSupported, pickPlasmidFolder, listFolderFiles, readFolderFile, QUICKOPEN_EXTS } from './quickOpen'

describe('quickOpenFs.cjs — native fs helper', () => {
  it('lists SEQUENCE files RECURSIVELY (per-user sub-folders), as relative paths', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'qo-'))
    writeFileSync(join(dir, 'pDC128.gb'), 'x')
    writeFileSync(join(dir, 'notes.txt'), 'y') // .txt not in default exts → excluded
    mkdirSync(join(dir, 'Project A'))
    writeFileSync(join(dir, 'Project A', 'pDC300.gb'), 'z')
    mkdirSync(join(dir, 'Project A', 'old'))
    writeFileSync(join(dir, 'Project A', 'old', 'pDC001.gb'), 'w')
    // Issue #173 (inverted from "hidden dirs skipped"): a dot-named DATA folder is walked (the lab's
    // GreenGate kit sits in ".sbd files"); a tool's own dot-folder and a dotfile are still skipped.
    mkdirSync(join(dir, '.sbd files'))
    writeFileSync(join(dir, '.sbd files', 'pGGA001.sbd'), 's')
    mkdirSync(join(dir, '.git'))
    writeFileSync(join(dir, '.git', 'tool.gb'), 's')
    writeFileSync(join(dir, '._pDC128.gb'), 's')
    const scan = await listFolder(dir)
    expect(scan.files.sort()).toEqual([
      '.sbd files/pGGA001.sbd',
      'Project A/old/pDC001.gb',
      'Project A/pDC300.gb',
      'pDC128.gb',
    ]) // non-sequence files (notes.txt) filtered out
    // A small temp dir is nowhere near any cap, so the walk MUST report itself complete —
    // this is what lets the UI distinguish "empty folder" from "gave up early".
    expect(scan.truncated).toBe(false)
    expect(scan.reason).toBeNull()
  })

  it('filters to the extensions passed by the renderer (QUICKOPEN_EXTS)', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'qo-'))
    writeFileSync(join(dir, 'pDC1.sbd'), 'x')
    writeFileSync(join(dir, 'pDC2.gb'), 'x')
    writeFileSync(join(dir, 'library.dll'), 'x')
    // Only .sbd requested → the .gb and junk .dll are both excluded
    expect((await listFolder(dir, ['.sbd'])).files.sort()).toEqual(['pDC1.sbd'])
  })

  it('skips Windows system + recycle-bin clutter at a drive root', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'qo-'))
    writeFileSync(join(dir, 'pDC128.gb'), 'x')
    // $RECYCLE.BIN with a $I metadata blob that carries a real-looking extension
    mkdirSync(join(dir, '$RECYCLE.BIN'))
    writeFileSync(join(dir, '$RECYCLE.BIN', '$I10SOJ4.gbk'), 'junk')
    mkdirSync(join(dir, 'System Volume Information'))
    writeFileSync(join(dir, 'System Volume Information', 'tracking.log'), 'junk')
    writeFileSync(join(dir, '$deleted.sbd'), 'junk')
    expect((await listFolder(dir)).files.sort()).toEqual(['pDC128.gb'])
  })

  // 1b — the walk must SAY when it gave up. A short list that claims to be complete is the bug:
  // quick-open then just doesn't offer the construct and library search reports "no hits", with
  // nothing to tell the user that files were never looked at. Depth is the one cap reachable in a
  // test without touching wall-clock or writing 20 000 files.
  it('reports truncation (and its reason) when a cap stops the walk', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'qo-'))
    writeFileSync(join(dir, 'shallow.gb'), 'x')
    // The depth limit is 32 → bury a construct at depth 35, deeper than the walker will go.
    let deep = dir
    for (let i = 0; i < 35; i++) {
      deep = join(deep, `lvl${i}`)
      mkdirSync(deep)
    }
    writeFileSync(join(deep, 'buried.gb'), 'x')

    const scan = await listFolder(dir)
    expect(scan.files).toEqual(['shallow.gb']) // the buried one was NOT reached
    expect(scan.truncated).toBe(true)
    expect(scan.reason).toBe('depth')

  })

  // REVISED 22.11.2026. The walk used to stop at depth 12 and only "Scan fully" (depth 32) reached a construct buried at
  // depth 15. There is one walk now, with the wide limits: the construct at depth 15 is found by the walk itself.
  it('a construct fifteen folders deep is found by the walk itself: there is no quick scan to cut it short', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'qo-'))
    writeFileSync(join(dir, 'shallow.gb'), 'x')
    let deep = dir
    for (let i = 0; i < 15; i++) {
      deep = join(deep, `lvl${i}`)
      mkdirSync(deep)
    }
    writeFileSync(join(deep, 'buried.gb'), 'x')
    const scan = await listFolder(dir)
    expect(scan.files.sort()).toEqual(['lvl0/lvl1/lvl2/lvl3/lvl4/lvl5/lvl6/lvl7/lvl8/lvl9/lvl10/lvl11/lvl12/lvl13/lvl14/buried.gb', 'shallow.gb'].sort())
    expect(scan.truncated).toBe(false)
    // a third argument (the old `{ full: true }`) changes nothing
    expect((await (listFolder as unknown as (d: string, e: undefined, o: unknown) => Promise<typeof scan>)(dir, undefined, { full: true })).files.sort()).toEqual(scan.files.sort())
  })

  it('reads a file by name as exact bytes', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'qo-'))
    writeFileSync(join(dir, 'seq.gb'), 'HELLO')
    const { name, data } = await readFileBytes(dir, 'seq.gb')
    expect(name).toBe('seq.gb')
    expect(new TextDecoder().decode(new Uint8Array(data))).toBe('HELLO')
  })

  it('reads a file inside a sub-folder by its relative path (name = leaf only)', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'qo-'))
    mkdirSync(join(dir, 'sub'))
    writeFileSync(join(dir, 'sub', 'deep.gb'), 'DEEP')
    const { name, data } = await readFileBytes(dir, 'sub/deep.gb')
    expect(name).toBe('deep.gb') // window title uses the leaf, not the sub-path
    expect(new TextDecoder().decode(new Uint8Array(data))).toBe('DEEP')
  })

  it('rejects path traversal OUTSIDE the folder', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'qo-'))
    writeFileSync(join(dir, 'ok.gb'), 'z')
    await expect(readFileBytes(dir, '../../secret')).rejects.toBeTruthy()
    await expect(readFileBytes(dir, 'sub/../../escape')).rejects.toBeTruthy()
  })
})

describe('quickOpen — Electron native routing', () => {
  afterEach(() => vi.unstubAllGlobals())

  it('routes pick/list/read through the Electron bridge when present', async () => {
    const bridge = {
      pickFolder: vi.fn(async () => 'Z:\\lab\\Plasmide'),
      listFolder: vi.fn(async () => ({ files: ['pDC128.gb', 'pDC129.gb'], truncated: false, reason: null })),
      readFile: vi.fn(async () => ({ name: 'pDC128.gb', data: new TextEncoder().encode('SEQ').buffer })),
    }
    vi.stubGlobal('window', { seqEditorNative: bridge })

    expect(isQuickOpenSupported()).toBe(true)

    const folder = await pickPlasmidFolder()
    expect(folder).not.toBeNull()
    expect(folder!.name).toBe('Plasmide') // display name = last path segment
    expect(bridge.pickFolder).toHaveBeenCalledTimes(1)

    expect((await listFolderFiles(folder!)).files).toEqual(['pDC128.gb', 'pDC129.gb'])
    // passes the path AND the allowed extensions (QUICKOPEN_EXTS) so the main-process walker filters
    expect(bridge.listFolder).toHaveBeenCalledWith('Z:\\lab\\Plasmide', QUICKOPEN_EXTS) // no third argument: there is one kind of scan (22.11.2026)

    const file = await readFolderFile(folder!, 'pDC128.gb')
    expect(file.name).toBe('pDC128.gb')
    expect(await file.text()).toBe('SEQ')
    expect(bridge.readFile).toHaveBeenCalledWith('Z:\\lab\\Plasmide', 'pDC128.gb')
  })
})
