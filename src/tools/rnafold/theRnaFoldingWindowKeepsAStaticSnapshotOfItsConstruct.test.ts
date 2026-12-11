// Issue #252: RNA folding must hold a static snapshot of the construct it was opened from, never subscribing to live editor state (closing the source construct previously turned the sequence empty and broke the window).
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'

describe('RNA folding window stays static on its snapshot (issue #252)', () => {
  it('does not subscribe to useSequenceData and reads sequence/circular directly from payload', () => {
    const src = readFileSync(join(__dirname, 'RnaFoldView.tsx'), 'utf8')
    expect(src).not.toMatch(/useSequenceData/)
    expect(src).toMatch(/const \{ docTitle, sequence, circular \} = payload/)
  })
})
