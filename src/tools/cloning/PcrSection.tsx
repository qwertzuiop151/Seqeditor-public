// The section PCRs at the foot of the Custom cloning window (his idea of 10.12.2026): ONE table of the PCRs of the plan with everything a PCR needs, the two oligos, the template and the size of the product, and one button that copies it to the clipboard
// for a spreadsheet (no file: a sheet per PCR is no way to work). It replaces the table of this section and the PCR rows behind the button of the section Steps, so that nothing is said twice. A PCR is told by its label (PCR 1, PCR 2 ...), its full
// name is the tooltip of the label and the card of the part, a click on it picks the part on the ring. The gel of the products stands below the table as before. What the rows say is read by `pcrTable.ts` (the same rows are copied).
import { Fragment } from 'react'
import { CHROME_MUTED } from '../../ui/chromeColors'
import { stepButton } from '../../ui/nextStep'
import { formatNumber } from '../../util/formatNumber'
import VirtualGel, { type GelLane } from '../digest/VirtualGel'
import { toolMuted, toolTable, toolTd, toolTh } from '../toolWindowStyles'
import { PartLabel } from './PartLabelButton'
import type { PcrRow } from './pcrTable'

const sectionTitle = { fontWeight: 600 } as const
const COLUMNS = 6

export default function PcrSection({
  rows,
  lanes,
  gelLength,
  onCheck,
  onCopy,
}: {
  rows: readonly PcrRow[]
  lanes: GelLane[]
  gelLength: number
  /** "PCR check" of the PCR at this place of the plan (appended below as a section of its own). */
  onCheck: (index: number) => void
  /** "Copy table": the rows as text for a spreadsheet. */
  onCopy: () => void
}) {
  return (
    <section>
      <div style={{ display: 'flex', alignItems: 'center', flexWrap: 'wrap', gap: 8, marginBottom: 6 }}>
        <span style={sectionTitle}>PCRs</span>
        <span style={toolMuted}>{rows.length}</span>
        <button type="button" className={stepButton(false)} onClick={onCopy} disabled={!rows.length} title="Copies the table to the clipboard, one line per PCR with the cells separated by tabs, to paste into a spreadsheet">
          Copy table
        </button>
      </div>
      <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
        <table style={toolTable} aria-label="PCRs">
          <thead>
            <tr>
              <th style={toolTh}>PCR</th>
              <th style={toolTh}>Forward primer</th>
              <th style={toolTh}>Reverse primer</th>
              <th style={toolTh}>Template</th>
              <th style={{ ...toolTh, textAlign: 'right' }}>Product size (bp)</th>
              <th style={toolTh} />
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <Fragment key={r.index}>
                <tr>
                  <td style={{ ...toolTd, whiteSpace: 'nowrap', verticalAlign: 'top' }}>
                    {r.told ? (
                      <PartLabel label={r.label} title={r.name} partId={r.partId} />
                    ) : (
                      <span title={r.name}>{r.label}</span>
                    )}
                  </td>
                  <td style={{ ...toolTd, whiteSpace: 'nowrap', verticalAlign: 'top' }}>{r.forward}</td>
                  <td style={{ ...toolTd, whiteSpace: 'nowrap', verticalAlign: 'top' }}>{r.reverse}</td>
                  <td style={{ ...toolTd, color: CHROME_MUTED, overflowWrap: 'anywhere', verticalAlign: 'top' }}>{r.template}</td>
                  <td style={{ ...toolTd, textAlign: 'right', whiteSpace: 'nowrap', verticalAlign: 'top' }}>{formatNumber(r.length)}</td>
                  <td style={{ ...toolTd, whiteSpace: 'nowrap', verticalAlign: 'top' }}>
                    {/* the duplex of annealed oligos is no PCR: there is nothing to check in the PCR window */}
                    {r.checkable && (
                      <button type="button" className="bp3-button bp3-minimal bp3-small" onClick={() => onCheck(r.index)}>
                        PCR check
                      </button>
                    )}
                  </td>
                </tr>
                {r.note && (
                  <tr>
                    <td colSpan={COLUMNS} style={{ ...toolTd, ...toolMuted, paddingTop: 0 }}>
                      {r.note}
                    </td>
                  </tr>
                )}
              </Fragment>
            ))}
          </tbody>
        </table>
        {lanes.length > 0 && (
          <div>
            <VirtualGel lanes={lanes} seqLen={gelLength} />
          </div>
        )}
      </div>
    </section>
  )
}
