// "Avoid sites" picker for the Codon window — the UI half of avoidMotifs.ts.
//
// Type an enzyme name (autocompleted from the app's enzyme database) or a raw IUPAC motif; each entry
// becomes a removable chip, and the list is remembered across sessions.
//
// EVERY ENZYME IS EQUAL HERE — no presets, no highlighted class of enzymes (the project rules rule
// #25). A "Golden Gate" one-click button existed for a few hours on 2026-07-26 and was removed: it was
// never asked for, and it presumes a workflow. The user picks what their experiment needs.
//
// Chips + "add from a database + free text" is the same shape as the primer-table picker
// (workspace/AnnotatePrimersDialog) — same interaction, so nothing new to learn.
//
// SHARED (2026-07-28, issue #78): the random sequence generator picks sites the same way, so the
// picker takes its heading and its closing sentence as props instead of being copied. Only those two
// strings are tool-specific — how the result is USED (rewrite synonymous codons vs. swap random
// bases) differs, and saying so is the caller's job. The datalist id is per-instance (useId), because
// two pickers mounted at once would otherwise share one DOM id and one of the two autocompletes.
import { useMemo, useRef, useState, type CSSProperties, type ReactNode } from 'react'
import { getAllEnzymeDefs } from '../../enzymes/enzymeData'
import { getCustomEnzymes } from '../../enzymes/enzymeStorage'
import EnzymeKitHint from '../../enzymes/EnzymeKitHint'
import { nextFieldClass } from '../../ui/nextStepField'
import '../../enzymes/EnzymePanel.css'
import { MIN_SPECIFIC_BASES, mergeAvoidMotifs, resolveAvoidToken, type AvoidMotif } from './avoidMotifs'

const CODON_HINT =
  'Both strands.'

