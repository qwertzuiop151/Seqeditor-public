// The quick path from a cut site to Silent mutations (cutSiteQuickPath.ts): the entry "Remove site by silent mutation…" of the right-click menu of a cut site. It is offered only where the whole recognition site
// lies inside a coding region (a CDS or a gene annotation, in one exon of it), because an amino acid can only be kept inside one; it selects the whole coding annotation that holds the site and hands the tool the enzyme. The places are
// worked out here by hand from the coordinates of a small construct of 100 bases, never from the code under test; every coordinate is 0-based and inclusive, as OVE hands them over.
import { describe, expect, it } from 'vitest'
import { REMOVE_SITE_MENU_LABEL, SILENT_MUTATIONS_TOOL_ID, siteRemovalTarget, silentSiteSeedOf, type RightClickedCutsite } from './cutSiteQuickPath'
import type { FrameFeature } from '../../util/readingFrame'

const LEN = 100
const cds = (over: Partial<FrameFeature> = {}): FrameFeature => ({ id: 'f1', name: 'x', type: 'CDS', start: 10, end: 59, ...over })
/** A cut site as OVE hands it to the right-click override: the enzyme's name and the recognition site. */
const site = (start: number, end: number, name = 'EcoRI'): RightClickedCutsite => ({ name, recognitionSiteRange: { start, end } })
const offered = (features: FrameFeature[], cutsite: RightClickedCutsite | undefined, seqLen = LEN) => siteRemovalTarget(features, cutsite, seqLen) !== null

describe('the entry of the menu of a cut site', () => {
  it('is worded as the other entries that open a window: what it does, an ellipsis at the end, and no dash', () => {
    expect(REMOVE_SITE_MENU_LABEL).toBe('Remove site by silent mutation…')
    expect(REMOVE_SITE_MENU_LABEL).not.toMatch(/[–—]/)
    expect(SILENT_MUTATIONS_TOOL_ID).toBe('silent-mutations')
  })
})

describe('where the entry is offered: the whole recognition site lies inside a coding region', () => {
  it('a site wholly inside a CDS: offered, with the whole CDS (10 to 59) as the range to select, so that every site of the enzyme in it is searched, and the enzyme as the seed', () => {
    expect(siteRemovalTarget([cds()], site(20, 25), LEN)).toEqual({ range: { start: 10, end: 59 }, seed: { enzyme: 'EcoRI' } })
  })

  it('the range is the same for any site of the enzyme in that CDS, so one entry reaches all of them', () => {
    const first = siteRemovalTarget([cds()], site(12, 17), LEN)
    const second = siteRemovalTarget([cds()], site(40, 45), LEN)
    expect(first?.range).toEqual({ start: 10, end: 59 })
    expect(second?.range).toEqual(first?.range)
  })

  it('of two coding annotations the one that holds the site gives the range', () => {
    const other = cds({ id: 'f2', start: 70, end: 95 })
    expect(siteRemovalTarget([cds(), other], site(75, 80), LEN)?.range).toEqual({ start: 70, end: 95 })
    expect(siteRemovalTarget([cds(), other], site(20, 25), LEN)?.range).toEqual({ start: 10, end: 59 })
  })

  it('the first and the last base of the CDS are inside it', () => {
    expect(offered([cds()], site(10, 15))).toBe(true) // 10..59 is the CDS
    expect(offered([cds()], site(54, 59))).toBe(true)
  })

  it('a site that begins before the CDS or ends after it is not offered: part of it is no coding base', () => {
    expect(offered([cds()], site(7, 12))).toBe(false)
    expect(offered([cds()], site(57, 62))).toBe(false)
    expect(offered([cds()], site(9, 14))).toBe(false) // one base before the first
    expect(offered([cds()], site(55, 60))).toBe(false) // one base after the last
  })

  it('a site outside every coding annotation is not offered, and neither is any site of a construct with none', () => {
    expect(offered([cds()], site(70, 75))).toBe(false)
    expect(offered([], site(20, 25))).toBe(false)
    expect(offered([cds({ type: 'promoter' })], site(20, 25))).toBe(false)
    expect(offered([cds({ type: 'misc_feature' })], site(20, 25))).toBe(false)
  })

  it('a gene annotation counts as a coding region as the tool itself counts it, and so does a CDS on the minus strand', () => {
    expect(offered([cds({ type: 'gene' })], site(20, 25))).toBe(true)
    expect(offered([cds({ strand: -1 })], site(30, 35))).toBe(true)
    expect(offered([cds({ strand: -1 })], site(5, 10))).toBe(false)
  })

  it('it is enough that ONE coding annotation holds the site: another that does not is no reason to withhold it', () => {
    const other = cds({ id: 'f2', start: 80, end: 95 })
    expect(offered([other, cds()], site(20, 25))).toBe(true)
    expect(offered([other, cds()], site(82, 87))).toBe(true)
    expect(offered([other, cds()], site(60, 65))).toBe(false)
  })

  describe('of a joined CDS (two exons, 10..29 and 50..69; the intron is not coding)', () => {
    const joined = cds({ end: 69, locations: [{ start: 10, end: 29 }, { start: 50, end: 69 }] })

    it('a site inside an exon is offered', () => {
      expect(offered([joined], site(15, 20))).toBe(true)
      expect(offered([joined], site(55, 60))).toBe(true)
    })

    it('a site that runs out of an exon into the intron is not offered, and neither is one inside the intron', () => {
      expect(offered([joined], site(25, 32))).toBe(false)
      expect(offered([joined], site(47, 52))).toBe(false)
      expect(offered([joined], site(35, 40))).toBe(false)
    })

    it('a site that would join the last base of one exon to the first of the next in the sequence is not a site of the construct, and is not offered', () => {
      expect(offered([joined], site(27, 52))).toBe(false)
    })
  })

  describe('across the origin of a circular construct (a CDS from 90 round to 20)', () => {
    const wrapped = cds({ start: 90, end: 20 })

    it('a site inside either part of it is offered, and so is one that itself crosses the origin', () => {
      expect(offered([wrapped], site(92, 97))).toBe(true)
      expect(offered([wrapped], site(5, 10))).toBe(true)
      expect(siteRemovalTarget([wrapped], site(98, 3), LEN)).toEqual({ range: { start: 90, end: 20 }, seed: { enzyme: 'EcoRI' } })
    })

    it('a site that leaves the CDS at either end is not offered', () => {
      expect(offered([wrapped], site(18, 23))).toBe(false)
      expect(offered([wrapped], site(87, 92))).toBe(false)
    })
  })
})

