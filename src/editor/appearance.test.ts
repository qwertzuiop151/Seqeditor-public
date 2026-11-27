// BL-04 unit gate — type/strand color scheme, fill-only.
import { describe, expect, it } from 'vitest'
import { applyAppearanceScheme, APPEARANCE_PALETTE } from './appearance'

describe('applyAppearanceScheme', () => {
  it('colors primers by strand (green fwd / red rev)', () => {
    const sd = applyAppearanceScheme({
      features: [],
      primers: [
        { type: 'primer_bind', forward: true },
        { type: 'PCR_primer', forward: false },
        { type: 'primer_bind', strand: -1 },
      ],
    })
    const p = sd.primers as unknown as { color: string }[]
    expect(p[0].color).toBe(APPEARANCE_PALETTE.primerForward)
    expect(p[1].color).toBe(APPEARANCE_PALETTE.primerReverse)
    expect(p[2].color).toBe(APPEARANCE_PALETTE.primerReverse)
  })

  it('colors CDS light blue and leaves other feature types uncolored', () => {
    const sd = applyAppearanceScheme({
      features: [
        { type: 'CDS', forward: true },
        { type: 'promoter', forward: true },
        { type: 'misc_feature', forward: false },
      ],
      primers: [],
    })
    const f = sd.features as unknown as { type: string; color?: string }[]
    expect(f[0].color).toBe(APPEARANCE_PALETTE.cds)
    expect(f[1].color).toBeUndefined()
    expect(f[2].color).toBeUndefined()
  })

  it('is fill-only — never overwrites an existing color', () => {
    const sd = applyAppearanceScheme({
      features: [{ type: 'CDS', forward: true, color: '#123456' }],
      primers: [{ type: 'primer_bind', forward: true, color: '#abcdef' }],
    })
    expect((sd.features as unknown as { color: string }[])[0].color).toBe('#123456')
    expect((sd.primers as unknown as { color: string }[])[0].color).toBe('#abcdef')
  })

  it('handles id-keyed object collections (OVE tidied state), not just arrays', () => {
    const sd = applyAppearanceScheme({
      features: { a: { type: 'CDS', forward: true } },
      primers: { b: { type: 'primer_bind', forward: false } },
    })
    expect((sd.features as unknown as Record<string, { color: string }>).a.color).toBe(APPEARANCE_PALETTE.cds)
    expect((sd.primers as unknown as Record<string, { color: string }>).b.color).toBe(
      APPEARANCE_PALETTE.primerReverse,
    )
  })
})
