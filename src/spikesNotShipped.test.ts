// The dev spike pages (/?spike=two, /?spike=alignviews) must not reach the packaged exe. Gating the
// ROUTE on import.meta.env.DEV was not enough: a module-level `lazy(() => import(...))` still makes
// Vite emit the chunk, so both pages shipped in dist/ while no route could reach them (sweep
// 2026-09-27). The import itself has to sit in a DEV-constant branch that production drops.
// Measured on the build, not only here: `npm run build` then no TwoEditors/AlignmentSpikePage chunk
// in dist/assets.
import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'

describe('spike pages stay out of the production build', () => {
  const src = readFileSync(resolve(__dirname, 'App.tsx'), 'utf8')
  it('every spike import sits behind import.meta.env.DEV', () => {
    const imports = src.match(/import\(['"]\.\/spike\/[^'"]+['"]\)/g) ?? []
    expect(imports.length, 'no spike import found - the scan is broken').toBeGreaterThanOrEqual(2)
    for (const line of src.split(/\r?\n/).filter((l) => /import\(['"]\.\/spike\//.test(l))) {
      expect(line, line).toMatch(/import\.meta\.env\.DEV\s*\?/)
    }
  })
})
