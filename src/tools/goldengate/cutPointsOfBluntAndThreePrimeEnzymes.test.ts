// Golden Gate cut points of an enzyme that does not leave a 5' overhang: a blunt cutter gives no cut with an overhang and is said to leave none, a 3' cutter has its overhang read in top-strand
// sense from where the bottom strand is cut. Found by the mutation test of the core (dev/golden-gate/golden-gate-core-mutation-test.mjs): no test and no check of the end-to-end gate used
// either kind of enzyme, so the blunt test and the 3' branch of `cutPointsOf` could be broken without a failure. The systems of the window offer 5' cutters only (`systemEnzymeOptions`), but a
// stored system may name any enzyme (`resolveEnzyme`), and the planners of Custom cloning call `cutPointsOf` too. Every expected position follows from where the site is put
// (EcoRV GAT^ATC cuts both strands 3 bases from the first base of the site; KpnI GGTAC^C cuts the top strand 5 bases from it and the bottom strand 1 base), never from the code under test.
import { describe, expect, it } from 'vitest'
import { getKnownEnzyme } from '../../enzymes/enzymeData'
import type { SearchRecord } from '../../search/librarySearch'
import { cutLayout, cutPointsOf, type SourcePart } from './assemble'
import { assemblyState } from './assemblyState'
import { partOf } from './fragmentIndex'
import { GREENGATE_SYSTEM } from './overhangSystems'
import { filler } from './syntheticParts'

const ECORV = getKnownEnzyme('EcoRV')!
const KPNI = getKnownEnzyme('KpnI')!
const part = (name: string, sequence: string): SourcePart => ({ id: name, name, sequence, circular: true, features: [] })
const record = (p: SourcePart): SearchRecord => ({ folderIdx: 0, folderName: 'kit', rel: `${p.name}.gb`, displayName: `${p.name}.gb`, comments: [], circular: p.circular, length: p.sequence.length, sequence: p.sequence, features: [], name: p.name })

describe('a blunt cutter (EcoRV)', () => {
  const blunt = (seed: number) => filler(200, seed, ECORV) + 'GATATC' + filler(200, seed + 1, ECORV)

  it('makes no cut with an overhang and says that it is blunt', () => {
    expect(cutPointsOf(blunt(81), true, ECORV)).toEqual({ cuts: [], blunt: true })
    expect(cutLayout(blunt(81), true, ECORV)).toMatchObject({ blunt: true, spans: [] })
  })

  it('is not said to be blunt where it cuts nothing (no site) or leaves an overhang (control)', () => {
    expect(cutPointsOf(filler(300, 83, ECORV), true, ECORV)).toEqual({ cuts: [], blunt: false })
    expect(cutLayout(filler(300, 83, ECORV), true, ECORV).blunt).toBe(false)
  })

  it('is named in the assembly state for every plasmid, which closes no ring and has no chain', () => {
    const parts = [part('bluntOne', blunt(85)), part('bluntTwo', blunt(87))].map((p) => partOf(record(p)))
    const state = assemblyState(parts, ECORV, GREENGATE_SYSTEM, [])
    expect(state.notes.map((n) => [n.partName, n.text])).toEqual([
      [parts[0].name, 'EcoRV leaves no overhang'],
      [parts[1].name, 'EcoRV leaves no overhang'],
    ])
    expect(state.ring).toBeNull()
    expect(state.otherRings).toBe(0)
    expect(state.chains).toEqual([])
  })
})

describe('a 3 prime cutter (KpnI)', () => {
  // the site GGTACC begins at 100: the top strand is cut at 105 (GGTAC^C), the bottom strand at 101 (G^GTACC); the 4 bases between the two cuts, GTAC, are the overhang
  const seq = filler(100, 89, KPNI) + 'GGTACC' + filler(100, 90, KPNI)

  it('has its overhang read in top-strand sense from where the bottom strand is cut', () => {
    const { cuts, blunt } = cutPointsOf(seq, true, KPNI)
    expect(blunt).toBe(false)
    expect(cuts.map((c) => [c.top, c.bottom, c.overhang, c.siteStart])).toEqual([[105, 101, 'GTAC', 100]])
  })

  it('makes one fragment of the whole circle with that overhang at both ends', () => {
    const layout = cutLayout(seq, true, KPNI)
    expect(layout.spans).toHaveLength(1)
    expect(layout.spans[0]).toMatchObject({ left: 'GTAC', right: 'GTAC', topStart: 105, topLen: seq.length, siteCount: 1 })
  })
})
