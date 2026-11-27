// Issue #171 (2026-10-26, removal agreed): the alignment window has no "Group reads at" slider
// and no clustering of reads by their identity to one another. The construct is the one reference; each
// read states its identity to it. Inverted assertion so the slider does not come back.
import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'

const panel = readFileSync(resolve(__dirname, 'AlignmentPanel.tsx'), 'utf8')
const utils = readFileSync(resolve(__dirname, 'alignment-utils.ts'), 'utf8')

describe('no read grouping (issue #171)', () => {
  it('the panel has no grouping slider and no clustering call', () => {
    expect(panel).not.toMatch(/>\s*Group reads at/)
    expect(panel).not.toMatch(/clusterThreshold|clusterQueries\(/)
  })
  it('the clustering helpers are gone', () => {
    expect(utils).not.toMatch(/export function (clusterQueries|pairwiseIdentity)/)
  })
})
