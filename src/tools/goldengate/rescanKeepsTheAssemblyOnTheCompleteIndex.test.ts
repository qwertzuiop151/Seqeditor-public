// Golden Gate window: while a folder is read again the assembly stays on the index of the last complete scan. Whole-app review stage 2, gg-08: Rescan replaced the complete index by its
// growing partial one (published every 300 ms), the parts chosen but not read yet were missing from it, and a closed ring fell apart ("No parts selected.") until the scan ended.
// What the hook keeps (`completeIndex`: the last complete scan of the SAME folder set, none for a first scan) is tested with the real hook in
// ../../search/useLibraryIndex.supersededScanAndRescan.test.ts; the window cannot be mounted in the node test environment, so this is a source guard that it uses it.
import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'

const view = readFileSync(new URL('./GoldenGateView.tsx', import.meta.url), 'utf8')

describe('the Golden Gate window while a scan runs', () => {
  it('reads the index of the last complete scan where there is one, and the growing one otherwise', () => {
    expect(view).toMatch(/index: growingIndex, completeIndex, scanning/)
    expect(view).toMatch(/const index = scanning && completeIndex \? completeIndex : growingIndex/)
  })

  it('builds the records, the unreadable count and the list from that one index, never from the hook\'s growing one', () => {
    expect(view).toMatch(/const records = index\?\.records/)
    expect(view).toMatch(/index\?\.failed\.length/)
    expect(view.match(/growingIndex/g)!.length).toBe(2) // the destructuring and the choice, nowhere else
  })
})
