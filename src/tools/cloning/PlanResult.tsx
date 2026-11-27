// The right column of the Custom cloning window: what the plan says and what to do with it. Read top to bottom it is the order of the work:
// does the simulation give the construct, what to run (the steps), what to order (the oligos), what each PCR makes (sizes, gel, PCR check).
// Nothing here is a verdict about the bench: it is what the simulation of every reaction found on the sequence.
import { useMemo, useState, type CSSProperties } from 'react'
import { genbankTextOfRebuilt } from '../../io/exportSequence'
import type { useOligoTables } from '../../io/useOligoTables'
import { formatNumber } from '../../util/formatNumber'
import { readString, writeString } from '../../util/localStore'
import { CHROME_MUTED } from '../../ui/chromeColors'
import VirtualGel from '../digest/VirtualGel'
import type { PcrPayload } from '../pcr/PcrWorkbenchView'
import type { ToolResultApi } from '../toolTypes'
import { toolMuted, toolNote, toolTable, toolTd, toolTh } from '../toolWindowStyles'
import type { AssemblyPart } from './assemblyParts'
import type { CloningPart, CloningPlan } from './cloningTypes'
import { productOfPlan } from './cloningProduct'
import { assemblyMapOfPlan } from './assemblyMap'
import { primersOfAmplicon } from './ampliconPrimers'
import JunctionLines from './JunctionLines'
import { addNewOligosToList, numberNewOligos, oligosOfPlan } from './oligoListActions'
import OligoListChooser, { useOwnOligoList } from './OligoListChooser'
import PrimerNameField from './PrimerNameField'
import { nameConflicts } from './primerNames'
import { TM_GAP_FLAG, bindingLengths, templateLabel, tmGaps } from './cloningViewModel'
import { planTemplates } from './planTemplates'

