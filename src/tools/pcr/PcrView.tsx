// PCR with CHOSEN primers: the Manual part of the PCR window (PcrWorkbenchView). Until 2026-11-19 this file was the
// whole "PCR specificity check" window; the header (3' match, topology) and the oligo tables are the frame's now,
// because the suggested pairs use the same ones.
//
// Primers come from the SHARED primer database (the same accumulating oligo-table set the Annotate-Primers route
// uses), with a LIVE search to pick the relevant primers out of a large table. It shows every binding site, every
// amplicon each primer pair would make, and a predicted gel. Surfaces the mispriming a naive check misses: a primer
// whose 3' end sits in a duplicated motif binds twice, and the resulting SHORT product out-competes the intended one.
//
// LAYOUT (module review 2026-10-11, a project rule): two columns like the manual digest. Left = which primers are in
// the reaction (one search field that also takes a pasted sequence or FASTA block, "Pick from map", the primer
// list). Right = what comes out (gel, products, binding sites).
import { useMemo, useState, type ClipboardEvent, type CSSProperties, type KeyboardEvent } from 'react'
import { inSilicoPcr, type PcrPrimer } from './inSilicoPcr'
import PcrResultPanel from './PcrResultPanel'
import { parsePrimers } from './parsePrimers'
import { addToReaction, MAX_REACTION_PRIMERS, nameTypedPrimers, primerKey, primerLength, reactionOf, whyNotAdded, type ReactionEntry } from './pcrWorkbench'
import type { ToolResultApi } from '../toolTypes'
import { toolBody } from '../toolWindowStyles'
import { CHROME_INPUT_BG, CHROME_MUTED, CHROME_TEXT } from '../../ui/chromeColors'

// How many primers one reaction holds (MAX_REACTION_PRIMERS) bounds the (fwd×rev) amplicon enumeration, so a huge table can't freeze
// the window — mirrors issue #46's search guard. The live search is how you get under the cap. What does not fit is NOT added (all or none), and
// the control that would add it is disabled with the reason in its tooltip (review findings pcr1-08 / pcr2-08).
// A typed or pasted sequence is offered as a primer from this length on: below 10 nt it cannot be a
// binding site (see the k floor in the header) and is far more likely a search for a name or motif.
const MIN_TYPED_PRIMER = 10

