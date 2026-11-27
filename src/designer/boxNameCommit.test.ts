// Source guard for issue #125 — the design box name must not depend on a blur arriving.
//
// The rule lives inside a component, and vitest runs `environment: 'node'` here, so it cannot be
// mounted (the same reason ErrorBoundary's test asserts its pure halves). The live gate is
// dev/harness/design-box-rename-commit.cjs — VERDICT B is the report, and it FAILS with the
// unmount commit removed, which is how this file's subject was verified to matter at all.
//
// What this file protects against is the silent removal: the unmount commit looks redundant beside
// an onBlur handler, and it is not. Pressing a sibling box starts a reorder gesture, and
// `beginDragGesture` calls `preventDefault()` on that mousedown, which suppresses the browser's
// focus change — so the input still holds focus when React unmounts it, and the focusout that
// finally fires reaches a detached node, where React's delegated onBlur never runs.
import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'

const src = readFileSync(resolve(__dirname, 'DesignEditor.tsx'), 'utf8')

describe('the inline box-name field commits without a blur', () => {
  it('commits from the unmount cleanup', () => {
    expect(src).toMatch(/useEffect\(\(\) => \(\) => commit\(typed\.current\), \[\]\)/)
  })

  it('keeps the typed value in a ref, so the field stays uncontrolled', () => {
    expect(src).toMatch(/onChange=\{\(e\) => \{\s*typed\.current = e\.target\.value/)
    expect(src).toContain('defaultValue={initial}')
  })

  it('Escape still CANCELS — it settles the edit without writing anything', () => {
    // Without this the unmount commit would turn Escape into a save, which is the opposite of
    // what it means.
    expect(src).toMatch(/if \(e\.key === 'Escape'\) \{\s*settled\.current = true/)
  })

  it('the gesture helper still suppresses the focus change — the reason the rule exists', () => {
    // If this ever stops being true the blur would arrive on its own; the unmount commit stays
    // either way, but the comment explaining it would be describing something that no longer
    // happens, and a wrong explanation is how the rule gets deleted.
    const drag = readFileSync(resolve(__dirname, '../util/dragGesture.ts'), 'utf8')
    expect(drag).toContain('e.preventDefault?.()')
  })
})
