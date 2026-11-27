// Whether a part takes part in an assembly (assemble.ts `takesPartInAnAssembly`): it leaves a fragment AND the cuts of its layout leave an overhang. The second half is not implied by the first. A blunt cut
// leaves no fragment, so a layout is blunt and without a fragment in almost every case; but for the enzymes BarI and CspCI the cutsite finder reports a cut that lies off the end of a LINEAR part as a cut with
// both strands cut at the end of the sequence, which `cutPointsOf` reads as a blunt cut beside the real ones, so the layout is blunt AND has a fragment (found 27.11.2026 by a census of 780 thousand layouts of
// the 353 enzymes of the app and 300 random enzymes: no other enzyme does). Such a part is not used, as before. Expected values follow from the arrangement written in each test.
import { describe, expect, it } from 'vitest'
import { getKnownEnzyme } from '../../enzymes/enzymeData'
import { revComp } from '../../util/dna'
import { cutPointsOf, digestPart, solveRings, takesPartInAnAssembly, type SourcePart } from './assemble'
import { BSAI, OH, entry, filler, handDigest, handFragment } from './syntheticParts'

const BARI = getKnownEnzyme('BarI')!
const ECORV = getKnownEnzyme('EcoRV')!

describe('a part takes part in an assembly where it leaves a fragment and its cuts leave an overhang', () => {
  it('is so for a plasmid that BsaI cuts into fragments, and not for one that holds no site', () => {
    expect(takesPartInAnAssembly(digestPart(entry('e', OH.A, filler(80, 3), OH.B, 4), BSAI))).toBe(true)
    const noSite: SourcePart = { id: 'plain', name: 'plain', sequence: filler(400, 9), circular: true, features: [] }
    expect(digestPart(noSite, BSAI).fragments).toHaveLength(0)
    expect(takesPartInAnAssembly(digestPart(noSite, BSAI))).toBe(false)
  })

  it('is not so for a plasmid that a blunt cutter cuts: its layout is blunt and it leaves no fragment', () => {
    const plasmid: SourcePart = { id: 'blunt', name: 'blunt', sequence: filler(200, 5) + ECORV.site.toUpperCase() + filler(200, 6), circular: true, features: [] }
    const d = digestPart(plasmid, ECORV)
    expect(d.layout.blunt).toBe(true)
    expect(d.fragments).toHaveLength(0)
    expect(takesPartInAnAssembly(d)).toBe(false)
  })

  it('is not so for a digest whose layout is blunt, whatever fragments it holds, and is so for the same digest where the layout is not', () => {
    const d = { ...handDigest('x', [handFragment('x', 'ACCT', 'AACA', 'ACCTGGGGAACA', 'ACCTCCCCAACA')]), layout: { n: 0, sites: 2, blunt: true, spans: [] } }
    expect(d.fragments).toHaveLength(1)
    expect(takesPartInAnAssembly(d)).toBe(false)
    expect(takesPartInAnAssembly({ ...d, layout: { ...d.layout, blunt: false } })).toBe(true)
  })
})

describe('the case in which a blunt layout has a fragment: BarI on a linear part with a site near its start', () => {
  // 353 bases, linear. A forward site at 94 and a reverse one at 339 cut out one fragment between them; the BarI cut lies 25 bases from the site, so a reverse site at 3 would cut off the start of the part.
  const SITE = 'GAAGCCCCCCTAC'
  const plant = (seq: string, at: number, site: string) => seq.slice(0, at) + site + seq.slice(at + site.length)
  const between = plant(plant(filler(353, 7), 94, SITE), 339, revComp(SITE))
  const withSiteNearTheStart = plant(between, 3, revComp(SITE))
  const part = (sequence: string): SourcePart => ({ id: 'linear', name: 'linear', sequence, circular: false, features: [] })

  it('control: the same fragment is cut out with and without the site near the start; only the site near the start makes the layout blunt', () => {
    const without = digestPart(part(between), BARI)
    expect(without.fragments).toHaveLength(1)
    expect(without.layout.blunt).toBe(false)
    const withIt = digestPart(part(withSiteNearTheStart), BARI)
    expect(withIt.fragments).toHaveLength(1)
    expect(withIt.layout.blunt).toBe(true)
    // two real cuts, and one that the cutsite finder puts at the end of the sequence for both strands
    const { cuts, blunt } = cutPointsOf(withSiteNearTheStart.toUpperCase(), false, BARI)
    expect(cuts).toHaveLength(2)
    expect(blunt).toBe(true)
  })

  it('is not used: the fragment is there, and the part still takes no part in an assembly', () => {
    expect(takesPartInAnAssembly(digestPart(part(between), BARI))).toBe(true)
    expect(takesPartInAnAssembly(digestPart(part(withSiteNearTheStart), BARI))).toBe(false)
    const other = entry('other', OH.A, filler(80, 3), OH.B, 4)
    expect(solveRings([digestPart(part(withSiteNearTheStart), BARI), digestPart(other, BARI)], BARI)).toMatchObject({ rings: [], total: 0 })
  })
})
