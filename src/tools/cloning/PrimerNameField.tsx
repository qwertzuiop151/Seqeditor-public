// The name of one oligo of a plan, editable in place. The draft is kept in the field and handed over when the field is left or Enter is pressed (a
// plan is renamed as a whole, so it must not change on every key); Escape drops the draft. Clearing the field takes the name of its own away, and
// the name the planners gave comes back. A name that cannot go into the oligo tables is marked, with the reason as its tooltip. The proposed name is selected where the field is entered.
import { useRef, useState } from 'react'

export default function PrimerNameField({ value, placeholder, conflict, onCommit }: { value: string; placeholder: string; conflict?: string; onCommit: (name: string) => void }) {
  const [draft, setDraft] = useState<string | null>(null)
  const cancelled = useRef(false)
  const finish = () => {
    if (!cancelled.current && draft !== null && draft !== value) onCommit(draft)
    cancelled.current = false
    setDraft(null)
  }
  return (
    <input
      className="bp3-input bp3-small"
      style={{ width: 150, fontWeight: 600, ...(conflict ? { boxShadow: 'inset 0 0 0 1px #e4a15c' } : null) }}
      value={draft ?? value}
      placeholder={placeholder}
      aria-label="Oligo name"
      title={conflict ?? 'Name of this oligo: used on the junction lines, in the steps, on the product and the map, and when the oligo is added to the oligo tables'}
      // The name the planners (or the design) gave is a proposal: entering the field selects it, so typing names the oligo at once. A name the user gave, or one that Number oligos took from the
      // list, is left alone: a click puts the caret there. The focus is in the field already, so the text can be selected right away (ui/startRename.ts has the order for a field that is not focused yet).
      onFocus={(e) => {
        if (value === placeholder) e.currentTarget.select()
      }}
      onChange={(e) => setDraft(e.target.value)}
      onBlur={finish}
      onKeyDown={(e) => {
        if (e.key === 'Enter') e.currentTarget.blur()
        if (e.key === 'Escape') {
          cancelled.current = true
          e.currentTarget.blur()
        }
      }}
    />
  )
}
