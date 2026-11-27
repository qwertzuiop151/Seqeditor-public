// issue #147 — no cap on how many annotations the Sequence Map draws. Two halves: the value answers
// Infinity for any layer OVE may ask for, and every OVE <Editor> in the app is given it (a mount
// without it falls back to OVE's 50 features / 100 cut sites, silently).
import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'
import { NO_ANNOTATION_LIMITS } from './noAnnotationLimits'

describe('NO_ANNOTATION_LIMITS', () => {
  it('answers Infinity for every layer, including ones not listed anywhere', () => {
    for (const k of ['features', 'parts', 'primers', 'cutsites', 'orfs', 'translations', 'someFutureLayer']) {
      expect(NO_ANNOTATION_LIMITS[k]).toBe(Infinity)
      // OVE's own expression: `(max[type] || 50)` must not fall back to 50.
      expect(NO_ANNOTATION_LIMITS[k] || 50).toBe(Infinity)
    }
  })

  it('is passed to every OVE Editor mount', () => {
    for (const f of ['src/workspace/DocPane.tsx', 'src/enzymes/EmbeddedSequenceView.tsx']) {
      const src = readFileSync(f, 'utf8')
      // JSX mounts only: comments in these files mention `<Editor>` too.
      const mounts = src.match(/^\s*<Editor\b/gm)?.length ?? 0
      const given = src.match(/maxAnnotationsToDisplay=\{NO_ANNOTATION_LIMITS\}/g)?.length ?? 0
      expect(mounts).toBeGreaterThan(0)
      expect(given).toBe(mounts)
    }
  })
})