export default function PcrManualPanel({
  sequence,
  circular,
  k,
  tableOligos,
  selected,
  setSelected,
  fromMap,
  setFromMap,
  api,
}: {
  sequence: string
  /** The topology the window is set to, never the one of the file (issues #66/#74). */
  circular: boolean
  k: number
  /** Every oligo of the loaded tables (the frame holds the tables; the suggested pairs read the same). */
  tableOligos: PcrPrimer[]
  /** The reaction: the primers picked for THIS PCR, held by the frame so they outlast a change of view. */
  selected: PcrPrimer[]
  setSelected: (next: PcrPrimer[]) => void
  /** Names of primers that came from the MAP: the map holds only their binding bases, so they are completed from the
   *  oligo table by name (issue #142, mapPrimerTail.ts). Resolved live, so a table loaded later still completes them. */
  fromMap: ReadonlySet<string>
  setFromMap: (next: Set<string>) => void
  api: ToolResultApi
}) {
  const [query, setQuery] = useState('')

  // The reaction as it is simulated AND listed (reactionOf): a map primer completed from the oligo table is ONE primer with the table's own entry, and two different
  // primers under one name (two tables, one name; a pair of one name) are told apart by name, so the list on the left and the tables of the result carry the
  // same names (inSilicoPcr keys its result by name).
  const reaction = useMemo(() => reactionOf(selected, fromMap, tableOligos), [selected, fromMap, tableOligos])
  const primers = useMemo(() => reaction.map((e) => e.primer), [reaction])

  // Live search across the primer database (match by oligo name OR sequence, case-insensitive).
  const q = query.trim().toUpperCase()
  // `matchingCount` is before the already-chosen ones are taken out: an empty list then has two
  // different reasons, and the message must name the one that holds (a project rule — it said "No
  // primer matches" right after both matches had been added, UX review 09.10.2026).
  const { dbMatches, matchingCount } = useMemo(() => {
    const chosen = new Set(reaction.map((e) => e.key))
    const src = q ? tableOligos.filter((o) => o.name.toUpperCase().includes(q) || o.sequence.toUpperCase().includes(q)) : tableOligos
    return { dbMatches: src.filter((o) => !chosen.has(primerKey(o))), matchingCount: src.length }
  }, [tableOligos, q, reaction])

  // What the field holds, read as primers ("name sequence" or a bare sequence of >= 10 nt), so a
  // primer that is in no table can be added from the same field. Primers given as a bare sequence have no name: each is numbered after the
  // primers already in the reaction (nameTypedPrimers), so two never share one, and one the reaction holds already is no new primer.
  const typedPrimers = useMemo(
    () => parsePrimers(query).filter((p) => p.sequence.replace(/[^A-Za-z]/g, '').length >= MIN_TYPED_PRIMER),
    [query],
  )
  const typedAdd = useMemo(() => addToReaction(selected, nameTypedPrimers(typedPrimers, selected)), [typedPrimers, selected])

  // Adding is all or none (addToReaction): what does not fit under the cap is not added, and the control that would add it is disabled with the reason.
  const addPrimers = (ps: PcrPrimer[]): boolean => {
    const add = addToReaction(selected, ps)
    if (add.refused.length) return false
    if (add.added.length) setSelected(add.next)
    return true
  }
  const addPrimer = (p: PcrPrimer) => addPrimers([p])
  const removeEntry = (e: ReactionEntry) => {
    const gone = new Set(e.sources.map(primerKey))
    setSelected(selected.filter((x) => !gone.has(primerKey(x))))
  }
  const whyPick = whyNotAdded(selected.length, 1)
  const whyAll = whyNotAdded(selected.length, dbMatches.length)
  const whyTyped = typedAdd.refused.length ? whyNotAdded(selected.length, typedAdd.refused.length) : null
  const addAllMatches = () => {
    if (addPrimers(dbMatches)) setQuery('') // the search is answered; leaving it open showed an empty list under it
  }
  const addTyped = () => {
    if (typedAdd.refused.length) return
    if (typedAdd.added.length) setSelected(typedAdd.next)
    setQuery('')
  }
  // Issues #179/#180: a primer picked from the list leaves the field empty again, and Enter takes
  // the top candidate: what the field holds read as primers when it holds some, else the first
  // match. "Add all" is a bulk action, not a candidate, so Enter never takes it.
  const pickPrimer = (p: PcrPrimer) => {
    if (addPrimer(p)) setQuery('')
  }
  const onSearchKeyDown = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key !== 'Enter') return
    e.preventDefault()
    if (typedPrimers.length > 0) addTyped()
    else if (dbMatches.length > 0) pickPrimer(dbMatches[0])
  }
  // A pasted block with line breaks (FASTA, several "name sequence" lines) is added at once: a
  // single-line field would otherwise run its lines together into one meaningless string. A block that does not fit under the cap is not taken
  // (the paste then lands in the field as written): the first records that fit were taken and the rest dropped without a word.
  const onPaste = (e: ClipboardEvent<HTMLInputElement>) => {
    const text = e.clipboardData.getData('text')
    if (!/[\r\n]/.test(text)) return
    const ps = parsePrimers(text).filter((p) => p.sequence.length >= MIN_TYPED_PRIMER)
    if (!ps.length) return
    const add = addToReaction(selected, nameTypedPrimers(ps, selected))
    if (add.refused.length) return
    e.preventDefault()
    if (add.added.length) setSelected(add.next)
    setQuery('')
  }
  // Pick a primer by clicking it on any of the three maps (window hides, click a primer, it returns).
  const pickFromMap = async () => {
    const picked = await api.pickPrimerFromMap()
    if (!picked) return
    const add = addToReaction(selected, [picked])
    if (add.refused.length) return
    setFromMap(new Set(fromMap).add(picked.name))
    if (add.added.length) setSelected(add.next)
  }

  // #66: the PCR check had only one gel lane although two bands were possible (pdc126 with oDC204 and 205).
  // Same root as #74 — the construct's topology, not the PCR maths. MEASURED on that exact case
  // (pDC126f.gb + oDC204/oDC205, fixtures/pcr): as CIRCULAR the pair makes two products, the 960 bp
  // off-target and the 8749 bp whole-plasmid one; as LINEAR only the 960 bp survives, because the
  // whole-plasmid product is precisely the one that wraps the origin. So `circular` here is the
  // window's own setting (it starts circular), never the topology the file states.
  const result = useMemo(() => inSilicoPcr(sequence, circular, primers, { k }), [sequence, circular, primers, k])

  const dbTotal = tableOligos.length

  return (
    <div style={columns}>
      {/* LEFT: which primers are in the reaction. */}
      <div style={left}>
        <div style={{ position: 'relative' }}>
          <div className="bp3-input-group">
            <span className="bp3-icon bp3-icon-search" style={{ color: CHROME_MUTED }} />
            <input
              className="bp3-input"
              value={query}
              autoFocus
              onChange={(e) => setQuery(e.target.value)}
              onPaste={onPaste}
              onKeyDown={onSearchKeyDown}
              placeholder={dbTotal ? 'Search oligo table or paste sequence…' : 'Paste primer sequence…'}
              style={searchInput}
            />
          </div>
          {/* The match list appears ONLY while there is a query. Click a row to add it. */}
          {q && (
            <div style={dropdown}>
              {typedPrimers.length > 0 && (
                <button type="button" style={{ ...dbRow, fontWeight: 600, ...(whyTyped ? dbRowOff : {}) }} disabled={!!whyTyped} title={whyTyped ?? undefined} onClick={addTyped}>
                  <span>
                    + Add as primer{typedPrimers.length > 1 ? `s (${typedPrimers.length})` : ''}
                  </span>
                  <span style={dbLen}>
                    {typedPrimers.length === 1 ? `${primerLength(typedPrimers[0])} nt` : ''}
                  </span>
                </button>
              )}
              {dbMatches.length === 0 ? (
                typedPrimers.length === 0 && (
                  <div style={{ fontSize: 12, opacity: 0.5, padding: '6px 8px' }}>
                    {matchingCount > 0
                      ? `Every primer matching “${query}” is already in the reaction.`
                      : `No primer matches “${query}”.`}
                  </div>
                )
              ) : (
                <>
                  {dbMatches.length > 1 && dbMatches.length <= MAX_REACTION_PRIMERS && (
                    <button type="button" style={{ ...dbRow, opacity: 0.85, ...(whyAll ? dbRowOff : {}) }} disabled={!!whyAll} title={whyAll ?? undefined} onClick={addAllMatches}>
                      <span style={{ fontWeight: 600 }}>+ Add all {dbMatches.length} matches</span>
                    </button>
                  )}
                  {dbMatches.slice(0, 40).map((o) => (
                    <button key={primerKey(o)} type="button" style={{ ...dbRow, ...(whyPick ? dbRowOff : {}) }} disabled={!!whyPick} title={whyPick ?? o.sequence} onClick={() => pickPrimer(o)}>
                      <span style={{ fontWeight: 600 }}>+ {o.name}</span>
                      <span style={dbLen}>{primerLength(o)} nt</span>
                    </button>
                  ))}
                  {dbMatches.length > 40 && <div style={{ fontSize: 11, opacity: 0.5, padding: '4px 8px' }}>…{dbMatches.length - 40} more; refine the search</div>}
                </>
              )}
            </div>
          )}
        </div>

        <div>
          <button
            type="button"
            className="bp3-button bp3-small bp3-icon-map-marker"
            disabled={!!whyPick}
            title={whyPick ?? 'Add a primer by clicking it on the map'}
            onClick={() => void pickFromMap()}
          >
            Pick from map
          </button>
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginTop: 6 }}>
          <span style={sub}>Primers ({reaction.length})</span>
          {selected.length > 1 && (
            <button type="button" className="bp3-button bp3-small" style={{ marginLeft: 'auto' }} onClick={() => setSelected([])}>
              Clear
            </button>
          )}
        </div>
        <div style={primerList}>
          {reaction.map((e) => (
            <div
              key={e.key}
              style={primerRow}
              title={e.primer.sequence + (e.primer.sequence !== e.sources[0].sequence ? `\nSequence from the oligo table; on the map: ${primerLength(e.sources[0])} nt` : '')}
            >
              <span style={{ fontWeight: 600, minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{e.primer.name}</span>
              <span style={{ ...dbLen, marginLeft: 'auto' }}>{primerLength(e.primer)} nt</span>
              <button type="button" aria-label={`Remove ${e.primer.name}`} title="Remove from reaction" style={rowX} onClick={() => removeEntry(e)}>×</button>
            </div>
          ))}
        </div>
      </div>

      {/* RIGHT: what the reaction gives. */}
      <div style={right} data-fit-scroll>
        {primers.length > 0 && <PcrResultPanel result={result} />}
      </div>
    </div>
  )
}

