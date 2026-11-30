// The simulation of the overlap extension is the verdict on the tiles, not the tiler's own belief: a plan whose tiles do not assemble the part, or assemble something that is no stretch of it, carries a
// problem that says so, and a plan with a problem is not clean. The tiler cannot be made to give a wrong tiling from outside, so its answer is changed here (the module is replaced by a copy whose
// designTiles drops a tile, or changes one base of one, after the real design).
import { describe, expect, it, vi } from 'vitest'
import { isFailure, type CloningPart } from './cloningTypes'
import { planCloning } from './planCloning'
import { part, randomDna } from './cloningTestSequences'

const state = vi.hoisted(() => ({ mode: 'drop' as 'drop' | 'wrong' }))

vi.mock('./overlapExtension', async (importOriginal) => {
  const original = await importOriginal<typeof import('./overlapExtension')>()
  return {
    ...original,
    designTiles: (input: Parameters<typeof original.designTiles>[0]) => {
      const result = original.designTiles(input)
      if (!result.ok) return result
      const tiles =
        state.mode === 'drop'
          ? result.design.tiles.filter((_, i) => i !== 1)
          : result.design.tiles.map((t, i) => (i === 1 ? { ...t, sequence: t.sequence.slice(0, 30) + (t.sequence[30] === 'A' ? 'C' : 'A') + t.sequence.slice(31) } : t))
      return { ok: true as const, design: { ...result.design, tiles } }
    },
  }
})

const source = randomDna(3000, 61)
const cassette: CloningPart = { id: 'X', name: 'Cassette', sequence: source.slice(1000, 1300), template: { sequence: source, circular: true, start: 1000 }, madeBy: 'overlap' }
const planned = () => {
  const plan = planCloning([part('A', 600, 1), cassette, part('B', 600, 3), part('C', 600, 4)], { chemistry: 'typeIIS', typeIIS: { stages: 'single' } })
  if (isFailure(plan)) throw new Error(plan.reason)
  return plan
}

describe('tiles that do not belong to the part', () => {
  it('a missing tile leaves a gap: the oligos do not assemble the part, and the plan says so', () => {
    state.mode = 'drop'
    const plan = planned()
    expect(plan.verification.problems.some((p) => p.startsWith('Cassette: the oligos of the overlap extension do not assemble the part'))).toBe(true)
  })

  it('a tile with a wrong base makes strands that are no stretch of the part, and the plan says so', () => {
    state.mode = 'wrong'
    const plan = planned()
    expect(plan.verification.problems.some((p) => /^Cassette: the overlap extension also makes \d+ strands? that (is|are) no stretch of the part$/.test(p))).toBe(true)
  })

  it('a plan with such a problem is not clean', () => {
    state.mode = 'wrong'
    expect(planned().verification.problems.length).toBeGreaterThan(0)
  })
})
