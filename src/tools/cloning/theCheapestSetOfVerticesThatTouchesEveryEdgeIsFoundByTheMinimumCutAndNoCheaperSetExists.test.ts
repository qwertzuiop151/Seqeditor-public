// The minimum-weight vertex cover of a bipartite graph (bipartiteVertexCover.ts) against the definition: of every set of vertices that touches every edge, the cover is one of the cheapest. The expected
// weight is found by trying EVERY subset of the vertices, so no line of the code under test is used to work it out.
import { describe, expect, it } from 'vitest'
import { minimumWeightVertexCover, type BipartiteGraph } from './bipartiteVertexCover'
import { mulberry32 } from '../codon/rng'

/** The weight of the cheapest set that touches every edge, by trying all of them. */
function cheapestByTryingEverySubset(g: BipartiteGraph): number {
  const left = [...g.left]
  const right = [...g.right]
  const all = [...left.map(([id, w]) => ({ side: 'l', id, w })), ...right.map(([id, w]) => ({ side: 'r', id, w }))]
  let best = Infinity
  for (let mask = 0; mask < 1 << all.length; mask++) {
    const chosen = new Set(all.filter((_, i) => mask & (1 << i)).map((v) => v.side + v.id))
    if (!g.edges.every(([l, r]) => chosen.has('l' + l) || chosen.has('r' + r))) continue
    best = Math.min(best, all.filter((_, i) => mask & (1 << i)).reduce((a, v) => a + v.w, 0))
  }
  return best
}

const weightOf = (g: BipartiteGraph, cover: { left: Set<string>; right: Set<string> }) => [...cover.left].reduce((a, id) => a + g.left.get(id)!, 0) + [...cover.right].reduce((a, id) => a + g.right.get(id)!, 0)

describe('the minimum-weight vertex cover of a bipartite graph', () => {
  it('is a set that touches every edge and weighs as little as any such set, on 300 random graphs', () => {
    const rnd = mulberry32(20261209)
    for (let k = 0; k < 300; k++) {
      const nl = 1 + Math.floor(rnd() * 5)
      const nr = 1 + Math.floor(rnd() * 5)
      const left = new Map(Array.from({ length: nl }, (_, i) => [`L${i}`, Math.floor(rnd() * 5)] as const))
      const right = new Map(Array.from({ length: nr }, (_, i) => [`R${i}`, Math.floor(rnd() * 5)] as const))
      const edges: [string, string][] = []
      for (let i = 0; i < nl; i++) for (let j = 0; j < nr; j++) if (rnd() < 0.4) edges.push([`L${i}`, `R${j}`])
      const g: BipartiteGraph = { left, right, edges }
      const cover = minimumWeightVertexCover(g)
      // it touches every edge
      for (const [l, r] of edges) expect(cover.left.has(l) || cover.right.has(r), `edge ${l} ${r} of graph ${k}`).toBe(true)
      // its weight is what it says and is the least there is
      expect(weightOf(g, cover), `weight of the cover of graph ${k}`).toBe(cover.weight)
      expect(cover.weight, `the cheapest cover of graph ${k}`).toBe(cheapestByTryingEverySubset(g))
    }
  })

  it('takes the one vertex that all the edges of a star share, however many edges there are', () => {
    // one part that stays (left) next to four variants of the module that changes (right): the cover is the part that stays
    const left = new Map([['stays', 1]])
    const right = new Map(['a', 'b', 'c', 'd'].map((v) => [v, 1] as const))
    const edges = ['a', 'b', 'c', 'd'].map((v) => ['stays', v] as [string, string])
    const cover = minimumWeightVertexCover({ left, right, edges })
    expect([...cover.left]).toEqual(['stays'])
    expect(cover.right.size).toBe(0)
    expect(cover.weight).toBe(1)
  })

  it('puts a vertex of weight 0 in the cover instead of a vertex that costs something', () => {
    // an edge between a vertex that costs nothing (its oligo exists already) and one that costs 1
    const cover = minimumWeightVertexCover({ left: new Map([['free', 0]]), right: new Map([['dear', 1]]), edges: [['free', 'dear']] })
    expect([...cover.left]).toEqual(['free'])
    expect(cover.right.size).toBe(0)
    const flipped = minimumWeightVertexCover({ left: new Map([['dear', 1]]), right: new Map([['free', 0]]), edges: [['dear', 'free']] })
    expect([...flipped.right]).toEqual(['free'])
    expect(flipped.left.size).toBe(0)
  })

  it('leaves a vertex without an edge out, and refuses a weight that is no whole number and an edge to a vertex that is not there', () => {
    const cover = minimumWeightVertexCover({ left: new Map([['alone', 3]]), right: new Map([['also', 3]]), edges: [] })
    expect(cover.left.size + cover.right.size).toBe(0)
    expect(() => minimumWeightVertexCover({ left: new Map([['x', 0.5]]), right: new Map(), edges: [] })).toThrow(/whole number/)
    expect(() => minimumWeightVertexCover({ left: new Map([['x', 1]]), right: new Map([['y', 1]]), edges: [['x', 'nope']] })).toThrow(/not in the graph/)
  })
})
