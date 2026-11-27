// The look of an inverted / elsewhere stretch was CHOSEN (2026-11-03, variant B of three
// rendered on the real panel): a violet band behind the stretch, the letters keep their ordinary
// colours. This pins the choice, so a later "improvement" cannot quietly bring back a frame or
// recoloured letters.
import { describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'

const css = readFileSync(resolve(__dirname, 'tailwind-subset.css'), 'utf8')

describe('structural stretch marker (variant B)', () => {
  it('is a band behind the stretch', () => {
    expect(css).toMatch(/\.align-seg--inverted[^{]*\{[^}]*background:\s*rgba\(167, 139, 250, 0\.24\)/)
  })
  it('draws no frame and does not recolour the letters', () => {
    expect(css).not.toMatch(/\.align-seg--inverted\s*\{[^}]*outline/)
    expect(css).not.toMatch(/\.align-cell--inverted\s*\{/)
  })
})
