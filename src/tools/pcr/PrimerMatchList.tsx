// The list that drops down under the search field of the Manual PCR: what the field holds, read as primers ("Add as primer"), and the oligos of the loaded tables that match it.
// "Add all" is offered for 2 up to MAX_REACTION_PRIMERS matches; over that the reaction could not hold them, and the list says so where the button would stand.
import type { CSSProperties } from 'react'
import type { PcrPrimer } from './inSilicoPcr'
import { MAX_REACTION_PRIMERS, primerKey, primerLength } from './pcrWorkbench'

/** How many of the matches are listed one by one. */
const SHOWN = 40

/** The sentence that stands where "Add all" is missing because there are more matches than the reaction holds. */
export const tooManyMatchesNote = `More than ${MAX_REACTION_PRIMERS} matches; refine the search to add all of them.`

export default function PrimerMatchList({
  typed,
  whyTyped,
  onAddTyped,
  matches,
  matchingCount,
  query,
  whyAll,
  onAddAll,
  whyPick,
  onPick,
}: {
  /** The field's text read as primers. */
  typed: PcrPrimer[]
  /** Why the typed primers cannot be added, or null. */
  whyTyped: string | null
  onAddTyped: () => void
  /** The oligos of the tables that match the field and are not in the reaction. */
  matches: PcrPrimer[]
  /** How many oligos match the field, the ones in the reaction included (an empty list has two reasons). */
  matchingCount: number
  query: string
  /** Why every match cannot be added, or null. */
  whyAll: string | null
  onAddAll: () => void
  /** Why one primer cannot be added, or null. */
  whyPick: string | null
  onPick: (p: PcrPrimer) => void
}) {
  return (
    <div style={dropdown}>
      {typed.length > 0 && (
        <button type="button" style={{ ...dbRow, fontWeight: 600, ...(whyTyped ? dbRowOff : {}) }} disabled={!!whyTyped} title={whyTyped ?? undefined} onClick={onAddTyped}>
          <span>+ Add as primer{typed.length > 1 ? `s (${typed.length})` : ''}</span>
          <span style={lengthLabel}>{typed.length === 1 ? `${primerLength(typed[0])} nt` : ''}</span>
        </button>
      )}
      {matches.length === 0 ? (
        typed.length === 0 && (
          <div style={{ fontSize: 12, opacity: 0.5, padding: '6px 8px' }}>
            {matchingCount > 0 ? `Every primer matching “${query}” is already in the reaction.` : `No primer matches “${query}”.`}
          </div>
        )
      ) : (
        <>
          {matches.length > 1 && matches.length <= MAX_REACTION_PRIMERS && (
            <button type="button" style={{ ...dbRow, opacity: 0.85, ...(whyAll ? dbRowOff : {}) }} disabled={!!whyAll} title={whyAll ?? undefined} onClick={onAddAll}>
              <span style={{ fontWeight: 600 }}>+ Add all {matches.length} matches</span>
            </button>
          )}
          {matches.length > MAX_REACTION_PRIMERS && <div style={note}>{tooManyMatchesNote}</div>}
          {matches.slice(0, SHOWN).map((o) => (
            <button key={primerKey(o)} type="button" style={{ ...dbRow, ...(whyPick ? dbRowOff : {}) }} disabled={!!whyPick} title={whyPick ?? o.sequence} onClick={() => onPick(o)}>
              <span style={{ fontWeight: 600 }}>+ {o.name}</span>
              <span style={lengthLabel}>{primerLength(o)} nt</span>
            </button>
          ))}
          {matches.length > SHOWN && <div style={note}>…{matches.length - SHOWN} more; refine the search</div>}
        </>
      )}
    </div>
  )
}

const dropdown: CSSProperties = { position: 'absolute', top: '100%', left: 0, right: 0, marginTop: 2, zIndex: 5, maxHeight: 260, overflowY: 'auto', border: '1px solid rgba(255,255,255,0.16)', borderRadius: 4, background: '#171c23', boxShadow: '0 8px 24px rgba(0,0,0,0.45)' }
const dbRow: CSSProperties = { display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8, width: '100%', textAlign: 'left', border: 'none', borderBottom: '1px solid rgba(255,255,255,0.05)', background: 'transparent', color: '#e8ecf2', cursor: 'pointer', padding: '4px 8px', font: '12px system-ui, sans-serif' }
const dbRowOff: CSSProperties = { opacity: 0.45, cursor: 'default' }
const note: CSSProperties = { fontSize: 11, opacity: 0.5, padding: '4px 8px' }
/** The length of a primer, small and dim, as the list and the reaction show it. */
export const lengthLabel: CSSProperties = { opacity: 0.5, fontSize: 11, fontFamily: 'ui-monospace, monospace' }