const mono: CSSProperties = { fontFamily: 'ui-monospace, monospace', fontSize: 12 }
const iconButton = 'bp3-button bp3-minimal bp3-small'
// The actions that take the result OUT of this window are blue (docs/SeqEditor_UX-Contract.md U15): they were minimal text buttons in the title row of a section and were
// not seen at all (03.11.2026: literally not seen; that must not happen again). Pinned by planResultActions.test.ts.
const primaryButton = 'bp3-button bp3-small bp3-intent-primary'
// The Oligos section can be folded (its table is the long part) and starts FOLDED (03.11.2026: folded by default); the choice is remembered. The buttons
// in its title row and the plan's warnings stay visible when it is folded. v2: the first key remembered an open section for whoever had opened it.
const OLIGOS_OPEN_KEY = 'seqeditor.customCloning.oligosOpen.v2'
const sectionTitle: CSSProperties = { fontWeight: 600 }
export default function PlanResult({
  plan,
  input,
  parts,
  api,
  tables,
  productName,
  setProductName,
  defaultNames,
  onRenamePrimer,
}: {
  plan: CloningPlan
  input: CloningPart[]
  parts: AssemblyPart[]
  api: ToolResultApi
  tables: ReturnType<typeof useOligoTables>
  productName: string
  setProductName: (s: string) => void
  /** What the planners called each oligo, by sequence: what a name falls back to when it is cleared. */
  defaultNames: Map<string, string>
  /** Gives the oligo of this sequence a name of its own (an empty name takes it away). */
  onRenamePrimer: (sequence: string, name: string) => void
}) {
  const v = plan.verification
  const [oligosOpen, setOligosOpen] = useState(() => readString(OLIGOS_OPEN_KEY, '0') === '1')
  // The chosen oligo list, and how the buttons act on it: OligoListChooser.tsx (shared with the Design part of the PCR window)
  const { fileLists, chosen, chooseList, working, run } = useOwnOligoList(tables, 'Custom cloning')
  const toggleOligos = () => {
    writeString(OLIGOS_OPEN_KEY, oligosOpen ? '0' : '1')
    setOligosOpen(!oligosOpen)
  }
  const name = productName.trim() || `Assembly of ${parts.length} parts`
  // The oligos as they are called outside this window: an existing oligo keeps its own name, one the user named keeps the name given, and one that
  // still has the planners' number carries the product's name in front ("Primer 1" alone would say nothing in an oligo table).
  const named = useMemo(() => oligosOfPlan(plan, name), [plan, name])
  // the clash is judged on the names the oligos get in the tables (`named`), the ones "Add to oligo tables" writes, and shown at the oligo that has it (same order as plan.primers)
  const conflicts = useMemo(() => nameConflicts(named, tables.merged.oligos), [named, tables.merged.oligos])
  const templates = useMemo(() => planTemplates(plan, input), [plan, input])
  const gaps = useMemo(() => tmGaps(plan), [plan])
  const binding = useMemo(() => bindingLengths(plan, templates), [plan, templates])
  const lowerTm = useMemo(() => {
    const tm = new Map(plan.primers.map((p) => [p.name, p.tm]))
    const out = new Set<string>()
    for (const a of plan.amplicons) {
      const [f, r] = a.primers
      const tf = tm.get(f)
      const tr = tm.get(r)
      if (tf == null || tr == null || Math.abs(tf - tr) <= TM_GAP_FLAG) continue
      out.add(tf < tr ? f : r)
    }
    return out
  }, [plan])
  const newOligos = named.filter((o) => !o.existing)

  const copyOligos = async () => {
    try {
      await navigator.clipboard.writeText(newOligos.map((x) => `${x.name}\t${x.sequence}`).join('\n'))
      window.toastr?.success(`${newOligos.length} oligos copied.`, 'Custom cloning')
    } catch {
      window.toastr?.warning('The clipboard is not available.', 'Custom cloning')
    }
  }
  // What the two buttons do is in oligoListActions.ts (it runs without this view, so it is tested end to end); here they are only pressed and their sentence is shown.
  // THE FILE IS THE TRUTH: both read the chosen list's file again before they decide anything from it.
  const numberOligos = () => run(() => numberNewOligos({ chosen: chosen!, refreshFiles: tables.refreshFiles, newOligos, rename: onRenamePrimer }))
  const addToTables = () => run(() => addNewOligosToList({ chosen: chosen!, refreshFiles: tables.refreshFiles, newOligos }))
  const openProduct = () => {
    api.openFile(`${name}.gb`, genbankTextOfRebuilt({ ...productOfPlan(plan, name, named, parts) }))
  }
  const openAssemblyMap = () => {
    api.openFile(`${name} assembly map.gb`, genbankTextOfRebuilt({ ...assemblyMapOfPlan(plan, `${name} assembly map`, parts) }))
  }
  // One PCR of the plan in the PCR check: its template (the source construct, or what an earlier reaction made) and its two primers.
  const checkPcr = (a: CloningPlan['amplicons'][number]) => {
    const t = templates.get(a.moleculeId)
    if (!t) return
    const ends = primersOfAmplicon(plan, a)
    const payload: PcrPayload = { sequence: t.seq, circular: t.circular, docTitle: a.template, initialPrimers: [ends.forward, ends.reverse].map((p, k) => ({ name: a.primers[k], sequence: p?.sequence ?? '' })) }
    api.openToolResult('pcr', payload, `PCR check: ${a.name}`)
  }
  const lanes = useMemo(() => plan.amplicons.map((a) => ({ label: a.name, fragments: [a.length] })), [plan.amplicons])
  const gelLen = Math.max(0, ...plan.amplicons.map((a) => a.length))

  return (
    <>
      <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 8 }}>
        <span className={`bp3-icon bp3-icon-${v.circleEqualsTarget ? 'tick-circle' : 'warning-sign'}`} style={{ color: v.circleEqualsTarget ? '#6fcf97' : '#e4a15c' }} />
        <span style={{ fontWeight: 600, color: v.circleEqualsTarget ? undefined : '#e4a15c' }}>
          {v.circleEqualsTarget ? `Simulated product equals the construct (${formatNumber(v.productLength ?? 0)} bp)` : 'Simulated product differs from the construct'}
        </span>
        <span style={{ flex: 1 }} />
        <input className="bp3-input bp3-small" aria-label="Product name" placeholder="Product name" style={{ width: 160 }} value={productName} onChange={(e) => setProductName(e.target.value)} />
        <button type="button" className="bp3-button bp3-small bp3-intent-primary" disabled={!v.circleEqualsTarget} onClick={openProduct}>
          Open product
        </button>
        <button type="button" className="bp3-button bp3-small" onClick={openAssemblyMap} title="Every PCR product in full with its primers, one after the other, separated by N">
          Open assembly map
        </button>
      </div>
      {v.problems.length > 0 && (
        <div style={{ ...toolNote, display: 'flex', flexDirection: 'column', gap: 2 }}>
          {v.problems.map((p, i) => (
            <div key={i}>{p}</div>
          ))}
        </div>
      )}

      <section>
        <div style={{ ...sectionTitle, marginBottom: 4 }}>Steps</div>
        <ol style={{ margin: 0, paddingLeft: 18 }}>
          {plan.stages.flatMap((s) =>
            s.reactions.map((r, i) => (
              <li key={`${s.stage}-${i}`} style={{ marginBottom: 2 }}>
                <span style={toolMuted}>{r.name}: </span>
                {r.text}
              </li>
            )),
          )}
        </ol>
      </section>

      <section>
        <div style={{ ...sectionTitle, marginBottom: 4 }}>Junctions</div>
        <JunctionLines plan={plan} binding={binding} onRenamePrimer={onRenamePrimer} />
      </section>

      <section>
        <div style={{ display: 'flex', alignItems: 'center', flexWrap: 'wrap', gap: 8, marginBottom: 6 }}>
          <button type="button" className={iconButton} aria-expanded={oligosOpen} aria-label={oligosOpen ? 'Fold the oligo table' : 'Unfold the oligo table'} onClick={toggleOligos}>
            <span className={`bp3-icon bp3-icon-chevron-${oligosOpen ? 'down' : 'right'}`} />
            <span style={sectionTitle}>Oligos</span>
          </button>
          <span style={toolMuted}>{plan.primers.length}</span>
          {/* The three actions stand NEXT TO the title, not at the far edge of a wide window, where they went unseen (03.11.2026). */}
          <button type="button" className={primaryButton} onClick={numberOligos} disabled={!newOligos.length || working}>
            Number oligos
          </button>
          <button type="button" className={primaryButton} onClick={() => void copyOligos()} disabled={!newOligos.length}>
            Copy
          </button>
          <button type="button" className={primaryButton} onClick={addToTables} disabled={!newOligos.length || working}>
            Add to oligo tables
          </button>
        </div>
        <OligoListChooser tables={tables} fileLists={fileLists} chosen={chosen} chooseList={chooseList} standalone />
        {oligosOpen && (
        <table style={toolTable}>
          <thead>
            <tr>
              <th style={toolTh}>Oligo</th>
              <th style={toolTh}>Sequence, 5′ to 3′</th>
              <th style={{ ...toolTh, textAlign: 'right' }}>nt</th>
              <th style={{ ...toolTh, textAlign: 'right' }}>Tm</th>
              <th style={{ ...toolTh, textAlign: 'right' }} title="G/C in the annealing part, and in its last five nt">
                G/C
              </th>
            </tr>
          </thead>
          <tbody>
            {plan.primers.map((p, at) => (
              <tr key={p.sequence}>
                <td style={{ ...toolTd, whiteSpace: 'nowrap', verticalAlign: 'top' }}>
                  {p.existing ? (
                    <div style={{ fontWeight: 600 }}>{p.name}</div>
                  ) : (
                    <PrimerNameField value={p.name} placeholder={defaultNames.get(p.sequence.toUpperCase()) ?? p.name} conflict={conflicts.get(named[at].name)} onCommit={(n) => onRenamePrimer(p.sequence, n)} />
                  )}
                  <div style={{ ...toolMuted, fontSize: 11 }}>{p.purpose}</div>
                </td>
                <td style={{ ...toolTd, ...mono, overflowWrap: 'anywhere', verticalAlign: 'top' }}>
                  {p.sequence.slice(0, p.sequence.length - (binding.get(p.name) ?? p.annealing.length))}
                  <span style={{ fontWeight: 700 }} title="These bases pair with the template">
                    {p.sequence.slice(p.sequence.length - (binding.get(p.name) ?? p.annealing.length))}
                  </span>
                </td>
                <td style={{ ...toolTd, textAlign: 'right', verticalAlign: 'top' }}>{p.sequence.length}</td>
                <td
                  style={{ ...toolTd, textAlign: 'right', verticalAlign: 'top', color: lowerTm.has(p.name) ? '#e4a15c' : undefined }}
                  title={lowerTm.has(p.name) ? `Tm of the annealing part; ${gaps.get(p.name)?.toFixed(1)} °C below its partner in the PCR` : 'Tm of the annealing part'}
                >
                  {p.tm === null ? '' : p.tm.toFixed(1)}
                </td>
                <td style={{ ...toolTd, textAlign: 'right', verticalAlign: 'top', whiteSpace: 'nowrap' }}>
                  {p.annealingGc} ({p.clampGc})
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        )}
        {plan.warnings.map((w, i) => (
          <div key={i} style={{ ...toolMuted, fontSize: 12 }}>
            {w}
          </div>
        ))}
      </section>

      <section>
        <div style={{ ...sectionTitle, marginBottom: 4 }}>PCRs</div>
        <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
          <table style={toolTable}>
            <thead>
              <tr>
                <th style={toolTh}>Product</th>
                <th style={toolTh}>Template</th>
                <th style={toolTh}>Primers</th>
                <th style={{ ...toolTh, textAlign: 'right' }}>bp</th>
                <th style={toolTh} />
              </tr>
            </thead>
            <tbody>
              {plan.amplicons.map((a, i) => (
                <tr key={i}>
                  <td style={toolTd}>{a.name}</td>
                  <td style={{ ...toolTd, color: CHROME_MUTED }}>{templateLabel(plan, parts, a)}</td>
                  <td style={{ ...toolTd, whiteSpace: 'nowrap' }}>{a.primers.join(' + ')}</td>
                  <td style={{ ...toolTd, textAlign: 'right' }}>{formatNumber(a.length)}</td>
                  <td style={{ ...toolTd, whiteSpace: 'nowrap' }}>
                    <button type="button" className={iconButton} onClick={() => checkPcr(a)}>
                      PCR check
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          {lanes.length > 0 && (
            <div>
              <VirtualGel lanes={lanes} seqLen={gelLen} />
            </div>
          )}
        </div>
      </section>
    </>
  )
}
