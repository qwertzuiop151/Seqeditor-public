// Shared, controlled settings row for both digest tools (Optimal digest + Compare digests) — so
// the parameters and their behaviour never drift between the two windows.
import type { CSSProperties, ReactNode } from 'react'
import { MAX_ENZYMES_PER_DIGEST, comboSizeFromHigh, comboSizeFromLow, type DigestOptions } from './digestModel'
import NumberInput from '../../ui/NumberInput'

export default function DigestOptionsControls({
  value,
  onChange,
  lead,
  showFields = true,
  trailing,
  dataTour,
}: {
  /** The `data-tour` value of the row when a tour step points at it (src/tour/tourDefs.ts). */
  dataTour?: string
  value: DigestOptions
  onChange: (o: DigestOptions) => void
  /** A control of the window that stands first in the row (the Digest window's choice between
   *  suggested and chosen enzymes, issue #206). Use `OptionsField` so it is labelled like the rest. */
  lead?: ReactNode
  /** False leaves the row with `lead` alone: the settings rank suggestions and mean nothing for a
   *  digest with chosen enzymes. */
  showFields?: boolean
  /** Shown at the right end of the row (the Digest window's count of cutting enzymes and combinations). */
  trailing?: ReactNode
}) {
  const set = (patch: Partial<DigestOptions>) => onChange({ ...value, ...patch })
  const num = (v: number) => (Number.isFinite(v) ? v : 0)

  if (!showFields) return lead ? <div style={row}>{lead}</div> : null

  return (
    <div style={row} data-tour={dataTour}>
      {lead}
      <Field label="Min. band size (bp)">
        <input type="number" style={inp} value={value.minFrag} min={0} onChange={(e) => set({ minFrag: num(+e.target.value) })} />
      </Field>
      <Field label="Max. band size (bp; 0 = no limit)">
        <input type="number" style={inp} value={value.maxFrag} min={0} onChange={(e) => set({ maxFrag: num(+e.target.value) })} />
      </Field>
      {/* Clearable and retypable (whole-app review packet 3, digest-05): mapping an empty field to 1 at once made 5 typed after it 15. */}
      <Field label="Min. bands">
        <NumberInput style={inpS} value={value.minFrags} min={1} onCommit={(n) => set({ minFrags: n })} />
      </Field>
      <Field label="Max. bands">
        <NumberInput style={inpS} value={value.maxFrags} min={1} onCommit={(n) => set({ maxFrags: n })} />
      </Field>
      <Field label="Min. band separation (%)" title="Minimum size difference between neighbouring bands, in % of the larger">
        <input
          type="number"
          style={inpS}
          value={Math.round(value.minDiff * 100)}
          min={0}
          max={99}
          onChange={(e) => set({ minDiff: Math.min(0.99, Math.max(0, num(+e.target.value) / 100)) })}
        />
      </Field>
      <Field label="Enzymes per digest">
        <div style={{ display: 'flex', alignItems: 'center', gap: 4 }}>
          <input type="number" style={inpXS} value={value.comboSize[0]} min={1} max={MAX_ENZYMES_PER_DIGEST} onChange={(e) => set({ comboSize: comboSizeFromLow(e.target.value, value.comboSize) })} />
          <span style={{ opacity: 0.5 }}>-</span>
          <input type="number" style={inpXS} value={value.comboSize[1]} min={1} max={MAX_ENZYMES_PER_DIGEST} onChange={(e) => set({ comboSize: comboSizeFromHigh(e.target.value, value.comboSize) })} />
        </div>
      </Field>
      <Field label="Results shown">
        <NumberInput style={inpS} value={value.topN} min={1} onCommit={(n) => set({ topN: n })} />
      </Field>
      <label style={{ ...field, gap: 6 }}>
        <input type="checkbox" checked={value.preferShort} onChange={(e) => set({ preferShort: e.target.checked })} />
        <span style={{ fontSize: 12 }} title="Ranks by the largest band, smallest first">Prefer small fragments</span>
      </label>
      {trailing != null && <span style={{ marginLeft: 'auto', fontSize: 12, opacity: 0.7 }}>{trailing}</span>}
    </div>
  )
}

function Field({ label, title, children }: { label: string; title?: string; children: ReactNode }) {
  return (
    <label style={field} title={title}>
      <span style={lbl}>{label}</span>
      {children}
    </label>
  )
}

/** A labelled control in the look of the settings row, for a `lead` that is not an input (a group
 *  of buttons must not sit inside a <label>: a click on the caption would press the first one). */
export function OptionsField({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div style={field}>
      <span style={lbl}>{label}</span>
      {children}
    </div>
  )
}

// One row, each label beside its field (20.11.2026, approving the header proposals: a label above every field made the row twice as tall).
const row: CSSProperties = { display: 'flex', gap: 14, rowGap: 6, flexWrap: 'wrap', alignItems: 'center', padding: '6px 12px', borderBottom: '1px solid rgba(255,255,255,0.08)' }
const field: CSSProperties = { display: 'flex', alignItems: 'center', gap: 5 }
const lbl: CSSProperties = { fontSize: 11, opacity: 0.6, whiteSpace: 'nowrap' }
const base: CSSProperties = { background: '#0e1116', border: '1px solid rgba(255,255,255,0.14)', borderRadius: 4, color: '#e8ecf2', font: '13px system-ui', padding: '4px 6px' }
const inp: CSSProperties = { ...base, width: 96 }
const inpS: CSSProperties = { ...base, width: 64 }
const inpXS: CSSProperties = { ...base, width: 46 }
