// A small seedable PRNG (mulberry32) + weighted choice, for the frequency-matched strategy's
// reproducible sampling. (Python used random.Random(seed); we can't reproduce its exact stream, so
// reproducibility is guaranteed WITHIN our engine by the returned seed — Max-CAI stays deterministic.)
export function mulberry32(seed: number): () => number {
  let a = seed >>> 0
  return () => {
    a = (a + 0x6d2b79f5) | 0
    let t = Math.imul(a ^ (a >>> 15), 1 | a)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

/** Pick an item with probability proportional to its weight; uniform if all weights are 0. */
export function weightedChoice<T>(items: T[], weights: number[], rng: () => number): T {
  const total = weights.reduce((a, b) => a + b, 0)
  if (total <= 0) return items[Math.floor(rng() * items.length)] ?? items[items.length - 1]
  let r = rng() * total
  for (let i = 0; i < items.length; i++) {
    r -= weights[i]
    if (r <= 0) return items[i]
  }
  return items[items.length - 1]
}
