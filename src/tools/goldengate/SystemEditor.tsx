// The settings editor of the Golden Gate window: the name, the enzyme, the overhangs and the placeholder genes of ONE overhang system (a shipped one edited, or a new one), in a strip under the
// window's header. It keeps its own draft; the window saves, duplicates or deletes through the callbacks and decides what happens to the choice of the system afterwards.
import { useEffect, useMemo, useRef, useState, type CSSProperties, type KeyboardEvent } from 'react'
import { CHROME_MUTED } from '../../ui/chromeColors'
import { startRename } from '../../ui/startRename'
import EnzymeCombobox from '../../enzymes/EnzymeCombobox'
import { toolMuted } from '../toolWindowStyles'
import { useEnzymeDefs } from '../../enzymes/useEnzymeUniverse'
import { formatNumber } from '../../util/formatNumber'
import type { SearchRecord } from '../../search/librarySearch'
import { COUNTER_SELECTION_MARKERS, cdsNamesIn, markerFromFolder, resolveTypedGene, withMarker, type CounterSelectionMarker } from './counterSelection'
import { overhangsInFolder, slotsCarrying } from './fragmentIndex'
import { cleanOverhang, overhangRowsToAdd, placeholdersOf, type OverhangSystem } from './overhangSystems'
import { resolveEnzyme, systemEnzymeOptions } from './systemEnzyme'

const fieldRow: CSSProperties = { display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }

