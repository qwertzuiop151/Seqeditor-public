// Correctness review 11.11.2026: a cut of a CIRCLE reported at the length itself is the origin, and every consumer that compares the number plainly has to read it that way.
// The case is real: pAGT10606 (3253 bp, circular), BsaI's forward site at 3246..3251 cuts one base behind it; OVE reports 3253, Bio.Restriction 0. A position of 3253 lies in
// NO selection (positions end at 3252), so "Enzymes cutting here" never listed that enzyme, and the Linear Map drew the cut at the far right instead of at the origin.
import { describe, expect, it } from 'vitest'
import { cutPositionIn, cutPositionsIn } from './cutPosition'
import { enzymesCuttingInRange } from './enzymesInRange'
import { resolveCutMarks } from '../map/useCutsites'

const N = 3253
const cut = (name: string, position: number, isType2S = false) => ({ topSnipPosition: position, restrictionEnzyme: { name, isType2S } })

describe('cutPositionIn', () => {
  it('brings a cut at the length itself to the origin, and leaves every other one alone', () => {
    expect(cutPositionIn(N, N)).toBe(0)
    expect(cutPositionIn(1184, N)).toBe(1184)
    expect(cutPositionIn(N + 5, N)).toBe(5)
    expect(cutPositionIn(-1, N)).toBe(N - 1)
  })

  it('says nothing where there is nothing to say: no length, not a number', () => {
    expect(cutPositionIn(3253, 0)).toBe(3253)
    expect(cutPositionIn(Number.NaN, N)).toBeNaN()
  })

  it('wraps a LIST only for a circle (a linear molecule has no origin, and OVE already omits a cut past its end)', () => {
    expect(cutPositionsIn([1184, N], N, true)).toEqual([1184, 0])
    expect(cutPositionsIn([1184, N], N, false)).toEqual([1184, N])
  })
})

describe('"Enzymes cutting here" finds a cut that sits AT the origin', () => {
  const byName = { bsai: [cut('BsaI', 1184, true), cut('BsaI', N, true)], ecori: [cut('EcoRI', 500)] }

  it('a selection over the first bases lists it', () => {
    const got = enzymesCuttingInRange(byName, 0, 99, {}, { seqLen: N, circular: true })
    expect(got.map((g) => [g.name, g.position])).toEqual([['BsaI', 0]])
  })

  it('a selection over the LAST bases does not (the cut is behind them, at the origin)', () => {
    expect(enzymesCuttingInRange(byName, N - 100, N - 1, {}, { seqLen: N, circular: true })).toEqual([])
  })

  it('a selection across the origin lists it once', () => {
    const got = enzymesCuttingInRange(byName, N - 50, 49, {}, { seqLen: N, circular: true })
    expect(got.filter((g) => g.name === 'BsaI')).toHaveLength(1)
  })

  it('the control: an ordinary cut is reported as before, and a linear molecule is left as given', () => {
    expect(enzymesCuttingInRange(byName, 400, 600, {}, { seqLen: N, circular: true }).map((g) => g.name)).toEqual(['EcoRI'])
    expect(enzymesCuttingInRange(byName, 0, 99, {}, { seqLen: N, circular: false })).toEqual([])
  })
})

describe('the custom maps draw such a cut at the origin', () => {
  it('a circular construct: the mark sits at 0, not at the length', () => {
    const marks = resolveCutMarks({ bsai: [cut('BsaI', N, true)] }, ['bsai'], { seqLen: N, circular: true })
    expect(marks.map((m) => m.position)).toEqual([0])
  })

  it('without a molecule the position is passed through (the control: nothing else changed)', () => {
    expect(resolveCutMarks({ bsai: [cut('BsaI', N, true)] }, ['bsai']).map((m) => m.position)).toEqual([N])
  })
})