describe('what the menu may hand over that makes the entry not offered', () => {
  it('no cut site, no enzyme name, no recognition site, a site with a missing end or a negative place', () => {
    expect(offered([cds()], undefined)).toBe(false)
    expect(offered([cds()], { recognitionSiteRange: { start: 20, end: 25 } })).toBe(false)
    expect(offered([cds()], { name: '  ', recognitionSiteRange: { start: 20, end: 25 } })).toBe(false)
    expect(offered([cds()], { name: 'EcoRI' })).toBe(false)
    expect(offered([cds()], { name: 'EcoRI', recognitionSiteRange: { start: 20 } })).toBe(false)
    expect(offered([cds()], { name: 'EcoRI', recognitionSiteRange: { start: -1, end: 4 } })).toBe(false)
  })

  it('a construct of no length', () => {
    expect(offered([cds()], site(20, 25), 0)).toBe(false)
  })

  it('the enzyme is named as the map names it, without the white space round it', () => {
    expect(siteRemovalTarget([cds()], site(20, 25, ' BsaI '), LEN)?.seed).toEqual({ enzyme: 'BsaI' })
  })
})

describe('the seed as the tool reads it', () => {
  it('is the enzyme named, trimmed', () => {
    expect(silentSiteSeedOf({ enzyme: 'EcoRI' })).toEqual({ enzyme: 'EcoRI' })
    expect(silentSiteSeedOf({ enzyme: '  BamHI ' })).toEqual({ enzyme: 'BamHI' })
  })

  it('is nothing for a seed of another shape: every other way to start the tool (the top bar, the menu of a range) hands none, or the seed of another module', () => {
    expect(silentSiteSeedOf(undefined)).toBeUndefined()
    expect(silentSiteSeedOf(null)).toBeUndefined()
    expect(silentSiteSeedOf({})).toBeUndefined()
    expect(silentSiteSeedOf({ enzyme: '' })).toBeUndefined()
    expect(silentSiteSeedOf({ enzyme: 3 })).toBeUndefined()
    expect(silentSiteSeedOf({ region: { start: 1, end: 2 } })).toBeUndefined() // the seed of the PCR module
    expect(silentSiteSeedOf('EcoRI')).toBeUndefined()
  })
})
