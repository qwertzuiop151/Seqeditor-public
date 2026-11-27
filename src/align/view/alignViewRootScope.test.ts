// The Tailwind subset scopes every utility as `.align-view .x` — a DESCENDANT of .align-view. A
// class put on the .align-view element ITSELF therefore does nothing: that is how the panel root's
// `h-full flex flex-col relative` silently never applied, the panel grew with its content and the
// Overview strip scrolled away (2026-09-27). Its layout is inline now; this keeps it that way.
import { describe, it, expect } from 'vitest'
import { readFileSync, readdirSync } from 'node:fs'
import { resolve } from 'node:path'

describe('.align-view carries no utility classes of its own', () => {
  it('every element with class align-view has ONLY that class', () => {
    let seen = 0
    for (const f of readdirSync(__dirname).filter((n) => n.endsWith('.tsx'))) {
      const src = readFileSync(resolve(__dirname, f), 'utf8')
      for (const m of src.matchAll(/className=["'`{]*([^"'`}]*\balign-view\b[^"'`}]*)/g)) {
        seen++
        expect(m[1].trim(), `${f}: utilities beside align-view never apply to that element`).toBe('align-view')
      }
    }
    expect(seen, 'no .align-view root found — the scan is broken').toBeGreaterThanOrEqual(1)
  })
})
