// The melting temperature the lab's G/C rules stand for. A rule such as "an overlap carries at least 10 G/C of its 20 nt" is a way to say "the overlap holds as firmly as the standard one"; for A/T-rich DNA the
// same hold is reached with a LONGER overlap, not with the G/C count (measured: `dev/cloning/overlap-melting-temperature-of-at-rich-and-gc-rich-overlaps-census.mjs`: the standard overlap of 20 nt with 10 G/C melts at
// 54.0 C, an overlap of DNA with 25 % G/C reaches that at 32 to 34 nt, with 30 % at 29 nt, with 20 % at 37 nt). This is the melting temperature of the standard: the mean of the nearest-neighbour Tm (`primerTm`)
// over a fixed set of arrangements of its G/C among its bases, the same numbers every time.
import { primerTm } from '../../seqview/primerTm'

const SAMPLES = 200
const cache = new Map<string, number>()

/** The mean melting temperature (C) of a stretch of `length` nt with exactly `gc` G/C, in every arrangement a fixed set of pseudo-random ones stands for. */
export function standardMeltingTemperature(length: number, gc: number): number {
  const key = `${length}|${gc}`
  const hit = cache.get(key)
  if (hit !== undefined) return hit
  const len = Math.max(10, Math.round(length))
  const g = Math.min(len, Math.max(0, Math.round(gc)))
  let x = 12345
  const rnd = () => ((x = (Math.imul(x, 1103515245) + 12345) & 0x7fffffff) >> 8) / 0x7fffff
  let sum = 0
  let n = 0
  for (let k = 0; k < SAMPLES; k++) {
    const slots = [...Array(len).keys()]
    for (let i = len - 1; i > 0; i--) {
      const j = Math.floor(rnd() * (i + 1))
      ;[slots[i], slots[j]] = [slots[j], slots[i]]
    }
    const strong = new Set(slots.slice(0, g))
    let seq = ''
    for (let i = 0; i < len; i++) seq += strong.has(i) ? 'GC'[Math.floor(rnd() * 2)] : 'AT'[Math.floor(rnd() * 2)]
    const tm = primerTm(seq)
    if (tm !== null) {
      sum += tm
      n++
    }
  }
  const mean = n ? sum / n : 0
  cache.set(key, mean)
  return mean
}
