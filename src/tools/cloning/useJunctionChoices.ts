// The choices the user makes PER JUNCTION of the parts list (the overhang of a junction; in one pot, the enzyme that cuts it), as the Custom cloning window holds them. A choice belongs to the junction it
// was made for, the PAIR of neighbouring parts (cui1-04: after "Move P2 down" the overhang chosen for P1 | P2 was applied to P1 | P3): it is kept by that pair and read by the part the junction follows
// in the list as it stands, so a choice whose junction is gone (a neighbour moved away, a part removed) is not read, and is back when the pair is neighbours again. The window holds one such table per
// kind of choice and has no code of its own for either.
import { useMemo, useState } from 'react'
import { choicesByPart, choicesOfPartsThatStay, junctionKey } from './cloningViewModel'

export function useJunctionChoices(
  parts: readonly { id: string }[],
  /** The choices a saved window came back with (cloningDocument.ts); none for a window that starts empty. */
  initial?: Readonly<Record<string, string>>,
): { byPart: Record<string, string>; byJunction: Record<string, string>; set: (partId: string, value: string | null) => void } {
  const [byJunction, setByJunction] = useState<Record<string, string>>(() => ({ ...initial }))
  const byPart = useMemo(() => choicesByPart(byJunction, parts), [byJunction, parts])
  /** Makes the choice for the junction that follows the part `partId` (no value: takes it back). A part that is no longer in the list takes its choices with it, at the next choice. */
  const set = (partId: string, value: string | null) =>
    setByJunction((old) => {
      const i = parts.findIndex((p) => p.id === partId)
      if (i < 0) return old
      const next = { ...choicesOfPartsThatStay(old, parts) }
      const key = junctionKey(partId, parts[(i + 1) % parts.length].id)
      if (value) next[key] = value
      else delete next[key]
      return next
    })
  return { byPart, byJunction, set }
}
