// The name of one oligo of a plan, editable in place. The draft is kept in the field and handed over when the field is left or Enter is pressed (a
// plan is renamed as a whole, so it must not change on every key); Escape drops the draft. Clearing the field takes the name of its own away, and
// the name the planners gave comes back. A name that cannot go into the oligo tables is marked, with the reason as its tooltip.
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
