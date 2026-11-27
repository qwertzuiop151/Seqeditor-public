// A plan that is still on screen while the next one is made (whole-app review stage 2, cc2-04) is shown next to the parts of the window only where it still says something about
// them: the left column reads its junctions by the place of the part they follow, so a part added, removed or moved makes the plan one for another list.
import { describe, expect, it } from 'vitest'
import { planIsOfThisList } from './cloningViewModel'

const list = (...ids: string[]) => ids.map((id) => ({ id }))

describe('planIsOfThisList', () => {
  it('is true for the same parts in the same order, whatever else about them changed (a rename, a turned part, a choice)', () => {
    expect(planIsOfThisList(list('a', 'b', 'c'), list('a', 'b', 'c'))).toBe(true)
    const before = [{ id: 'a', name: 'old' }, { id: 'b', name: 'B' }]
    const after = [{ id: 'a', name: 'new' }, { id: 'b', name: 'B' }]
    expect(planIsOfThisList(before, after)).toBe(true)
  })

  it('is false where a part was added, removed or moved', () => {
    expect(planIsOfThisList(list('a', 'b'), list('a', 'b', 'c'))).toBe(false)
    expect(planIsOfThisList(list('a', 'b', 'c'), list('a', 'c'))).toBe(false)
    expect(planIsOfThisList(list('a', 'b', 'c'), list('a', 'c', 'b'))).toBe(false)
    expect(planIsOfThisList(list('a', 'b', 'c'), list('x', 'b', 'c'))).toBe(false)
  })

  it('is false where there is no plan', () => {
    expect(planIsOfThisList(null, list('a', 'b'))).toBe(false)
    expect(planIsOfThisList(undefined, list('a', 'b'))).toBe(false)
  })
})
