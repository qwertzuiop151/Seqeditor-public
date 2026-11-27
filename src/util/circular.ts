// Arithmetic on a circular sequence. Positions are 0-based and the construct is a circle. The ONE definition of the remainder that stays on the circle and of the slice that runs over
// the origin: the planners, the PCR and the Golden Gate assembly each had their own copy.

/** `a` brought onto 0..n-1: the remainder of `%` is negative for a negative `a`, so a position before the origin would stand outside the circle. */
export const mod = (a: number, n: number): number => ((a % n) + n) % n

/** `len` bases from `start` on a circle, over the origin where it lies in the way; a `len` longer than the sequence goes round again. Empty for no sequence or no length. */
export function circSlice(seq: string, start: number, len: number): string {
  const n = seq.length
  if (len <= 0 || n === 0) return ''
  const s = mod(start, n)
  if (s + len <= n) return seq.slice(s, s + len)
  let out = seq.slice(s)
  while (out.length < len) out += seq.slice(0, Math.min(n, len - out.length))
  return out
}
