// The "Mismatches (max)" control of a PCR: the most mismatches between a primer and the template that a binding site may have to be listed besides the exact sites (mismatchedBindingSites.ts has
// the rules). ONE definition for the three views of the PCR window, which share the header, as they share the "Exact 3′ match (nt)" control (PcrMatchControl.tsx).
import { type CSSProperties } from 'react'
import { CHROME_INPUT_BG, CHROME_TEXT } from '../../ui/chromeColors'
import NumberInput from '../../ui/NumberInput'
import { MISMATCH_MAX, MISMATCH_MIN } from './pcrWorkbench'

export default function PcrMismatchControl({ value, onChange, style }: { value: number; onChange: (n: number) => void; style?: CSSProperties }) {
  return (
    <label
      style={{ display: 'inline-flex', alignItems: 'center', gap: 6, fontSize: 12, ...style }}
      title="Maximum number of mismatches per binding site (at most one within the five 3′-terminal bases); 0 lists exact binding sites only"
    >
      <span style={{ opacity: 0.6 }}>Mismatches (max)</span>
      {/* NumberInput keeps what is typed until it is a whole number in range, so the field can be cleared and retyped */}
      <NumberInput min={MISMATCH_MIN} max={MISMATCH_MAX} value={value} onCommit={onChange} style={numInput} />
    </label>
  )
}

const numInput: CSSProperties = { width: 60, background: CHROME_INPUT_BG, color: CHROME_TEXT, border: '1px solid rgba(255,255,255,0.14)', borderRadius: 4, padding: '4px 6px' }
