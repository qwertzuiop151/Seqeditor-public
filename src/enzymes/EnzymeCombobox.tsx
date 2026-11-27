// An enzyme CHOSEN from a list, never typed: the chosen ones as chips, and a field whose list is the enzyme manager's own
// (same rows, same CSS, same kit annotation, same match on name or recognition site) and exists only while the field has the focus. What is offered
// is the caller's: the planners of Custom cloning offer the enzymes they can design for, a Golden Gate system offers the enzymes that cut outside
// their site and leave an overhang. `single` makes it the choice of ONE enzyme: picking replaces what is chosen.
import { useRef, useState, type CSSProperties } from 'react'
import EnzymeKitHint from './EnzymeKitHint'
import './EnzymePanel.css'

export interface EnzymeOption {
  name: string
  /** Recognition site, upper case. */
  site: string
  /** Other names of the same enzyme (isoschizomers): a search for one of them finds this row. */
  aliases?: readonly string[]
}

interface Props {
  options: readonly EnzymeOption[]
  value: string[]
  onChange: (next: string[]) => void
  /** One enzyme at most; a pick replaces the choice. */
  single?: boolean
  /** Distinct per place it is used: the input points its list at this id. */
  listId: string
  ariaLabel: string
  title?: string
  /** The field's hint while nothing is typed (default: by whether something is chosen already). */
  placeholder?: string
}

export default function EnzymeCombobox({ options, value, onChange, single = false, listId, ariaLabel, title, placeholder }: Props) {
  const [text, setText] = useState('')
  const [focused, setFocused] = useState(false)
  const inputRef = useRef<HTMLInputElement>(null)
  const chosen = new Set(value.map((n) => n.toLowerCase()))
  const q = text.trim().toLowerCase()
  // Match on the NAME, on another name of the same enzyme or on the recognition SITE, so "GGTCTC" finds BsaI and "Eco31I" finds it too.
  const aliasHit = (e: EnzymeOption) => (e.aliases ?? []).find((a) => a.toLowerCase().includes(q))
  const matches = options.filter(
    (e) => !chosen.has(e.name.toLowerCase()) && (!q || e.name.toLowerCase().includes(q) || e.site.toLowerCase().includes(q) || aliasHit(e) !== undefined),
  )

  const add = (name: string) => {
    onChange(single ? [name] : [...value, name])
    setText('')
    inputRef.current?.focus()
  }
  const remove = (name: string) => onChange(value.filter((n) => n !== name))
  const siteOf = (name: string) => options.find((e) => e.name.toLowerCase() === name.toLowerCase())?.site ?? ''

  return (
    <div style={{ display: 'flex', alignItems: 'center', gap: 5, flexWrap: 'wrap' }} title={title}>
      {value.map((n) => (
        <span key={n} style={chip}>
          <strong>{n}</strong>
          <span style={siteTxt}>{siteOf(n)}</span>
          <button type="button" style={x} aria-label={`Remove ${n}`} title={`Remove ${n}`} onClick={() => remove(n)}>
            ×
          </button>
        </span>
      ))}
      <div style={{ position: 'relative' }}>
        <input
          ref={inputRef}
          className="bp3-input bp3-small"
          value={text}
          placeholder={placeholder ?? (value.length ? (single ? 'Change enzyme' : 'Add enzyme') : 'Choose an enzyme')}
          role="combobox"
          aria-label={ariaLabel}
          aria-expanded={focused}
          aria-controls={listId}
          style={{ width: 130 }}
          onFocus={() => setFocused(true)}
          // a click on a row must land before the blur closes the list: the close is deferred by one turn, and the row acts on mousedown
          onBlur={() => window.setTimeout(() => setFocused(false), 120)}
          // Escape closes the list but leaves the focus here; typing or clicking in the field opens it again, and Enter picks only from a
          // list on screen (whole-app review packet 3: Escape, "Bs", Enter replaced the choice with an enzyme never shown).
          onChange={(e) => {
            setText(e.target.value)
            setFocused(true)
          }}
          onMouseDown={() => setFocused(true)}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && focused && matches.length) {
              e.preventDefault()
              add(matches[0].name)
            } else if (e.key === 'Escape' && focused) {
              e.preventDefault()
              setFocused(false)
            }
          }}
        />
        {focused && (
          <div className="enzyme-panel__list" id={listId} style={dropdown} role="listbox">
            {matches.length === 0 && <div className="enzyme-panel__empty">{q ? `No enzyme matches “${text.trim()}”.` : single ? 'No other enzyme is offered.' : 'Every usable enzyme is chosen.'}</div>}
            {matches.map((e) => (
              <button
                key={e.name}
                type="button"
                className="enzyme-panel__listrow"
                style={dropRow}
                onMouseDown={(ev) => {
                  ev.preventDefault()
                  add(e.name)
                }}
              >
                <span>{e.name}</span>
                {/* the other name only while it is what the search found, as the Tools menu does with its keyword (issue #79) */}
                {q && !e.name.toLowerCase().includes(q) && aliasHit(e) && <span style={siteTxt}>{aliasHit(e)}</span>}
                <EnzymeKitHint name={e.name} />
                <span style={siteTxt}>{e.site}</span>
              </button>
            ))}
          </div>
        )}
      </div>
    </div>
  )
}

const dropdown: CSSProperties = {
  position: 'absolute',
  top: '100%',
  left: 0,
  zIndex: 30,
  width: 300,
  maxHeight: 300,
  overflowY: 'auto',
  marginTop: 2,
  background: '#11151b',
  border: '1px solid rgba(255,255,255,0.18)',
  borderRadius: 4,
  boxShadow: '0 8px 24px rgba(0,0,0,0.45)',
}
const dropRow: CSSProperties = { display: 'flex', alignItems: 'baseline', gap: 6, width: '100%', textAlign: 'left', background: 'transparent', border: 'none', color: '#e8ecf2', cursor: 'pointer', font: '12px system-ui, sans-serif' }
const chip: CSSProperties = { display: 'inline-flex', alignItems: 'center', gap: 5, fontSize: 12, padding: '2px 4px 2px 7px', borderRadius: 10, border: '1px solid rgba(127,178,229,0.45)', background: 'rgba(127,178,229,0.14)' }
const siteTxt: CSSProperties = { font: '11px ui-monospace, Menlo, Consolas, monospace', opacity: 0.7 }
const x: CSSProperties = { background: 'none', border: 'none', color: '#e8ecf2', cursor: 'pointer', font: '14px system-ui', lineHeight: 1, padding: '0 3px' }
