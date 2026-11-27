// The "Exact 3′ match (nt)" control of a PCR: how many 3′-terminal bases of a primer must match the template exactly. ONE definition for the PCR check and Find PCR
// primers, so the floor of 10 cannot differ between them (guard: inSilicoPcr.test.ts reads this file).
import { type CSSProperties } from 'react'
import { CHROME_INPUT_BG, CHROME_TEXT } from '../../ui/chromeColors'
import NumberInput from '../../ui/NumberInput'
import { MATCH_K_MAX, MATCH_K_MIN } from './pcrWorkbench'

export default function PcrMatchControl({ k, onChange, style }: { k: number; onChange: (k: number) => void; style?: CSSProperties }) {
  return (
    <label
      style={{ display: 'inline-flex', alignItems: 'center', gap: 6, fontSize: 12, ...style }}
      title="Number of 3′-terminal bases that must match the template exactly, on either strand; 5′ mismatches are tolerated (min. 10)"
    >
      <span style={{ opacity: 0.6 }}>Exact 3′ match (nt)</span>
      {/* FLOOR RAISED 8 -> 10 (2026-07-28), and this is the case that forced it: on
090 (pMP116) with the reported two primers, k=12 gives one 860 bp product but k=8 reports a
second, 1879 bp — from a site where only 8 bases pair. Measured, a match that short
cannot be a binding site at any PCR temperature: the MOST stable 8-mer that can exist
(alternating GC) melts at 48.8 °C and this one at 14 °C, so it is not annealed while
the reaction is at 55-72 °C. Below 10, k stops reporting binding sites and starts
reporting coincidences. (7 nt tops out at 40.0 °C, 6 nt at 28.8 °C — brute-forced over
every sequence of that length; the code that computed it is in commit cc775ae.) */}

      {/* NumberInput keeps what is typed until it is a whole number in range (the old field clamped every keystroke, so typing 14 gave 20, and 12.5 was accepted) */}
      <NumberInput min={MATCH_K_MIN} max={MATCH_K_MAX} value={k} onCommit={onChange} style={numInput} />
    </label>
  )
}

const numInput: CSSProperties = { width: 60, background: CHROME_INPUT_BG, color: CHROME_TEXT, border: '1px solid rgba(255,255,255,0.14)', borderRadius: 4, padding: '4px 6px' }
