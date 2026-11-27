// The edges of a molecule in the design of a window (typeIISPrimers.ts and typeIISWindows.ts): where a position of the circle lies relative to a molecule (the gap around the circle is shared half and half), and which
// reason a window that leaves a primer nothing to anneal to is refused for. Found by the mutation test of the Custom cloning core (stage 2, level D): every boundary here moved by one base was
// seen by no unit test, and the refusal reasons are what the failure details of a plan say.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { buildEnzyme } from '../../enzymes/enzymeData'
import { mergeCustomEnzymes } from '../../enzymes/enzymeStorage'
import { enzymeGeometry } from './enzymeGeometry'
import { forwardPrimer, reversePrimer } from './typeIISPrimers'
import { ALL_SITES, randomDna } from './cloningTestSequences'
import { DEFAULT_RULES } from './cloningTypes'

const target = randomDna(100, 1, ALL_SITES) // a circle of 100 bases
const molecule = { id: 'm', name: 'm', start: 0, length: 40 } // bases 0..39; the 60 bases behind it are shared half and half: 40..69 belong behind it, 70..99 before it
const template = target.slice(0, 40)
const geo = enzymeGeometry('BsaI')!
const forward = (windowStart: number) => forwardPrimer(target, molecule, template, windowStart, geo, DEFAULT_RULES)
const reverse = (windowStart: number) => reversePrimer(target, molecule, template, windowStart, geo.overhangLen, geo, DEFAULT_RULES)
const reasonOf = (r: { ok: boolean; reason?: string }) => (r.ok ? 'ok' : r.reason)

describe('a window at an edge of its molecule: forward primer', () => {
  it('a window that begins at the first base behind the molecule lies beyond it', () => {
    expect(reasonOf(forward(40))).toBe('the window lies beyond the molecule')
  })

  it('a window whose overhang ends at the end of the molecule leaves no room for an annealing part inside it', () => {
    expect(reasonOf(forward(36))).toBe('the window leaves no room for an annealing part inside the molecule')
  })

  it('the middle of the gap behind the molecule still lies behind it, the base after it lies before the molecule', () => {
    expect(reasonOf(forward(70))).toBe('the window lies beyond the molecule')
    expect(reasonOf(forward(71))).not.toBe('the window lies beyond the molecule')
  })
})

describe('a window at an edge of its molecule: reverse primer', () => {
  it('a window that begins at the first base of the molecule lies before it', () => {
    expect(reasonOf(reverse(0))).toBe('the window lies before the molecule')
  })

  it('a window that begins one base further leaves one base to anneal to: refused by the annealing search, for the reason it gives', () => {
    expect(reasonOf(reverse(1))).toBe('the template is shorter than the shortest annealing part')
  })
})

describe('an enzyme that cuts directly after its site', () => {
  const store = new Map<string, string>()
  beforeEach(() => {
    store.clear()
    vi.stubGlobal('localStorage', { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => void store.set(k, v), removeItem: (k: string) => void store.delete(k) })
  })
  afterEach(() => vi.unstubAllGlobals())

  it('is usable with a spacer of none, and one that cuts inside its site is not', () => {
    mergeCustomEnzymes({
      mynospacer: buildEnzyme({ name: 'MyNoSpacer', site: 'GGTCTC', topSnipOffset: 6, bottomSnipOffset: 10, isType2S: true }),
      myinside: buildEnzyme({ name: 'MyInside', site: 'GGTCTC', topSnipOffset: 5, bottomSnipOffset: 9, isType2S: true }),
    })
    expect(enzymeGeometry('MyNoSpacer')).toMatchObject({ spacerLen: 0, overhangLen: 4 })
    expect(enzymeGeometry('MyInside')).toBeNull()
  })
})
