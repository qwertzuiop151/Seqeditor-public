// Workspace: the slow dirty poll for design and alignment windows no longer re-renders everything, and a GenBank name chosen in
// the .sbd save dialog is used instead of asking again (review findings workspace-windows-and-documents-06 and -07).
// Workspace cannot be mounted in vitest's node environment: the merge runs for real, the wiring is read from the source.
import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'
import { slicelessDirtyMerged } from './useDirtyDocs'

const src = readFileSync(new URL('./Workspace.tsx', import.meta.url), 'utf8')

describe('slow poll for windows without an OVE slice (workspace-windows-06)', () => {
  it('returns the SAME set when no answer changed, so React skips the render', () => {
    const prev = new Set(['doc-1', 'doc-3'])
    expect(slicelessDirtyMerged(prev, [['doc-3', true], ['doc-4', false]])).toBe(prev)
  })

  it('adds and removes only the polled windows', () => {
    const prev = new Set(['doc-1', 'doc-3'])
    const next = slicelessDirtyMerged(prev, [['doc-3', false], ['doc-4', true]])
    expect([...next].sort()).toEqual(['doc-1', 'doc-4'])
    expect(prev.has('doc-3')).toBe(true) // not mutated
  })

  it('the interval no longer bumps the load/save tick that keys the sequence memo', () => {
    expect(src).not.toMatch(/setInterval\(bumpDirty/)
    expect(src).toMatch(/setDirtyIds\(\(prev\) => slicelessDirtyMerged\(prev, answers\)\)/)
  })
})

describe('.sbd Save with a GenBank name (workspace-windows-07)', () => {
  it('the name chosen in the .sbd dialog comes back and is written to, without a second dialog', () => {
    expect(src).toMatch(/if \(!isSbdPath\(chosen\)\) return \{ genbankPath: chosen \}/)
    expect(src).toMatch(/if \(typeof done === 'object'\) return await writeGenbankAt\(done\.genbankPath\)/)
  })
})
