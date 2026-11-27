// issue #93 — a primer id must be unique in the DOCUMENT, and there must be exactly one source of
// primer ids in the codebase.
//
// The bug: two modules each held `makeIdFactory('primer')`. Both counters start at 1 and both write
// into `sequenceData.primers`, so the first hand-made primer in a document annotated from an oligo
// table was written as `primer-1` over the oligo's `primer-1` — the annotated primer vanished and
// the id then resolved to the wrong annotation, which is why OVE's dialog opened on a different
// reverse primer. Two hand-kept expressions of "the same idea" is the shape of this bug (the same
// pattern as enzymeFilterValue), so the second test scans the SOURCE: a unit test on the shared
// helper cannot see a third module quietly starting its own counter.
import { describe, it, expect } from 'vitest'
import { readFileSync, readdirSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { newPrimerId } from './annotationIds'

describe('newPrimerId', () => {
  it('never returns an id the document already carries', () => {
    const primers = { 'primer-1': {}, 'primer-2': {} }
    const id = newPrimerId(primers)
    expect(id in primers).toBe(false)
  })

  it('avoids the FEATURES bucket too (PCR_primer primers live there and render in the same view)', () => {
    const features: Record<string, unknown> = {}
    // Claim whatever the next few ids would be, from the features side.
    for (let i = 0; i < 5; i++) features[newPrimerId()] = {}
    const id = newPrimerId({}, features)
    expect(id in features).toBe(false)
  })

  it('hands out a different id on every call', () => {
    const ids = new Set([newPrimerId(), newPrimerId(), newPrimerId()])
    expect(ids.size).toBe(3)
  })

  it('tolerates empty / missing buckets', () => {
    expect(newPrimerId(undefined, null, {})).toMatch(/^primer-\d+$/)
  })
})

function sourceFiles(dir: string, out: string[] = []): string[] {
  for (const entry of readdirSync(dir)) {
    const p = join(dir, entry)
    if (statSync(p).isDirectory()) sourceFiles(p, out)
    else if (/\.tsx?$/.test(entry) && !/\.test\.tsx?$/.test(entry)) out.push(p)
  }
  return out
}

describe('exactly one source of primer ids', () => {
  it('no module outside annotationIds.ts creates a primer id factory', () => {
    const offenders = sourceFiles(join(__dirname, '..'))
      .filter((p) => !p.endsWith(join('editor', 'annotationIds.ts')))
      .filter((p) => /makeIdFactory\(\s*['"]primer['"]\s*\)/.test(readFileSync(p, 'utf8')))
      .map((p) => p.replace(/.*[\\/]src[\\/]/, 'src/'))
    expect(offenders).toEqual([])
  })
})
