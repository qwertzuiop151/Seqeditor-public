// Unit & wiring tests for Issue #258: clicking an annotation on the Digest vector map filters
// Manual digest enzymes to those cutting strictly once in that feature, and auto-switches from
// Suggested to Manual.
import { describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import {
  cutsInFeatureCount,
  featureFilterRangeLabel,
  featureFilterSummary,
  isCutInFeature,
  matchesFeatureCutFilter,
  type FeatureCutFilter,
} from './featureCutFilter'

describe('Digest vector-map feature cut filter (#258)', () => {
  const linearFeature: FeatureCutFilter = {
    plasmidIndex: 0,
    plasmidTitle: 'pUC19',
    segmentId: 'f1',
    featureName: 'ampR',
    start: 100,
    end: 500,
    wraps: false,
    seqLen: 2686,
  }

  const wrappingFeature: FeatureCutFilter = {
    plasmidIndex: 0,
    plasmidTitle: 'pUC19',
    segmentId: 'f2',
    featureName: 'ori',
    start: 2500,
    end: 200,
    wraps: true,
    seqLen: 2686,
  }

  it('matches enzymes cutting strictly once inside a linear feature (0-based half-open)', () => {
    expect(isCutInFeature(99, linearFeature)).toBe(false)
    expect(isCutInFeature(100, linearFeature)).toBe(true)
    expect(isCutInFeature(499, linearFeature)).toBe(true)
    expect(isCutInFeature(500, linearFeature)).toBe(false)

    // 0 cuts inside -> rejected
    expect(matchesFeatureCutFilter([50, 900], linearFeature)).toBe(false)
    // 1 cut inside (and optionally other cuts outside) -> accepted
    expect(matchesFeatureCutFilter([250], linearFeature)).toBe(true)
    expect(matchesFeatureCutFilter([250, 1200, 1800], linearFeature)).toBe(true)
    // 2 cuts inside -> rejected
    expect(matchesFeatureCutFilter([150, 400], linearFeature)).toBe(false)
    expect(cutsInFeatureCount([150, 400, 1200], linearFeature)).toBe(2)
  })

  it('handles origin-wrapping and full-circle features accurately', () => {
    expect(isCutInFeature(2499, wrappingFeature)).toBe(false)
    expect(isCutInFeature(2500, wrappingFeature)).toBe(true)
    expect(isCutInFeature(2685, wrappingFeature)).toBe(true)
    expect(isCutInFeature(0, wrappingFeature)).toBe(true)
    expect(isCutInFeature(199, wrappingFeature)).toBe(true)
    expect(isCutInFeature(200, wrappingFeature)).toBe(false)

    expect(matchesFeatureCutFilter([2600], wrappingFeature)).toBe(true)
    expect(matchesFeatureCutFilter([50], wrappingFeature)).toBe(true)
    expect(matchesFeatureCutFilter([2600, 50], wrappingFeature)).toBe(false)

    const fullCircle: FeatureCutFilter = { ...wrappingFeature, start: 100, end: 100, wraps: true }
    expect(isCutInFeature(0, fullCircle)).toBe(true)
    expect(isCutInFeature(1500, fullCircle)).toBe(true)
    expect(matchesFeatureCutFilter([1500], fullCircle)).toBe(true)
    expect(matchesFeatureCutFilter([10, 1500], fullCircle)).toBe(false)
  })

  it('formats concise 1-based labels without em-dashes', () => {
    expect(featureFilterRangeLabel(linearFeature)).toBe('101-500 bp')
    expect(featureFilterSummary(linearFeature, false)).toBe('Cuts 1× in ampR (101-500 bp)')
    expect(featureFilterSummary(linearFeature, true)).toBe('Cuts 1× in ampR on pUC19 (101-500 bp)')
  })

  it('wires DigestVectorMap clicks through DigestWorkbenchView (auto-switching to Manual) into ManualDigestPanel', () => {
    const view = readFileSync(resolve(__dirname, 'DigestWorkbenchView.tsx'), 'utf8')
    const map = readFileSync(resolve(__dirname, 'DigestVectorMap.tsx'), 'utf8')
    const manual = readFileSync(resolve(__dirname, 'ManualDigestPanel.tsx'), 'utf8')
    expect(view).toContain("setSource('manual')")
    expect(view).toContain('onFeatureClick={onVectorFeatureClick}')
    expect(view).toContain('featureFilter={featureFilter}')
    expect(map).toContain('onSegmentClick=')
    expect(map).toContain('selectedSegmentId=')
    expect(manual).toContain('matchesFeatureCutFilter')
    expect(manual).toContain('data-digest-feature-filter')
  })
})
