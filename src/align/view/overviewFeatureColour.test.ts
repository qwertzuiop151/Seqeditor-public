// One feature, one colour: the Overview keys a palette colour on the feature's index in refFeatures, as the feature track does
// (review finding align-view-06).
import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'
import { featColor, minimapFeatures, packFeatures } from './feature-utils'

type F = Parameters<typeof minimapFeatures>[0][number]
const f = (type: string, label: string, start: number, end: number): F => ({ type, label, start, end, strand: 1 }) as F

describe('feature colour in the Overview', () => {
  it('a palette-coloured feature has the same colour in the track and in the Overview', () => {
    const refFeatures = [f('CDS', 'a', 1, 100), f('misc_feature', 'b', 150, 160), f('protein_bind', 'CAP site', 200, 230), f('polyA_signal', 'pA', 300, 900)]
    const track = new Map(packFeatures(refFeatures, 'A'.repeat(1000), 1).items.map((it) => [it.feat, featColor(it.feat.type, it.idx)] as const))
    const refIndex = new Map(refFeatures.map((x, i) => [x, i] as const))
    for (const feat of minimapFeatures(refFeatures)) {
      expect(featColor(feat.type, refIndex.get(feat)!)).toBe(track.get(feat))
    }
  })

  it('MiniMap colours by refFeatures index, not by its own sorted list', () => {
    const src = readFileSync(new URL('./MiniMap.tsx', import.meta.url), 'utf8')
    expect(src).toContain('featColor(feat.type, refIndex.get(feat) ?? idx)')
    expect(src).not.toMatch(/: featColor\(feat\.type, idx\)/)
  })
})
