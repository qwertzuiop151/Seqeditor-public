// A number field that can be cleared and retyped: the text is kept while it is being edited, and only a valid number in range is
// handed on. A controlled `<input type="number">` that maps an empty field to its minimum at once could never be empty, so clearing
// it and typing 500 gave 1500 (whole-app review: Random sequence length, Digest options).
import { useState, type InputHTMLAttributes } from 'react'

/**
 * The number a draft text stands for, or null while it is not one yet: empty, not a number, below `min` (a first digit on the way
 * to a larger number), or not whole when `integer`. Above `max` is clamped to `max`.
 */
export function parseNumberDraft(text: string, min: number, max = Infinity, integer = true): number | null {
  const t = text.trim()
  if (t === '') return null
  const n = Number(t)
  if (!Number.isFinite(n)) return null
  if (integer && !Number.isInteger(n)) return null
  if (n < min) return null
  return Math.min(max, n)
}

type Props = Omit<InputHTMLAttributes<HTMLInputElement>, 'type' | 'value' | 'onChange' | 'min' | 'max'> & {
  value: number
  min: number
  /** Upper bound; none when left out. */
  max?: number
  /** Only whole numbers (default). */
  integer?: boolean
  onCommit: (n: number) => void
}

export default function NumberInput({ value, min, max, integer = true, onCommit, onBlur, ...rest }: Props) {
  // null = not being edited, the field shows `value`
  const [draft, setDraft] = useState<string | null>(null)
  return (
    <input
      {...rest}
      type="number"
      min={min}
      max={max}
      value={draft ?? String(value)}
      onChange={(e) => {
        setDraft(e.target.value)
        const n = parseNumberDraft(e.target.value, min, max, integer)
        if (n != null && n !== value) onCommit(n)
      }}
      onBlur={(e) => {
        // leaving the field shows the value in force (an unfinished or out-of-range draft is not applied)
        setDraft(null)
        onBlur?.(e)
      }}
    />
  )
}