export default function AvoidSitesPicker({
  value,
  onChange,
  label = 'Excluded sites',
  hint = CODON_HINT,
  onlyNames,
  groupMembers,
  emptyNote,
  inline = false,
  trailing,
  isNext,
  dataTour,
}: {
  /** The `data-tour` value of the picker when a tour step points at it (src/tour/tourDefs.ts). */
  dataTour?: string
  value: AvoidMotif[]
  onChange: (next: AvoidMotif[]) => void
  label?: string
  hint?: string
  /**
   * Restrict the offered enzymes to these names (lower-cased), instead of the whole universe.
   *
   * Added for silent mutations (#81), where the list is "sites to REMOVE from this region" and
   * the point is decisive: offering all 353 enzymes when three of them actually cut here is
   * not a choice, it is a haystack. Typing a free motif is unaffected — the restriction is on what
   * the list SUGGESTS, never on what the user is allowed to enter.
   */
  onlyNames?: ReadonlySet<string>
  /**
   * Interchangeable enzymes the offered name stands for, keyed by that name (issue #118 follow-up).
   * Rendered as "+n" with the members in the tooltip, exactly as "Enzymes cutting here" does — a
   * shortened list that does not say what it dropped reads as "MboI is not available here", which
   * is false. Absent = no grouping, every row stands for itself.
   */
  groupMembers?: ReadonlyMap<string, readonly string[]>
  /** Shown in place of the list when `onlyNames` leaves nothing to offer. */
  emptyNote?: string
  /**
   * ONE row: the label beside the field, the chips after it, the hint as the tooltip of label and field (20.11.2026, approving the header proposals for
   * Random sequence and Silent mutations: the picker took four rows above the module's result). The stacked form stays the default.
   */
  inline?: boolean
  /** In the one-row form, shown at the right end of the row (a count that belongs to the picker's subject). */
  trailing?: ReactNode
  /**
   * Choosing the sites is the NEXT STEP of the window (where the next step is a field or a picker, exactly that element carries the emphasis of the next step): the field takes
   * the look of the input field that is the next step (ui/nextStepField.tsx) and the label is read at normal size and contrast. Left out, the picker is as it was (Codon window: the avoid list is
   * a standing preference, never a required step); `false` is a picker that is not the next step now.
   */
  isNext?: boolean
}) {
  const [text, setText] = useState('')
  const [error, setError] = useState<string | null>(null)
  // The list is gated on FOCUS (2026-07-28): the browser's native <datalist> dropped a bare
  // 353-name list over the window whenever the field was touched, and could show neither the kit name
  // nor the recognition site. This is the enzyme manager's own list — same rows, same CSS, same kit
  // annotation — and it exists only while the field is actually focused.
  const [focused, setFocused] = useState(false)
  const inputRef = useRef<HTMLInputElement>(null)

  // The full enzyme universe (OVE's canonical set + the user's custom enzymes), read once.
  const enzymes = useMemo(() => getAllEnzymeDefs(getCustomEnzymes()), [])
  // `enzymes` stays the FULL universe on purpose: it is what a typed token is resolved against, so a
  // name outside the offered subset still resolves instead of being rejected as unknown.
  const sorted = useMemo(
    () =>
      [...enzymes]
        .filter((e) => !onlyNames || onlyNames.has(e.name.toLowerCase()))
        .sort((a, b) => a.name.localeCompare(b.name, undefined, { sensitivity: 'base' })),
    [enzymes, onlyNames],
  )
  const q = text.trim().toLowerCase()
  // Match on the NAME or on the recognition SITE, so "GAATTC" finds EcoRI — the user may know the
  // sequence they must not contain without knowing which enzyme makes it.
  const matches = useMemo(
    () =>
      (q ? sorted.filter((e) => e.name.toLowerCase().includes(q) || (e.site || '').toLowerCase().includes(q)) : sorted)
        .slice(0, 400),
    [sorted, q],
  )

  const add = (token: string) => {
    const resolved = resolveAvoidToken(token, enzymes)
    if (!resolved) {
      // Say which of the two things it failed to be — a silent no-op here reads as a broken field.
      setError(`"${token.trim()}" is not an enzyme name or an IUPAC motif (min. ${MIN_SPECIFIC_BASES} unambiguous bases).`)
      return
    }
    setError(null)
    onChange(mergeAvoidMotifs([...value, resolved]))
    setText('')
    inputRef.current?.focus()
  }

  const remove = (motif: string) => onChange(value.filter((m) => m.motif !== motif))

  return (
    <div style={inline ? wrapInline : wrap} data-tour={dataTour}>
      <span style={isNext ? lblNext : lbl} title={inline ? hint : undefined}>
        {label}
      </span>
      <div style={row}>
        <div style={{ position: 'relative' }} className={isNext === undefined ? undefined : nextFieldClass(isNext)}>
          <input
            ref={inputRef}
            value={text}
            placeholder="Enzyme name or DNA motif"
            title={inline ? hint : undefined}
            role="combobox"
            aria-expanded={focused}
            aria-controls="avoid-sites-enzyme-list"
            onFocus={() => setFocused(true)}
            // A click on a row must land BEFORE the blur tears the list down, so the close is
            // deferred by one turn; mousedown on the row (below) does the work either way.
            onBlur={() => window.setTimeout(() => setFocused(false), 120)}
            onChange={(e) => {
              setText(e.target.value)
              setError(null)
            }}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                e.preventDefault()
                add(text)
              } else if (e.key === 'Escape' && focused) {
                e.preventDefault()
                setFocused(false)
              }
            }}
            style={input}
          />
          {focused && (
            <div className="enzyme-panel__list" id="avoid-sites-enzyme-list" style={dropdown} role="listbox">
              {matches.length === 0 && (
                <div className="enzyme-panel__empty">
                  {emptyNote && !text.trim()
                    ? emptyNote
                    : `No enzyme matches “${text.trim()}”.`}
                </div>
              )}
              {matches.map((e) => (
                <button
                  key={e.name}
                  type="button"
                  className="enzyme-panel__listrow"
                  style={dropRow}
                  // mousedown, not click: the input's blur fires first on click and would close the
                  // list out from under the pointer.
                  onMouseDown={(ev) => {
                    ev.preventDefault()
                    add(e.name)
                  }}
                >
                  <span>{e.name}</span>
                  <EnzymeKitHint name={e.name} />
                  {(() => {
                    const others = (groupMembers?.get(e.name) || []).filter((m) => m !== e.name)
                    return others.length ? (
                      <span style={siteTxt} title={`Isoschizomers: ${others.join(', ')}`}>
                        +{others.length}
                      </span>
                    ) : null
                  })()}
                  <span style={siteTxt}>{(e.site || '').toUpperCase()}</span>
                </button>
              ))}
            </div>
          )}
        </div>
        <button type="button" className="bp3-button bp3-small" onClick={() => add(text)} disabled={!text.trim()}>
          Add
        </button>
        {value.length > 0 && (
          <button type="button" className="bp3-button bp3-small" onClick={() => onChange([])}>
            Clear
          </button>
        )}
      </div>

      {value.length > 0 && (
        <div style={chips}>
          {value.map((m) => (
            <span key={m.motif} style={chip}>
              <strong>{m.label}</strong>
              {m.fromEnzyme && <span style={siteTxt}>{m.motif}</span>}
              <button
                type="button"
                onClick={() => remove(m.motif)}
                aria-label={`Remove ${m.label}`}
                title={`Remove ${m.label}`}
                style={x}
              >
                ×
              </button>
            </span>
          ))}
        </div>
      )}

      {error && <span style={err}>{error}</span>}
      {!inline && <span style={hintStyle}>{hint}</span>}
      {inline && trailing != null && <span style={{ marginLeft: 'auto' }}>{trailing}</span>}
    </div>
  )
}

