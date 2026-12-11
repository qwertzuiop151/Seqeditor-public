// New primers for the selected region: the Design part of the PCR window (PcrWorkbenchView), the third source of primers beside Suggested and Manual (issue #208,
// 20.11.2026: new primers that cover exactly the selected region, named automatically and imported into Excel exactly as in Custom cloning).
//
// The product is exactly the region: the forward primer starts on its first base, the reverse primer ends on its last base, the lengths follow the primer rules of Custom cloning
// (designRegionPrimers.ts, the same code). From there it is the chain of Custom cloning's Oligos section, by the same functions: the names (Number oligos: the smallest free numbers of
// the chosen list, an oligo the list holds keeps its name), the entry in the list's own file, also in a workbook open in Excel (oligoListActions.ts); the chosen pair is shown in the
// Sequence View of the product and as a full PCR check, as a suggested pair is. Nothing here calls a primer good or bad: the rules a primer misses are named (notes), not judged.
import { useMemo, type CSSProperties } from 'react'
import { addNewOligosToList, numberNewOligos } from '../cloning/oligoListActions'
import OligoListChooser, { useOwnOligoList } from '../cloning/OligoListChooser'
import { oligoAddBlockedLine, oligoAddButtonCanAct, oligoListButtonsCanAct, oligoStepBlue, oligoStepLine, oligoStepOf } from '../cloning/oligoStep'
import { stepButton } from '../../ui/nextStep'
import PrimerNameField from '../cloning/PrimerNameField'
import OligoNameFromList from '../cloning/OligoNameFromList'
import { findExistingOligoSource, isNamedByList, listNamesByBases, nameConflicts, oligosMissingFromList, ownPrimerName, withPrimerName } from '../cloning/primerNames'
import { designNotes, designRegionPrimers, pairOfDesign, type DesignedRegionPrimer } from './designRegionPrimers'
import { useRememberedPrimerNames } from './useRememberedPrimerNames'
import { primerLabel, simulatePair, type RegionOligo, type RegionPair } from './primersForRegion'
import { buildPairMap } from './regionMapData'
import PairSequenceView from './PairSequenceView'
import PcrResultPanel from './PcrResultPanel'
import type { AnnotationVisibility } from '../../map/useMapData'
import type { useOligoTables } from '../../io/useOligoTables'
import { toolBody, toolMuted, toolTable, toolTd, toolTh } from '../toolWindowStyles'
import { formatNumber } from '../../util/formatNumber'

const mono: CSSProperties = { fontFamily: 'ui-monospace, monospace', fontSize: 12 }
// The actions that take the oligos OUT of the window stand next to the title, as in Custom cloning's Oligos section. Of them ONLY THE ONE NEXT REQUIRED STEP is blue (UI prototype R61;
// before, all three were blue at once: docs/SeqEditor_UX-Contract.md U15): Number oligos, then Add to oligo tables; Copy is optional and keeps the ordinary look.
const sub: CSSProperties = { fontSize: 12, fontWeight: 600, opacity: 0.7 }

