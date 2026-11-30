// A folder that was added is scanned whole: there is no quick scan and no "Scan fully" button (22.11.2026). The quick scan stopped
// after 8 s or 20 000 files, which on the institute share was the normal outcome, so the button was a step every scan needed.
import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { describe, expect, it } from 'vitest'

const read = (rel: string) => readFileSync(new URL(rel, import.meta.url), 'utf8')

describe('one folder scan', () => {
  it('the notice offers no button, and no window passes a full-scan handler', () => {
    const bar = read('./FolderBar.tsx')
    const notice = bar.slice(bar.indexOf('export function ScanNotice'), bar.indexOf('/** Stable-ish chip key'))
    expect(notice).not.toMatch(/<button/)
    expect(notice).toContain('scanNoticeText(scan)')
    for (const file of ['./QuickOpen.tsx', '../search/LibrarySearchView.tsx', '../search/useLibraryIndex.ts', '../tools/digest/FolderPlasmidSearch.tsx']) {
      expect(read(file), file).not.toMatch(/scanFully|onScanFully/)
    }
  })

  it('the walk has one set of limits, the wide ones, in the main process and in the window', () => {
    const fsGlue = read('../../electron/quickOpenFs.cjs')
    expect(fsGlue).toMatch(/const LIMITS = \{ entries: 500000, depth: 32, dirs: 2000000, ms: 600000 \}/)
    expect(fsGlue).not.toMatch(/const FULL_LIMITS/)
    expect(fsGlue).not.toMatch(/opts\.full/)
    const web = read('../io/quickOpen.ts')
    expect(web).toMatch(/const WEB_LIMITS = \{ entries: 500000, depth: 32, dirs: 2000000, ms: 600000 \}/)
    expect(web).not.toMatch(/WEB_FULL_LIMITS|opts\?\.full/)
    // the bridge hands no scan MODE on; its third argument (UI prototype c, 28.11.2026) is only the id under which the walk reports progress
    expect(read('../../electron/preload.cjs')).toMatch(/listFolder: \(dir, exts, scanId\) => ipcRenderer\.invoke\('quickopen:listFolder', dir, exts, scanId\)/)
    expect(read('../../electron/main.cjs')).toMatch(/listFolder\(dir, exts, scanId \?/)
    expect(typeof createRequire(import.meta.url)('../../electron/quickOpenFs.cjs').listFolder).toBe('function')
  })
})
