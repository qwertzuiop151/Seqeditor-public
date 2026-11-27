// A value that follows another one once that has stayed unchanged for `ms` milliseconds: what a field is typed into at once while an expensive list or computation is built from the
// settled copy. Four windows wrote the same effect out by hand (the Golden Gate search 120 ms, the library search 120 ms, the FASTQ reads filter 180 ms, the codon seed 400 ms).
import { useEffect, useState } from 'react'

/**
 * `value` as it stood `ms` after its last change; the first render returns it at once. `value` is a plain value (text, number): it is compared by identity.
 * The second element of the pair sets the settled copy AT ONCE, for a reset that must not wait for the pause (a search field emptied by an action, where the filter has to
 * go with the text): call it together with the change of the value itself.
 */
export function useDebouncedValue<T>(value: T, ms: number): readonly [settled: T, setNow: (now: T) => void] {
  const [settled, setSettled] = useState(value)
  useEffect(() => {
    const t = setTimeout(() => setSettled(value), ms)
    return () => clearTimeout(t)
  }, [value, ms])
  return [settled, setSettled]
}