export default function RegionDesignPanel({
  sequence,
  region,
  docTitle,
  editorName,
  features,
  primers,
  visibility,
  circular,
  k,
  maxMismatches = 0,
  tables,
  tableOligos,
  onOpenInManual,
}: {
  sequence: string
  /** The selected region, 0-based inclusive; start > end spans the origin. */
  region: { start: number; end: number }
  docTitle: string
  /** The window the region was selected in, and its annotations and the ones its map hides, as they were when the module started: the live map reads them. */
  editorName: string
  features: unknown
  primers: unknown
  visibility?: AnnotationVisibility
  /** The topology the window is set to, never the one of the file (issues #66/#74). */
  circular: boolean
  k: number
  /** The most mismatches a binding site may have to be listed besides the exact ones in the PCR check of the pair; left out = 0, the exact sites only. The window's frame always hands it its setting. */
  maxMismatches?: number
  tables: ReturnType<typeof useOligoTables>
  tableOligos: RegionOligo[]
  /** Take the pair into a reaction that can be changed by hand. */
  onOpenInManual: (pair: RegionPair) => void
}) {
  const design = useMemo(() => designRegionPrimers(sequence, circular, region, tableOligos), [sequence, circular, region, tableOligos])
  // The names the user gave (or Number oligos gave), by sequence and remembered: a name belongs to an oligo by its sequence, in the store Custom cloning uses (primerNames.ts),
  // so a name outlasts a change of view and the window. Read from the store whenever it changes, whichever window changed it (a name given in Custom cloning shows here at once).
  const names = useRememberedPrimerNames()
  const { fileLists, chosen, chooseList, working, run } = useOwnOligoList(tables, 'PCR')
  // The chosen list GIVES the names of the oligos it holds, by their bases (cloning/primerNames.ts, the same answer as in Custom cloning): choosing another list re-labels the primers at once
  const listNames = useMemo(() => listNamesByBases(chosen?.parse.oligos), [chosen])

  // What a new primer is called until it is named: the construct, the selected stretch, the direction.
  const stem = docTitle.replace(/\.(gb|gbk|genbank|sbd|fasta|fa|dna)$/i, '')
  const stretch = `${formatNumber(region.start + 1)}-${formatNumber(region.end + 1)}`
  const rows = useMemo(() => {
    if (!design.ok) return []
    const defaultName = (d: DesignedRegionPrimer) => `${stem} ${stretch} ${d.direction === 'forward' ? 'fwd' : 'rev'}`
    return [design.forward, design.reverse].map((p) => ({
      p,
      existing: !!p.existingName,
      defaultName: defaultName(p),
      name: ownPrimerName(p.sequence, names, listNames, p.existingName) || defaultName(p),
    }))
  }, [design, names, listNames, stem, stretch])
  const newOligos = rows.filter((r) => !r.existing).map((r) => ({ name: r.name, sequence: r.p.sequence }))
  // Where the window stands on the way Number oligos -> Add to oligo tables (cloning/oligoStep.ts): what blocks the two buttons is said beside the list tiles, not only after a click
  // a primer a switched-on list holds (by its bases) is `existing` here; the chosen list is asked as well, as in Custom cloning, for one that it holds while it is switched off
  const step = oligoStepOf({ fileLists: fileLists.length, chosen: !!chosen, newOligos: newOligos.length, unnamed: rows.filter((r) => !r.existing && r.name === r.defaultName).length, unwritten: oligosMissingFromList(newOligos, chosen?.parse.oligos).length })
  const listButtonsAct = oligoListButtonsCanAct(step)
  const canAdd = oligoAddButtonCanAct(step)
  const blue = oligoStepBlue(step)
  // why the two buttons are blocked, or why there is nothing left for them: beside the list tiles and as the tooltip of both buttons
  const stepLine = oligoStepLine(step, { newOligos: newOligos.length, listName: chosen?.name, subject: 'design' })
  const addLine = oligoAddBlockedLine(step, { newOligos: newOligos.length, listName: chosen?.name, subject: 'design' })
  const conflicts = useMemo(() => nameConflicts(rows.map((r) => ({ name: r.name, sequence: r.p.sequence, existing: r.existing })), tableOligos), [rows, tableOligos])

  const pair = useMemo(() => (design.ok ? pairOfDesign(design, region, sequence.length, rows[0]?.name ?? 'fwd', rows[1]?.name ?? 'rev') : null), [design, region, sequence.length, rows])
  const simulated = useMemo(() => (pair ? simulatePair(sequence, circular, pair, k, maxMismatches) : null), [pair, sequence, circular, k, maxMismatches])
  const mapData = useMemo(() => (pair ? buildPairMap({ sequence, features, primers, visibility, region, pair }) : null), [pair, sequence, features, primers, visibility, region])

  // Writing to the store tells every window that shows the names, this one included: the new name reaches `names` above.
  const rename = (sequenceOf: string, name: string) => void withPrimerName(names, sequenceOf, name)
  const copyOligos = async () => {
    try {
      await navigator.clipboard.writeText(newOligos.map((x) => `${x.name}\t${x.sequence}`).join('\n'))
      window.toastr?.success(`${newOligos.length} oligo${newOligos.length === 1 ? '' : 's'} copied.`, 'PCR')
    } catch {
      window.toastr?.warning('The clipboard is not available.', 'PCR')
    }
  }
  // What the buttons do is oligoListActions.ts (the same functions as Custom cloning's Oligos section); here they are only pressed and their sentence is shown.
  const numberOligos = () => run(() => numberNewOligos({ chosen: chosen!, refreshFiles: tables.refreshFiles, newOligos, rename }))
  const addToTables = () =>
    run(() => addNewOligosToList({ chosen: chosen!, refreshFiles: tables.refreshFiles, primers: rows.map((r) => ({ name: r.name, sequence: r.p.sequence, existing: r.existing })), newOligos }))

  return (
    <div style={{ display: 'flex', flex: 1, minHeight: 0, alignItems: 'stretch' }}>
      <div style={{ ...toolBody, flex: 1, minWidth: 0, gap: 14 }} data-fit-scroll>
        {!design.ok || !simulated || !pair ? (
          <div style={toolMuted}>{design.ok ? '' : design.reason}</div>
        ) : (
          <>
            <div>
              <div style={{ display: 'flex', alignItems: 'center', flexWrap: 'wrap', gap: 8, marginBottom: 6 }}>
                <span style={sub}>Primers for the selection ({formatNumber(design.length)} bp)</span>
                {/* The actions stand NEXT TO the title, as in Custom cloning (03.11.2026: not at the far edge, where they were not seen). */}
                <button type="button" className={stepButton(blue.number)} onClick={numberOligos} disabled={!listButtonsAct || working} title={stepLine ?? undefined}>
                  Number oligos
                </button>
                <button type="button" className={stepButton(false)} onClick={() => void copyOligos()} disabled={!newOligos.length}>
                  Copy
                </button>
                <button type="button" className={stepButton(blue.add)} onClick={addToTables} disabled={!canAdd || working} title={addLine ?? undefined}>
                  Add to oligo tables
                </button>
              </div>
              <OligoListChooser tables={tables} fileLists={fileLists} chosen={chosen} chooseList={chooseList} standalone={false} step={step} line={stepLine} />
              <table style={toolTable}>
                <thead>
                  <tr>
                    <th style={toolTh}>Oligo</th>
                    <th style={toolTh}>Sequence, 5′ to 3′</th>
                    <th style={{ ...toolTh, textAlign: 'right' }}>nt</th>
                    <th style={{ ...toolTh, textAlign: 'right' }}>Tm</th>
                    <th style={{ ...toolTh, textAlign: 'right' }} title="G/C in the primer, and in its last five nt">
                      G/C
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {rows.map((r) => (
                    <tr key={r.p.direction}>
                      <td style={{ ...toolTd, whiteSpace: 'nowrap', verticalAlign: 'top' }}>
                        {r.existing ? (
                          <div style={{ fontWeight: 600 }}>{r.name}</div>
                        ) : isNamedByList(r.p.sequence, listNames) ? (
                          <OligoNameFromList name={r.name} listName={chosen?.name} />
                        ) : (
                          <PrimerNameField value={r.name} placeholder={r.defaultName} conflict={conflicts.get(r.name)} onCommit={(n) => rename(r.p.sequence, n)} />
                        )}
                        <div style={{ ...toolMuted, fontSize: 11 }}>
                          {r.p.direction === 'forward' ? `Forward, 5′ end at ${formatNumber(region.start + 1)}` : `Reverse, 5′ end at ${formatNumber(region.end + 1)}`}
                          {r.existing ? (() => {
                            const src = findExistingOligoSource(tableOligos, r.p.sequence, r.name)
                            return src ? `, in ${src}` : ', in the oligo table'
                          })() : ''}
                        </div>
                      </td>
                      <td style={{ ...toolTd, ...mono, overflowWrap: 'anywhere', verticalAlign: 'top' }}>{r.p.sequence}</td>
                      <td style={{ ...toolTd, textAlign: 'right', verticalAlign: 'top' }}>{r.p.sequence.length}</td>
                      <td style={{ ...toolTd, textAlign: 'right', verticalAlign: 'top' }} title="Tm of the primer">
                        {r.p.tm === null ? '' : r.p.tm.toFixed(1)}
                      </td>
                      <td style={{ ...toolTd, textAlign: 'right', verticalAlign: 'top', whiteSpace: 'nowrap' }}>
                        {r.p.annealingGc} ({r.p.clampGc})
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
              {/* What a primer misses is said, not hidden. */}
              {rows.flatMap((r) => designNotes(r.p).map((n) => `${r.name}: ${n}`)).map((t, i) => (
                <div key={i} style={{ ...toolMuted, fontSize: 12 }}>
                  {t}
                </div>
              ))}
            </div>
            {/* The Sequence View of the product: exactly the selection, with the two primers over their bases. */}
            <PairSequenceView viewName={`${editorName}-pcrdesignseq`} mapData={mapData} />
            {/* The PCR check of the pair: the same result the other views show (gel, products, binding sites). */}
            <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
              <div style={{ ...sub, display: 'flex', alignItems: 'center', gap: 10 }}>
                PCR check: {primerLabel(pair.fwd)} + {primerLabel(pair.rev)}
                <button type="button" className="bp3-button bp3-small" title="Shows this pair under Manual, where primers can be added or removed" onClick={() => onOpenInManual(pair)}>
                  Open in Manual
                </button>
              </div>
              <PcrResultPanel result={simulated.result} />
            </div>
          </>
        )}
      </div>
    </div>
  )
}
