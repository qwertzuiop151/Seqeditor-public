// The remembered primer names are ONE store shared by every window that names oligos (Custom cloning, the Design part of the PCR window): each window loads the names when
// it opens and holds that copy, and a name written from an older copy took away what another window had remembered since (review finding pcr2-10).
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { loadPrimerNames, withPrimerName } from './primerNames'

const seq = (s: string) => s.repeat(2).slice(0, 22)
const X = seq('ACGTTGCA')
const Y = seq('GGATCCAT')
const Z = seq('TTAGGCCA')

describe('a name written from an older copy of the names', () => {
  beforeEach(() => {
    const store = new Map<string, string>()
    vi.stubGlobal('localStorage', {
      getItem: (k: string) => (store.has(k) ? store.get(k)! : null),
      setItem: (k: string, v: string) => void store.set(k, String(v)),
      removeItem: (k: string) => void store.delete(k),
    })
  })
  afterEach(() => vi.unstubAllGlobals())

  it('keeps the names another window remembered in between: X is stored, two windows load it, one names Y, the other names Z, the store holds X, Y and Z', () => {
    withPrimerName({}, X, 'oDC300')
    let design = loadPrimerNames() // the Design part of the PCR window opens
    let cloning = loadPrimerNames() // Custom cloning opens
    cloning = withPrimerName(cloning, Y, 'oDC301')
    expect(Object.values(loadPrimerNames()).sort()).toEqual(['oDC300', 'oDC301'])
    design = withPrimerName(design, Z, 'oDC302') // back in the PCR window
    expect(Object.values(loadPrimerNames()).sort()).toEqual(['oDC300', 'oDC301', 'oDC302'])
    expect(Object.values(design).sort()).toEqual(['oDC300', 'oDC301', 'oDC302']) // the window that wrote is brought up to date as well
    expect(Object.values(cloning).sort()).toEqual(['oDC300', 'oDC301'])
  })

  it('where both copies name the same sequence, the stored name wins over the older copy: the window that wrote last is not the one that named it last', () => {
    withPrimerName({}, X, 'oDC300')
    const older = loadPrimerNames() // this window opened when X was called oDC300
    withPrimerName({}, X, 'oDC301') // another window renamed X since
    expect(loadPrimerNames()).toEqual({ [X]: 'oDC301' })
    const mine = withPrimerName(older, Y, 'oDC302') // this window names another oligo
    expect(loadPrimerNames()).toEqual({ [X]: 'oDC301', [Y]: 'oDC302' })
    expect(mine).toEqual({ [X]: 'oDC301', [Y]: 'oDC302' })
  })

  it('renaming and clearing still work on the stored names: the new name replaces the old one, an empty name takes the entry out', () => {
    withPrimerName({}, X, 'oDC300')
    const old = loadPrimerNames()
    withPrimerName({}, Y, 'oDC301') // another window
    let mine = withPrimerName(old, X, ' oDC310 ')
    expect(loadPrimerNames()).toEqual({ [Y]: 'oDC301', [X]: 'oDC310' })
    mine = withPrimerName(mine, Y, '')
    expect(loadPrimerNames()).toEqual({ [X]: 'oDC310' })
    expect(mine).toEqual({ [X]: 'oDC310' })
  })
})
