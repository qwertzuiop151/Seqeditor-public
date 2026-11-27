// The Save-As suggestion must be the name the USER sees, not the GenBank LOCUS.
//
// Measured 2026-08-03 over a 188-file corpus: in 153 of them the LOCUS name is NOT the file
// name, and it is heavily duplicated — 67 files call themselves `plasmid`, 17 `sequence-415144-`.
// Save As read `sequenceData.name` (the LOCUS), so after saving one construct the next one was
// offered under the SAME name, which is what "it suggests the last saved file" was. The native
// dialog was ruled out first: driven directly, the Windows dialog pre-fills exactly the string
// Electron passes and remembers nothing (dev/harness note in BACKLOG.md).
import { describe, it, expect } from 'vitest'
import { suggestedFileName } from './saveGenbank'

describe('suggestedFileName', () => {
  const seq = { name: 'sequence-415144-', sequence: 'ACGT' }

  it('uses the window name, not the LOCUS', () => {
    expect(suggestedFileName(seq, 'pDC083')).toBe('pDC083.gb')
  })

  it('does not double the extension when the window name already has one', () => {
    expect(suggestedFileName(seq, 'pDC083.gb')).toBe('pDC083.gb')
    expect(suggestedFileName(seq, 'pDC083.gbk')).toBe('pDC083.gbk')
  })

  // Seen in the packaged build 22.11.2026: a `.sbd` window whose save the `.sbd` writer refused was
  // offered "pDC128.sbd.gb" in the GenBank dialog.
  it('replaces a .sbd extension of the window name instead of appending to it', () => {
    expect(suggestedFileName(seq, 'pDC128.sbd')).toBe('pDC128.gb')
    expect(suggestedFileName(seq, 'pDC128.SBD')).toBe('pDC128.gb')
  })

  it('falls back to the LOCUS when there is no window name', () => {
    expect(suggestedFileName(seq)).toBe('sequence-415144-.gb')
    expect(suggestedFileName(seq, '   ')).toBe('sequence-415144-.gb')
  })

  it('still yields something for an unnamed construct', () => {
    expect(suggestedFileName({ sequence: 'ACGT' })).toBe('Untitled_Sequence.gb')
  })
})
