// Annotate primers scoped to a selection that covers every base of a circular construct (Ctrl+A).
// Whole-app review packet 3, io-oligo-lists-and-primer-annotation-01: the selection 0..n-1 dropped a hit across the origin, which
// "Whole sequence" shows; two ranges with the same bases gave different hit lists.
import { describe, expect, it } from 'vitest'
import { hitsWithinSelection, matchOligos } from './oligoMatch'

let x = 12345
const rnd = () => (x = (x * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff
let seq = ''
for (let i = 0; i < 200; i++) seq += 'ACGT'[Math.floor(rnd() * 4)]
const n = seq.length
const oligos = [
  { name: 'ACROSS', sequence: seq.slice(n - 10) + seq.slice(0, 10) },
  { name: 'INSIDE', sequence: seq.slice(50, 72) },
]
const names = (hs: { name: string }[]) => hs.map((h) => h.name).sort()

describe('hitsWithinSelection on a selection of the whole circular sequence', () => {
  const { hits } = matchOligos(seq, true, oligos, { mode: 'full' })

  it('keeps the hit across the origin, as the whole sequence does', () => {
    expect(hits.some((h) => h.name === 'ACROSS' && h.end < h.start)).toBe(true)
    expect(names(hitsWithinSelection(hits, { start: 0, end: n - 1 }, n))).toEqual(names(hits))
  })

  it('controls: a selection starting elsewhere that covers every base, and a part selection', () => {
    expect(names(hitsWithinSelection(hits, { start: 37, end: 36 }, n))).toEqual(names(hits))
    expect(names(hitsWithinSelection(hits, { start: 40, end: 100 }, n))).toEqual(['INSIDE'])
    expect(names(hitsWithinSelection(hits, { start: n - 20, end: 20 }, n))).toEqual(['ACROSS'])
  })
})
