// A field for a number with decimals that shows a decimal POINT whatever the machine's locale is. An `<input type="number">` shows the comma of a German Windows ("0,1"); the product is in scientific
// English for everyone (util/formatNumber.ts), so the field is a text field that is read as a number. Like NumberInput, the text is kept while it is being edited and only a valid number in range is handed on;
// a comma typed as the decimal separator is understood (the keyboard of the user may have no point on the keypad).
import { useState, type InputHTMLAttributes } from 'react'
import { parseNumberDraft } from './NumberInput'

type Props = Omit<InputHTMLAttributes<HTMLInputElement>, 'type' | 'value' | 'onChange' | 'min' | 'max'> & {
  value: number
  min: number
  onCommit: (n: number) => void
}

/** The number as the field shows it: no floating point noise (0.30000000000000004 is 0.3), a point as the separator. */
export const decimalText = (n: number): string => String(Number(n.toPrecision(12)))

export default function DecimalInput({ value, min, onCommit, onBlur, ...rest }: Props) {
  // null = not being edited, the field shows `value`
  const [draft, setDraft] = useState<string | null>(null)
  return (
    <input
      {...rest}
      type="text"
      inputMode="decimal"
      value={draft ?? decimalText(value)}
      onChange={(e) => {
        setDraft(e.target.value)
        const n = parseNumberDraft(e.target.value.replace(',', '.'), min, Infinity, false)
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