const wrap: CSSProperties = { display: 'flex', flexDirection: 'column', gap: 4, minWidth: 320 }
const wrapInline: CSSProperties = { display: 'flex', flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', gap: 8, minWidth: 0 }
const lbl: CSSProperties = { fontSize: 11, opacity: 0.6 }
// the label of the picker while choosing the sites is the next step: the name of that step, at the size of the window's own text
const lblNext: CSSProperties = { fontSize: 13, fontWeight: 600 }
const row: CSSProperties = { display: 'flex', gap: 6, alignItems: 'center', flexWrap: 'wrap' }
const input: CSSProperties = {
  background: '#0e1116',
  border: '1px solid rgba(255,255,255,0.14)',
  borderRadius: 4,
  color: '#e8ecf2',
  font: '13px system-ui',
  padding: '4px 6px',
  width: 210,
}
// Sits over whatever is below rather than pushing the dialog around; the enzyme manager's own list
// styling (EnzymePanel.css) supplies the rows, so the two lists cannot drift apart visually.
const dropdown: CSSProperties = {
  position: 'absolute',
  top: '100%',
  left: 0,
  zIndex: 30,
  width: 300,
  maxHeight: 260,
  overflowY: 'auto',
  marginTop: 2,
  background: '#11151b',
  border: '1px solid rgba(255,255,255,0.18)',
  borderRadius: 4,
  boxShadow: '0 8px 24px rgba(0,0,0,0.45)',
}
const dropRow: CSSProperties = {
  display: 'flex',
  alignItems: 'baseline',
  gap: 6,
  width: '100%',
  textAlign: 'left',
  background: 'transparent',
  border: 'none',
  color: '#e8ecf2',
  cursor: 'pointer',
  font: '12px system-ui, sans-serif',
}
const chips: CSSProperties = { display: 'flex', gap: 5, flexWrap: 'wrap' }
const chip: CSSProperties = {
  display: 'inline-flex',
  alignItems: 'center',
  gap: 5,
  fontSize: 12,
  padding: '2px 4px 2px 7px',
  borderRadius: 10,
  border: '1px solid rgba(127,178,229,0.45)',
  background: 'rgba(127,178,229,0.14)',
}
const siteTxt: CSSProperties = { font: '11px ui-monospace, Menlo, Consolas, monospace', opacity: 0.7 }
const x: CSSProperties = {
  background: 'none',
  border: 'none',
  color: '#e8ecf2',
  cursor: 'pointer',
  font: '14px system-ui',
  lineHeight: 1,
  padding: '0 3px',
}
const err: CSSProperties = { fontSize: 12, color: '#e4a15c' }
const hintStyle: CSSProperties = { fontSize: 11, opacity: 0.5 }
