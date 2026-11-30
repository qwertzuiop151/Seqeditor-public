// Designer review 29.11.2026, B2: Export GenBank stayed enabled with no block and wrote an empty .gb file.
import { describe, expect, it } from 'vitest'
import fs from 'node:fs'
import path from 'node:path'
import { exportUnavailableReason } from './designFile'
import { createEmptyDesign, removeBox } from './designModel'

describe('Export GenBank needs at least one block', () => {
  it('a design with no block names the reason; one with a block has none', () => {
    const d = createEmptyDesign()
    expect(exportUnavailableReason(d)).toBeNull()
    expect(exportUnavailableReason(removeBox(d, d.boxes[0].id))).toBe('The design contains no blocks.')
  })
  it('the button is disabled by that reason and shows it as its tooltip', () => {
    const src = fs.readFileSync(path.join(__dirname, 'DesignEditor.tsx'), 'utf8')
    expect(src).toContain('const exportReason = exportUnavailableReason(design)')
    expect(src).toContain('disabled={exportReason !== null}')
    expect(src).toContain('title={exportReason ?? EXPORT_TOOLTIP}')
  })
})
