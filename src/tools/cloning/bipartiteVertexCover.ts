// The cheapest set of vertices of a bipartite graph that touches every edge (a minimum-weight vertex cover). The two sides are the left vertices and the right ones, every edge joins one of each, and a
// vertex costs its weight (a whole number, 0 or more; a vertex of weight 0 is in the cover for free). The cover is found as a minimum cut (Koenig's construction): source to every left vertex with the
// weight of the vertex, left to right over every edge without limit, every right vertex to sink with its weight. The vertices the cut separates from the source are the cover, so its weight is the value
// of the maximum flow and no cheaper cover exists. Used by familyPlan.ts to choose which ends of the junctions of a family make their primer without reading a neighbour.

export interface BipartiteGraph {
  /** The left vertices by id, with their weights. */
  left: ReadonlyMap<string, number>
  /** The right vertices by id, with their weights. */
  right: ReadonlyMap<string, number>
  /** Every edge joins a left vertex to a right vertex (their ids). */
  edges: readonly (readonly [string, string])[]
}

export interface VertexCover {
  left: Set<string>
  right: Set<string>
  /** The total weight of the vertices in the cover. */
  weight: number
}

export function minimumWeightVertexCover(graph: BipartiteGraph): VertexCover {
  const leftIds = [...graph.left.keys()]
  const rightIds = [...graph.right.keys()]
  const size = leftIds.length + rightIds.length + 2
  const source = size - 2
  const sink = size - 1
  const leftAt = new Map(leftIds.map((id, i) => [id, i]))
  const rightAt = new Map(rightIds.map((id, i) => [id, leftIds.length + i]))
  // the residual graph: edge e runs to[e] with capacity cap[e], its reverse is e ^ 1
  const to: number[] = []
  const cap: number[] = []
  const out: number[][] = Array.from({ length: size }, () => [])
  const add = (u: number, v: number, c: number) => {
    out[u].push(to.length)
    to.push(v)
    cap.push(c)
    out[v].push(to.length)
    to.push(u)
    cap.push(0)
  }
  for (const w of [...graph.left.values(), ...graph.right.values()]) if (!Number.isInteger(w) || w < 0) throw new Error(`a vertex weight is a whole number of 0 or more (got ${w})`)
  const unlimited = [...graph.left.values(), ...graph.right.values()].reduce((a, b) => a + b, 0) + 1
  for (const [id, w] of graph.left) add(source, leftAt.get(id)!, w)
  for (const [id, w] of graph.right) add(rightAt.get(id)!, sink, w)
  for (const [l, r] of graph.edges) {
    const a = leftAt.get(l)
    const b = rightAt.get(r)
    if (a === undefined || b === undefined) throw new Error(`an edge names a vertex that is not in the graph (${l}, ${r})`)
    add(a, b, unlimited)
  }
  // maximum flow by shortest augmenting paths; the last search, the one that finds no path, leaves the vertices reachable from the source marked
  let reached: number[] = []
  let flow = 0
  for (;;) {
    reached = new Array<number>(size).fill(-1)
    reached[source] = -2
    const queue = [source]
    for (let q = 0; q < queue.length && reached[sink] === -1; q++) {
      for (const e of out[queue[q]]) {
        const v = to[e]
        if (cap[e] > 0 && reached[v] === -1) {
          reached[v] = e
          queue.push(v)
        }
      }
    }
    if (reached[sink] === -1) break
    let push = Infinity
    for (let v = sink; v !== source; v = to[reached[v] ^ 1]) push = Math.min(push, cap[reached[v]])
    for (let v = sink; v !== source; v = to[reached[v] ^ 1]) {
      cap[reached[v]] -= push
      cap[reached[v] ^ 1] += push
    }
    flow += push
  }
  const cover: VertexCover = { left: new Set(), right: new Set(), weight: flow }
  for (const id of leftIds) if (reached[leftAt.get(id)!] === -1) cover.left.add(id)
  for (const id of rightIds) if (reached[rightAt.get(id)!] !== -1) cover.right.add(id)
  return cover
}