const columns: CSSProperties = { display: 'flex', flex: 1, minHeight: 0, alignItems: 'stretch' }
const left: CSSProperties = { flex: '0 0 300px', display: 'flex', flexDirection: 'column', gap: 8, padding: '10px 12px', borderRight: '1px solid rgba(255,255,255,0.06)', overflowY: 'auto' }
const right: CSSProperties = { ...toolBody, flex: 1, minWidth: 0, gap: 14 }
const searchInput: CSSProperties = { width: '100%', background: CHROME_INPUT_BG, color: CHROME_TEXT, border: '1px solid rgba(255,255,255,0.22)', borderRadius: 4, boxShadow: 'none' }
const dropdown: CSSProperties = { position: 'absolute', top: '100%', left: 0, right: 0, marginTop: 2, zIndex: 5, maxHeight: 260, overflowY: 'auto', border: '1px solid rgba(255,255,255,0.16)', borderRadius: 4, background: '#171c23', boxShadow: '0 8px 24px rgba(0,0,0,0.45)' }
const dbRow: CSSProperties = { display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8, width: '100%', textAlign: 'left', border: 'none', borderBottom: '1px solid rgba(255,255,255,0.05)', background: 'transparent', color: '#e8ecf2', cursor: 'pointer', padding: '4px 8px', font: '12px system-ui, sans-serif' }
const dbRowOff: CSSProperties = { opacity: 0.45, cursor: 'default' }
const dbLen: CSSProperties = { opacity: 0.5, fontSize: 11, fontFamily: 'ui-monospace, monospace' }
const primerList: CSSProperties = { display: 'flex', flexDirection: 'column' }
const primerRow: CSSProperties = { display: 'flex', alignItems: 'center', gap: 8, fontSize: 13, padding: '3px 2px', borderBottom: '1px solid rgba(255,255,255,0.05)' }
const rowX: CSSProperties = { flex: '0 0 auto', border: 'none', background: 'transparent', color: 'inherit', cursor: 'pointer', fontSize: 15, lineHeight: 1, padding: '0 4px' }
const sub: CSSProperties = { fontSize: 12, fontWeight: 600, opacity: 0.7, marginBottom: 6 }
