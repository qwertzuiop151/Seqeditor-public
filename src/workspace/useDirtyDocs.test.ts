// The unsaved-close comparison: what counts as dirty, and what can never be dirty.
//
// Issue #97 is the reason this file exists. The bug was not in the comparison of two documents but
// in the case where there is only one — a window with no recorded baseline. That case was expressed
// as "the signature equals the empty string", which held only as long as the signature was a string;
// issue #96 made it an object, `JSON.stringify(null)` became `"null"`, and every tool window started
// claiming unsaved work. A test on the two-document case would have passed throughout.
import { describe, expect, it } from 'vitest'
import { dirtyAgainst } from './useDirtyDocs'
import { canBeSaved } from './docKinds'

describe('dirtyAgainst', () => {
  it('reports no change when the signature matches the baseline', () => {
    expect(dirtyAgainst({ sig: '{"kind":"sequence"}' }, '{"kind":"sequence"}')).toBe(false)
  })

  it('reports a change when the signature differs', () => {
    expect(dirtyAgainst({ sig: '{"kind":"sequence","sequence":"ACGT"}' }, '{"kind":"sequence","sequence":"ACGA"}')).toBe(true)
  })

  it('treats a document with no baseline as clean, whatever it signs as', () => {
    // Every shape a snapshot has ever taken here, including the two that broke it: the empty-string
    // sentinel the old code compared against, and the `"null"` an empty snapshot produces since #96.
    for (const sig of ['', 'null', 'undefined', '{}', '{"kind":"digest"}']) {
      expect(dirtyAgainst(undefined, sig)).toBe(false)
    }
  })

  it('treats a never-saved document as dirty whatever it signs as (issue #167)', () => {
    // A module's product (Golden Gate, Custom cloning, codon, random) opens with no file behind it.
    // It must show the unsaved dot and ask on close from its first moment, before any edit.
    for (const sig of ['', 'null', '{"kind":"sequence","sequence":"ACGT"}']) {
      expect(dirtyAgainst({ sig, neverSaved: true }, sig)).toBe(true)
    }
  })
})

describe('tool products open unsaved (issue #167)', () => {
  it('routes ToolResultApi.openFile through the never-saved path', async () => {
    const { readFileSync } = await import('node:fs')
    const src = readFileSync(new URL('./Workspace.tsx', import.meta.url), 'utf8')
    expect(src).toMatch(/openFile: \(filename, content, options\) => openInNewWindow\(new File\(\[content\], filename\), \{ neverSaved: true, enzymes: options\?\.enzymes \}\)/)
    expect(src).toMatch(/if \(neverSaved\) \{\s*markNeverSaved\(id\)/)
  })
})

describe('canBeSaved', () => {
  it('accepts the kinds the app writes to a file', () => {
    expect(canBeSaved('sequence')).toBe(true)
    expect(canBeSaved('design')).toBe(true)
    expect(canBeSaved('align-reads')).toBe(true) // a saved alignment, .seqaln (2026-09-27)
  })

  it('rejects every tool result window', () => {
    // The `resultKind` of each registered tool — a window computed from a document, with no file of
    // its own. `digest-compare` (Compare digests, since 2026-11-19 part of `digest-workbench`) is the one that was reported. Written out rather than read from the
    // registry: importing that pulls in the tool views and with them `@teselagen/ove/ove.css`, which
    // the node test environment cannot parse (same trap as `barItemSearch.test.ts`).
    for (const kind of ['digest-workbench', 'codon', 'pcr', 'gc-profile', 'silent', 'random-sequence', 'library-search']) {
      expect(canBeSaved(kind)).toBe(false)
    }
  })
})
