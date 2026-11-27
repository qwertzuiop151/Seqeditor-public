// The Silent mutations window writes only over the bases it made its proposals from, and offers Apply once (review findings cs1-01 / cs2-04 and cs1-04 / cs2-03, whole-app review stage 2).
// A second Apply in the same window rebuilt its stretch from the snapshot taken when the window opened and put a site back that the first Apply had removed; the view cannot be imported in the
// node run (OVE's stylesheet), so the wiring is pinned on its source. The behaviour of the write itself is tested where it lives: tools/replaceRangeRules.test.ts (the stale check, the
// primers) and joinedCdsReadAsExons.test.ts (the stretch). The verifier script of the finding runs the real view against a stand-in of the Workspace.
import { describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'

const src = readFileSync(new URL('./SilentMutationsView.tsx', import.meta.url), 'utf8')

describe('Apply in the Silent mutations window', () => {
  it('hands replaceRange the bases the stretch was made from, so a construct that changed since is refused', () => {
    expect(src).toMatch(/stretchForCodingEdits\(payload\.sequence, frame, list\.flatMap\(\(p\) => p\.edits\)\)/)
    expect(src).toMatch(/expected: stretch\.expected/)
  })

  it('is off once a change has gone in (the proposals describe the sequence before it), and says why', () => {
    expect(src).toContain('disabled={!selectedProposals.length || !stillSilent || applied}')
    expect(src).toContain('disabled={!rows.length || !stillSilent || applied}')
    expect(src.match(/title=\{applied \? STALE_AFTER_APPLY : undefined\}/g)?.length).toBe(2)
    expect(src).toMatch(/const STALE_AFTER_APPLY = 'Proposals refer to the sequence before the applied changes\. Reopen the module to update\.'/)
  })

  it('counts a change as gone in only when replaceRange says so: a Cancel or a refusal leaves Apply on', () => {
    expect(src).toMatch(/if \(changed !== false\) setApplied\(true\)/)
    expect(src).not.toMatch(/\n\s+setApplied\(true\)\n\s+\}\n/) // not set unconditionally after the call, as it was
  })

  it('drops a site that runs from one exon into the next, and searches nothing when the selection holds no coding base', () => {
    expect(src).toMatch(/if \(!isContiguousInConstruct\(frame, payload\.seqLen, p\.siteStart, p\.siteEnd\)\) continue/)
    expect(src).toMatch(/selectionWindowInFrame\(frame, payload\.selection, payload\.seqLen\) \?\? NO_CODING_BASE_SELECTED/)
  })
})
