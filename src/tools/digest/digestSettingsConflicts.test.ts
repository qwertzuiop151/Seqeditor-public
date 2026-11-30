// UI prototype F8 (28.11.2026): a digest with zero results names the setting that excludes every digest.
import { describe, expect, it } from 'vitest'
import { DEFAULT_DIGEST_OPTIONS, digestSettingsConflicts, isDefaultDigestOptions } from './digestModel'

describe('digestSettingsConflicts', () => {
  it('the defaults contradict nothing', () => {
    expect(digestSettingsConflicts(DEFAULT_DIGEST_OPTIONS)).toEqual([])
    expect(isDefaultDigestOptions(DEFAULT_DIGEST_OPTIONS)).toBe(true)
  })
  it('Min. bands 30 with Max. bands 8 (the case of the review)', () => {
    const o = { ...DEFAULT_DIGEST_OPTIONS, minFrags: 30 }
    expect(digestSettingsConflicts(o)).toEqual(['Min. bands exceeds Max. bands.'])
    expect(isDefaultDigestOptions(o)).toBe(false)
  })
  it('a band size window that is empty', () => {
    expect(digestSettingsConflicts({ ...DEFAULT_DIGEST_OPTIONS, minFrag: 5000, maxFrag: 3000 })).toEqual(['Min. band size equals or exceeds Max. band size.'])
    expect(digestSettingsConflicts({ ...DEFAULT_DIGEST_OPTIONS, minFrag: 5000, maxFrag: 0 })).toEqual([])
  })
})
