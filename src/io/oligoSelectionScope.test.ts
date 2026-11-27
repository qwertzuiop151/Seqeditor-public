// issue #89 — a selection scopes which oligo hits get annotated. The cases that matter are the ones
// where raw start/end comparison would be wrong: the selection wrapping the origin, the HIT wrapping
// the origin, and a hit that starts inside the selection but runs out the far end.
import { describe, expect, it } from 'vitest'
import { hitsWithinSelection, type OligoHit } from './oligoMatch'

const SEQ_LEN = 100
const hit = (start: number, end: number, name = 'o'): OligoHit => ({
  name,
  start,
  end,
  strand: 1,
  forward: true,
  matchLen: ((end - start + SEQ_LEN) % SEQ_LEN) + 1,
  oligoLen: ((end - start + SEQ_LEN) % SEQ_LEN) + 1,
})

describe('hitsWithinSelection', () => {
  it('returns every hit when there is no selection', () => {
    const hits = [hit(10, 19), hit(80, 89)]
    expect(hitsWithinSelection(hits, null, SEQ_LEN)).toEqual(hits)
    // A collapsed/absent selection is "no selection", not "an empty one" — OVE writes -1..-1 when a
    // click clears the range, and treating that as a filter would annotate nothing at all.
    expect(hitsWithinSelection(hits, { start: -1, end: -1 }, SEQ_LEN)).toEqual(hits)
  })

  it('keeps hits inside the selection and drops the ones outside', () => {
    const inside = hit(22, 31, 'inside')
    const outside = hit(60, 69, 'outside')
    const kept = hitsWithinSelection([inside, outside], { start: 20, end: 40 }, SEQ_LEN)
    expect(kept.map((h) => h.name)).toEqual(['inside'])
  })

  it('keeps a hit flush against either boundary', () => {
    const atStart = hit(20, 24, 'atStart')
    const atEnd = hit(36, 40, 'atEnd')
    const kept = hitsWithinSelection([atStart, atEnd], { start: 20, end: 40 }, SEQ_LEN)
    expect(kept.map((h) => h.name)).toEqual(['atStart', 'atEnd'])
  })

  it('DROPS a hit that only partially overlaps — a half-annotated primer is wrong, not smaller', () => {
    const hangsOffTheEnd = hit(38, 45, 'hangsOff')
    const startsBefore = hit(15, 25, 'startsBefore')
    expect(hitsWithinSelection([hangsOffTheEnd, startsBefore], { start: 20, end: 40 }, SEQ_LEN)).toEqual([])
  })

  it('handles a selection that SPANS THE ORIGIN (start > end)', () => {
    // selection 90..9 = 20 bases across the origin
    const sel = { start: 90, end: 9 }
    const beforeOrigin = hit(92, 96, 'beforeOrigin')
    const afterOrigin = hit(2, 6, 'afterOrigin')
    const acrossOrigin = hit(95, 4, 'acrossOrigin')
    const wellOutside = hit(40, 50, 'outside')
    const kept = hitsWithinSelection([beforeOrigin, afterOrigin, acrossOrigin, wellOutside], sel, SEQ_LEN)
    expect(kept.map((h) => h.name)).toEqual(['beforeOrigin', 'afterOrigin', 'acrossOrigin'])
  })

  it('handles a HIT that spans the origin while the selection does not', () => {
    // A wrapped hit cannot fit in a selection that does not itself reach across the origin.
    const wrapped = hit(95, 4, 'wrapped')
    expect(hitsWithinSelection([wrapped], { start: 90, end: 99 }, SEQ_LEN)).toEqual([])
  })

  it('does not let a hit sneak in by wrapping all the way round', () => {
    // Starts inside the selection, then runs past its end, round the origin, and back — the offset
    // of its START alone would say "inside", which is the trap this filter exists to avoid.
    const longWay = hit(25, 24, 'longWay') // 100 bases: the entire construct
    expect(hitsWithinSelection([longWay], { start: 20, end: 40 }, SEQ_LEN)).toEqual([])
  })
})
