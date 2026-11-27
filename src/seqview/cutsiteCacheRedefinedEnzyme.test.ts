// A custom enzyme redefined under the SAME name (New enzyme has no name check; mergeCustomEnzymes replaces by name) gets the cut sites of
// its new definition at once, on every path that reads the shared cut-site cache: the Sequence Map hook and Circular/Linear (cutsitesFor),
// the panel counts and "Enzymes cutting here" (universeCutsitesIfReady), sharedCutsites. The cache identified an enzyme set by its names
// only and kept serving the old definition's sites until the next edit (whole-app review packet 3, enzymes-data-and-logic-06/09,
// seqview-and-editor-10).
import { beforeEach, describe, expect, it } from 'vitest'
import { getCutsitesFromSequence } from '@teselagen/sequence-utils'
import { installLocalStorageMock } from '../enzymes/localStorageMock'
import { buildEnzyme, getAllEnzymeDefs } from '../enzymes/enzymeData'
import { getCustomEnzymes, mergeCustomEnzymes } from '../enzymes/enzymeStorage'
import { cutsitesFor, resetCutsiteCache, seedCutsites, sharedCutsites } from './cutsiteCacheBridge'
import { universeCutsitesIfReady } from '../enzymes/universeCutsites'
import { enzymeKeyOf } from './incrementalCutsites'
import type { CutsitesByName, EnzymeDef } from './cutsiteTypes'

installLocalStorageMock()
const full = (s: string, c: boolean, e: EnzymeDef[]) => getCutsitesFromSequence(s, c, e as never) as unknown as CutsitesByName

let seq = ''
for (let i = 0; i < 600; i++) seq += 'ACGT'[(i * 7 + (i >> 3)) % 4]
const put = (s: string, at: number, site: string) => s.slice(0, at) + site + s.slice(at + site.length)
seq = put(put(put(seq.replace(/GGATCC|GAATTC/g, 'AAAAAA'), 100, 'GGATCC'), 400, 'GGATCC'), 250, 'GAATTC')
const starts = (r: CutsitesByName | null, n: string) => (r?.[n] || []).map((c) => c.start).sort((a, b) => a - b)

const define = (site: string, top = 1, bottom = 5) => {
  mergeCustomEnzymes({ myenz: buildEnzyme({ name: 'MyEnz', site, topSnipOffset: top, bottomSnipOffset: bottom }) })
  return getAllEnzymeDefs(getCustomEnzymes()) as unknown as EnzymeDef[]
}

beforeEach(() => resetCutsiteCache())

describe('a redefined enzyme of the same name', () => {
  it('is served with its new recognition site on every cache path', () => {
    let uni = define('GGATCC')
    seedCutsites(seq, false, uni, full(seq, false, uni)) // the worker's universe scan
    cutsitesFor(seq, false, uni.filter((e) => e.name === 'MyEnz'), full) // the map's filtered set
    expect(starts(universeCutsitesIfReady(seq, false), 'MyEnz')).toEqual([100, 400])

    uni = define('GAATTC')
    const mine = uni.filter((e) => e.name === 'MyEnz')
    // the universe changed, so it is not ready from the cache: the worker scans again
    expect(universeCutsitesIfReady(seq, false)).toBeNull()
    expect(starts(cutsitesFor(seq, false, mine, full), 'MyEnz')).toEqual([250])
    expect(starts(sharedCutsites(seq, false, mine, full), 'MyEnz')).toEqual([250])
  })

  it('is served with its new snip offsets', () => {
    let mine = define('GAATTC', 1, 5).filter((e) => e.name === 'MyEnz')
    expect(cutsitesFor(seq, false, mine, full).MyEnz[0].topSnipPosition).toBe(251)
    mine = define('GAATTC', 3, 3).filter((e) => e.name === 'MyEnz')
    expect(cutsitesFor(seq, false, mine, full).MyEnz[0].topSnipPosition).toBe(253)
  })

  it('an unchanged set keeps one key, so the cache still serves it', () => {
    const a = define('GGATCC')
    const b = getAllEnzymeDefs(getCustomEnzymes()) as unknown as EnzymeDef[] // rebuilt objects, same definitions
    expect(a).not.toBe(b)
    expect(enzymeKeyOf(a)).toBe(enzymeKeyOf(b))
  })
})