export default function SystemEditor({
  draft,
  existing,
  records,
  edited,
  onSave,
  onCancel,
  onDuplicate,
  onDelete,
}: {
  draft: OverhangSystem
  existing: boolean
  records: readonly SearchRecord[] | undefined
  /** A shipped system the user has changed: its edits can be dropped. */
  edited: boolean
  onSave: (s: OverhangSystem) => void
  onCancel: () => void
  onDuplicate: (s: OverhangSystem) => void
  onDelete: () => void
}) {
  const [name, setName] = useState(draft.name)
  // A system that has just been made, a new one or the copy of one, is not stored yet (`existing` is false): its editor starts in rename mode, the name field holds the focus with the proposed
  // name selected and typing replaces it. The settings of a stored system open with the caret in the name field and nothing selected. The focus is taken before the text is selected (ui/startRename.ts).
  const nameField = useRef<HTMLInputElement>(null)
  useEffect(() => {
    if (!existing) startRename(nameField.current)
    // eslint-disable-next-line react-hooks/exhaustive-deps -- the start of the editor: the editor is keyed on the system, a new system is a new editor
  }, [])
  // Enter takes the name (one that is emptied falls back to the name the editor opened with: a system has a name), Escape puts that name back. Both end the rename where it is: the selection goes, the focus stays
  // in the field (the keyboard is not dropped to the page, a project rule) and Tab goes on to the enzyme.
  const endRename = (e: KeyboardEvent<HTMLInputElement>, text: string) => {
    e.preventDefault()
    setName(text)
    e.currentTarget.setSelectionRange(text.length, text.length)
  }
  const [enzymeName, setEnzymeName] = useState(draft.enzyme)
  const [rows, setRows] = useState(draft.overhangs.map((o) => ({ ...o })))
  const [genes, setGenes] = useState<CounterSelectionMarker[]>([...placeholdersOf(draft)])
  const [geneQuery, setGeneQuery] = useState('')
  const [geneNote, setGeneNote] = useState<{ text: string; warn: boolean } | null>(null)
  // read again when the enzymes change; resolved once per name, not on every keystroke in the dialog
  const enzymeDefs = useEnzymeDefs()
  const enzymeDef = useMemo(() => resolveEnzyme(enzymeName), [enzymeName, enzymeDefs])
  const enzymeOk = !!enzymeDef
  const enzymeOptions = useMemo(systemEnzymeOptions, [enzymeDefs])
  // what stops Save, said on the button: the condition that was actually tested
  const blocked = name.trim() === '' ? 'A name is required' : !enzymeOk ? 'An enzyme is required' : !rows.some((r) => cleanOverhang(r.seq)) ? 'At least one overhang is required' : ''
  const valid = blocked === ''
  // read under the enzyme typed here, at the click: a new system is usually started with another enzyme than the one on screen
  const addFound = () => {
    if (!records || !enzymeDef) return
    const have = new Set(rows.map((r) => cleanOverhang(r.seq)))
    setRows([...rows, ...overhangRowsToAdd(overhangsInFolder(records, enzymeDef), have).map((o) => ({ seq: o, name: '' }))])
  }
  const cdsNames = useMemo(() => (records ? cdsNamesIn(records) : []), [records])
  const suggestions = useMemo(() => {
    const q = geneQuery.trim().toLowerCase()
    if (!q) return []
    const have = new Set(genes.map((g) => g.name.toLowerCase()))
    return cdsNames.filter((c) => c.name.toLowerCase().includes(q) && !have.has(c.name.toLowerCase())).slice(0, 8)
  }, [cdsNames, geneQuery, genes])
  const missingBuiltIn = COUNTER_SELECTION_MARKERS.filter((m) => !genes.some((g) => g.name.toLowerCase() === m.name.toLowerCase()))
  const addGene = (marker: CounterSelectionMarker | null, label: string) => {
    if (!marker) {
      // the condition that was tested: without a folder read nothing could be looked for
      setGeneNote({ text: records ? `No CDS named ${label} translates in the folders` : 'No plasmid folder has been read', warn: true })
      return
    }
    // what the gene would take out of the list, said once when it is added
    const n = records && enzymeDef ? slotsCarrying(records, enzymeDef, marker) : 0
    setGeneNote({ text: `${marker.name} hides ${formatNumber(n)} slot${n === 1 ? '' : 's'} in the folders`, warn: false })
    setGenes((g) => withMarker(g, marker))
    setGeneQuery('')
  }
  // Enter takes the gene of the text typed in full (a gene the system lists is not added again), and only else the first suggestion
  const addTypedGene = () => {
    const typed = geneQuery.trim()
    if (!typed) return
    const gene = resolveTypedGene(typed, genes, records, suggestions[0]?.name)
    addGene('listed' in gene ? gene.listed : records ? markerFromFolder(records, gene.name) : null, typed)
  }
  const current = (): OverhangSystem => ({
    id: draft.id,
    name: name.trim(),
    enzyme: enzymeName.trim(),
    overhangs: rows.map((r) => ({ seq: cleanOverhang(r.seq), name: r.name.trim() })).filter((r) => r.seq),
    placeholders: genes,
    builtIn: draft.builtIn,
  })
  return (
    <div style={{ padding: '8px 12px', borderBottom: '1px solid rgba(255,255,255,0.08)', display: 'flex', flexDirection: 'column', gap: 8 }}>
      <div style={fieldRow}>
        <span style={toolMuted}>Name</span>
        <input
          ref={nameField}
          className="bp3-input bp3-small"
          aria-label="System name"
          style={{ width: 180 }}
          value={name}
          onChange={(e) => setName(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter') endRename(e, name.trim() === '' ? draft.name : name)
            else if (e.key === 'Escape') endRename(e, draft.name)
          }}
          autoFocus
        />
        <span style={toolMuted}>Enzyme</span>
        {/* chosen from the enzymes that cut outside their site and leave an overhang, never typed */}
        <EnzymeCombobox options={enzymeOptions} value={enzymeName ? [enzymeName] : []} onChange={(v) => setEnzymeName(v[0] ?? '')} single listId="golden-gate-system-enzyme-list" ariaLabel="Enzyme" />
        {enzymeName && !enzymeOk && <span style={{ color: '#E4A15C', fontSize: 12 }}>Unknown enzyme</span>}
      </div>
      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
        {rows.map((r, i) => (
          <span key={i} style={{ display: 'inline-flex', gap: 2, alignItems: 'center' }}>
            <input className="bp3-input bp3-small" aria-label="Overhang bases" style={{ width: 70, fontFamily: 'ui-monospace, monospace' }} placeholder="bases" value={r.seq} onChange={(e) => setRows(rows.map((x, j) => (j === i ? { ...x, seq: cleanOverhang(e.target.value) } : x)))} />
            <input className="bp3-input bp3-small" aria-label="Overhang name" style={{ width: 54 }} placeholder="name" value={r.name} onChange={(e) => setRows(rows.map((x, j) => (j === i ? { ...x, name: e.target.value } : x)))} />
            <button type="button" className="bp3-button bp3-minimal bp3-small" aria-label="Remove overhang" onClick={() => setRows(rows.filter((_, j) => j !== i))}>
              ×
            </button>
          </span>
        ))}
      </div>
      <div style={fieldRow}>
        <button type="button" className="bp3-button bp3-small" onClick={() => setRows([...rows, { seq: '', name: '' }])}>
          + Overhang
        </button>
        <button type="button" className="bp3-button bp3-small" onClick={addFound} disabled={!records || !enzymeDef}>
          Add overhangs found in the folders
        </button>
      </div>
      <div style={fieldRow} title="Empty vectors carry one of these genes in place of the module; their slots are hidden from the list">
        <span style={toolMuted}>Placeholder genes</span>
        {genes.map((g) => (
          <span key={g.name} className="bp3-tag bp3-minimal" style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>
            {g.name}
            <button type="button" className="bp3-button bp3-minimal bp3-small" style={{ minHeight: 0, padding: '0 3px' }} aria-label={`Remove ${g.name}`} onClick={() => setGenes(genes.filter((x) => x.name !== g.name))}>
              ×
            </button>
          </span>
        ))}
        {missingBuiltIn.map((m) => (
          <button key={m.name} type="button" className="bp3-button bp3-minimal bp3-small" onClick={() => addGene(m, m.name)}>
            + {m.name}
          </button>
        ))}
        <input
          className="bp3-input bp3-small"
          aria-label="Add placeholder gene from the folders"
          style={{ width: 200 }}
          placeholder="CDS name in the folders"
          value={geneQuery}
          onChange={(e) => {
            setGeneQuery(e.target.value)
            setGeneNote(null)
          }}
          onKeyDown={(e) => {
            if (e.key === 'Enter') addTypedGene()
          }}
        />
        {geneNote && <span style={{ color: geneNote.warn ? '#E4A15C' : CHROME_MUTED, fontSize: 12 }}>{geneNote.text}</span>}
      </div>
      {suggestions.length > 0 && (
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
          {suggestions.map((c) => (
            <button key={c.name} type="button" className="bp3-button bp3-small" onClick={() => addGene(records ? markerFromFolder(records, c.name) : null, c.name)}>
              {c.name} ({formatNumber(c.plasmids)})
            </button>
          ))}
        </div>
      )}
      <div style={fieldRow}>
        {existing && (
          <button type="button" className="bp3-button bp3-small" onClick={() => onDuplicate(current())}>
            Duplicate
          </button>
        )}
        <span style={{ flex: 1 }} />
        {existing && (!draft.builtIn || edited) && (
          <button type="button" className="bp3-button bp3-small bp3-intent-danger" onClick={onDelete}>
            {draft.builtIn ? 'Restore defaults' : 'Delete'}
          </button>
        )}
        <button type="button" className="bp3-button bp3-small" onClick={onCancel}>
          Cancel
        </button>
        <button type="button" className="bp3-button bp3-small bp3-intent-primary" disabled={!valid} title={blocked || undefined} onClick={() => onSave(current())}>
          Save
        </button>
      </div>
    </div>
  )
}
