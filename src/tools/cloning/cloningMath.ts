// Small sequence helpers of the cloning planners (pure). Positions are 0-based; the construct is a circle.
import { countBases, revComp } from '../../util/dna'

export const mod = (a: number, n: number) => ((a % n) + n) % n

/** `len` bases from `start` on a circle (wraps the origin). */
export function circSlice(seq: string, start: number, len: number): string {
  const n = seq.length
  if (len <= 0 || n === 0) return ''
  const s = mod(start, n)
  if (s + len <= n) return seq.slice(s, s + len)
  let out = seq.slice(s)
  while (out.length < len) out += seq.slice(0, Math.min(n, len - out.length))
  return out
}

export const gcOf = (s: string): number => countBases(s).gc

export const isPalindrome = (s: string): boolean => s.length > 0 && s === revComp(s)

/** A run of three or more identical bases. */
export const hasRun3 = (s: string): boolean => /(.)\1\1/.test(s)

export function hamming(a: string, b: string): number {
  if (a.length !== b.length) return Math.max(a.length, b.length)
  let d = 0
  for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) d++
  return d
}

export interface NearCopy {
  /** 0-based start on the pool sequence. */
  position: number
  strand: 1 | -1
  mismatches: number
}

/**
 * Places in the pool where `query` (or its reverse complement) occurs with 1 to `maxMismatches` mismatches (substitutions only, same
 * length). An exact copy is not listed: uniqueness is judged separately. The scan walks the pool once per strand and gives up on a
 * window at its first mismatch beyond the budget, so it is linear in the pool.
 */
export function nearCopies(pool: string, circular: boolean, query: string, maxMismatches: number): NearCopy[] {
  const out: NearCopy[] = []
  const L = query.length
  if (L === 0 || maxMismatches < 1 || pool.length < L) return out
  const hay = circular ? pool + pool.slice(0, L - 1) : pool
  const windows = hay.length - L + 1
  for (const strand of [1, -1] as const) {
    const q = strand === 1 ? query : revComp(query)
    for (let i = 0; i < windows; i++) {
      let d = 0
      for (let k = 0; k < L && d <= maxMismatches; k++) if (hay.charCodeAt(i + k) !== q.charCodeAt(k)) d++
      if (d >= 1 && d <= maxMismatches) out.push({ position: i, strand, mismatches: d })
    }
  }
  return out.sort((a, b) => a.mismatches - b.mismatches || a.position - b.position)
}

/** Start indices of `needle` in `hay`, overlapping matches included. */
export function findAll(hay: string, needle: string): number[] {
  const out: number[] = []
  if (!needle) return out
  let i = hay.indexOf(needle)
  while (i >= 0) {
    out.push(i)
    i = hay.indexOf(needle, i + 1)
  }
  return out
}

/** How often `q` occurs on a circle, both strands (a palindromic `q` counts once per place). */
export function circularCopies(circle: string, q: string): number {
  const n = circle.length
  if (!q || !n) return 0
  const doubled = circle + circle.slice(0, Math.max(0, q.length - 1))
  const fwd = findAll(doubled, q).filter((i) => i < n)
  const rc = revComp(q)
  if (rc === q) return fwd.length
  return fwd.length + findAll(doubled, rc).filter((i) => i < n).length
}

/** The same circle, either strand, any start. */
export function sameCircle(a: string, b: string): boolean {
  if (a.length !== b.length || !a.length) return false
  const x = a.toUpperCase()
  const y = b.toUpperCase()
  return (y + y).includes(x) || (revComp(y) + revComp(y)).includes(x)
}

/** Position of `inner` (as a start index of its first base) inside `circle`, either strand ignored: forward only. */
export function indexOnCircle(circle: string, inner: string): number {
  return (circle + circle).indexOf(inner)
}
