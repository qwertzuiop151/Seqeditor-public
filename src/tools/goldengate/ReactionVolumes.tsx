// The pipetting volumes of the assembly on screen (the reaction of `reactionOfAssembly.ts`) as the window shows them, under the table of the parts: one row per plasmid (stock, length, amount, volume to
// pipette), the enzyme mix, the water and the total, the settings of the reaction behind one button, and the button that saves the sheet. Facts only, no verdict: where the smallest volume raised a
// plasmid's volume, the text says how much DNA that volume carries; where the pieces and the mix are more than the total, it says by how much. The stock of every plasmid is an input of its row; the backbone is
// the one the ring names (the origin of replication it carries), and the user may name another.
import { useState } from 'react'
import DecimalInput from '../../ui/DecimalInput'
import { nextFieldClass } from '../../ui/nextStepField'
import { CHROME_MUTED } from '../../ui/chromeColors'
import { parseNumberDraft } from '../../ui/NumberInput'
import { formatDecimal, formatNumber } from '../../util/formatNumber'
import { toolMuted, toolNote, toolTable, toolTd, toolTh } from '../toolWindowStyles'
import type { PieceVolume } from '../cloning/digestionLigationVolumes'
import type { AssemblyReaction } from './reactionOfAssembly'
import { REACTION_FIELDS, defaultOfField, enzymeStockOf, withEnzymeStockOf, withFieldOf, type ReactionFieldKey, type ReactionOverrides } from './reactionSettings'

export const DEFAULT_STOCK_NOTE = 'A stock that is not entered is taken as 100 ng/µL'
export const NO_BACKBONE_NOTE = 'Choose the backbone: no single plasmid carries the origin of replication.'

const num = { textAlign: 'right', whiteSpace: 'nowrap', verticalAlign: 'middle' } as const
const mid = { verticalAlign: 'middle' } as const

/** The cell with the stock of a plasmid: the number the user may change. */
function StockInput({ row, onConc }: { row: PieceVolume; onConc: (partId: string, conc: number) => void }) {
  return (
    <DecimalInput
      className="bp3-input bp3-small"
      style={{ width: 74, textAlign: 'right' }}
      aria-label={`Stock of ${row.piece.name} in ng/µL`}
      value={row.piece.concNgPerUl}
      min={0.1}
      onCommit={(n) => onConc(row.piece.id, n)}
    />
  )
}

const backboneTitle = (by: 'chosen' | 'origin' | 'overhangs' | undefined): string | undefined =>
  by === 'origin' ? 'The plasmid that carries the origin of replication' : by === 'overhangs' ? 'The plasmid that runs back from the last overhang to the first' : by === 'chosen' ? 'Chosen' : undefined

/** The lines under the plasmids: the mix, the water and the total, each with its volume in the last column; `labelSpan` is the number of columns the label runs over. */
function MixRows({ reaction, labelSpan }: { reaction: AssemblyReaction; labelSpan: number }) {
  const { calc } = reaction
  const sum = calc.waterUl === null || calc.dnaUl === null ? null : calc.dnaUl + calc.mix.reduce((s, m) => s + m.ul, 0) + calc.waterUl
  const line = (label: string, ul: number | null, bold = false, top = false) => (
    <tr key={label} style={top ? { borderTop: '1px solid rgba(255,255,255,0.22)' } : undefined}>
      <td style={{ ...toolTd, color: bold ? undefined : CHROME_MUTED, fontWeight: bold ? 600 : 400 }} colSpan={labelSpan}>
        {label}
      </td>
      <td style={{ ...toolTd, ...num, fontWeight: bold ? 600 : 400 }}>{ul === null ? '' : formatDecimal(ul, 2)}</td>
    </tr>
  )
  return (
    <>
      {calc.mix.map((m) => line(m.label, m.ul, false, m === calc.mix[0]))}
      {line('Water', calc.waterUl, calc.overfull)}
      {line('Total', sum === null ? null : Number(sum.toFixed(6)), true, true)}
    </>
  )
}

/** What the numbers do not say by themselves: a volume that the smallest volume raised, and a reaction that does not fit its tube. */
function Facts({ reaction }: { reaction: AssemblyReaction }) {
  const { calc } = reaction
  const raised = calc.rows.filter((r) => r.raisedToFloor && r.pipetteFmol !== null && r.pipetteUl !== null)
  return (
    <>
      {raised.map((r) => (
        <div key={r.piece.id} style={toolNote}>
          {r.piece.name}: {formatDecimal(r.pipetteUl as number, 1)} µL is the smallest volume pipetted; it carries {formatNumber(Math.round(r.pipetteFmol as number))} fmol, {formatNumber(r.fmol)} fmol were asked for.
        </div>
      ))}
      {calc.overfull && calc.waterUl !== null && (
        <div style={toolNote}>
          The plasmids and the mix are {formatDecimal(-calc.waterUl, 1)} µL more than the total volume of {formatDecimal(calc.totalUl, 1)} µL.
        </div>
      )}
    </>
  )
}

/** The stock of an enzyme nobody stated yet: the field of the next step, committed with the first valid number. */
function MissingStockInput({ name, onStock }: { name: string; onStock: (n: number) => void }) {
  const [text, setText] = useState('')
  return (
    <div className={`bp3-input-group bp3-small ${nextFieldClass(true)}`} style={{ width: 100 }}>
      <input
        className="bp3-input bp3-small app-next-field__input"
        style={{ textAlign: 'right' }}
        type="text"
        inputMode="decimal"
        aria-label={`Stock of ${name} in U/µL`}
        value={text}
        onChange={(e) => {
          setText(e.target.value)
          const n = parseNumberDraft(e.target.value.replace(',', '.'), 0.1, Infinity, false)
          if (n !== null) onStock(n)
        }}
      />
    </div>
  )
}

const GROUPS: readonly (readonly ReactionFieldKey[])[] = [
  ['totalUl', 'backboneFmol', 'insertFmol', 'stepUl', 'minUl'],
  ['bufferFinalX', 'bufferStockX', 'ligaseCeu', 'ligaseStockWeissPerUl', 'ceuPerWeissUnit', 'enzymeUnits'],
]

/** The settings of the reaction: every number with its unit in two groups (what goes in, what the mix is made of), the enzyme with its stock, and the way back to the defaults. */
function SettingsForm({ enzymeName, overrides, onOverrides, onRestoreDefaults }: { enzymeName: string; overrides: ReactionOverrides; onOverrides: (next: ReactionOverrides) => void; onRestoreDefaults: () => void }) {
  const stock = enzymeStockOf(enzymeName, overrides)
  const shownName = stock?.name ?? enzymeName
  const cell = { padding: '3px 10px 3px 0' } as const
  const row = (key: ReactionFieldKey) => {
    const f = REACTION_FIELDS.find((x) => x.key === key)!
    const label = key === 'enzymeUnits' ? `${shownName}, in the reaction` : f.label
    return (
      <tr key={key}>
        <td style={{ ...cell, color: CHROME_MUTED }}>{label}</td>
        <td style={cell}>
          <DecimalInput
            className="bp3-input bp3-small"
            style={{ width: 80, textAlign: 'right' }}
            aria-label={`${label} in ${f.unit}`}
            value={overrides[key] ?? defaultOfField(key)}
            min={f.min}
            onCommit={(n) => onOverrides(withFieldOf(overrides, key, n === defaultOfField(key) ? undefined : n))}
          />
        </td>
        <td style={{ ...cell, ...toolMuted }}>{f.unit}</td>
      </tr>
    )
  }
  return (
    <div style={{ border: '1px solid rgba(255,255,255,0.12)', borderRadius: 4, padding: '8px 12px', display: 'flex', flexDirection: 'column', gap: 6 }}>
      <div style={{ display: 'flex', gap: 40, flexWrap: 'wrap', alignItems: 'flex-start' }}>
        <table style={{ width: 'auto' }}>
          <tbody>{GROUPS[0].map(row)}</tbody>
        </table>
        <table style={{ width: 'auto' }}>
          <tbody>
            {GROUPS[1].map(row)}
            <tr>
              <td style={{ ...cell, color: CHROME_MUTED }}>{shownName}, stock</td>
              <td style={cell}>
                {stock ? (
                  <DecimalInput
                    className="bp3-input bp3-small"
                    style={{ width: 80, textAlign: 'right' }}
                    aria-label={`Stock of ${shownName} in U/µL`}
                    value={stock.stockUnitsPerUl}
                    min={0.1}
                    onCommit={(n) => onOverrides(withEnzymeStockOf(overrides, enzymeName, n))}
                  />
                ) : (
                  <MissingStockInput name={enzymeName} onStock={(n) => onOverrides(withEnzymeStockOf(overrides, enzymeName, n))} />
                )}
              </td>
              <td style={{ ...cell, ...toolMuted }}>U/µL</td>
            </tr>
          </tbody>
        </table>
      </div>
      <div style={{ display: 'flex', justifyContent: 'flex-end' }}>
        <button type="button" className="bp3-button bp3-small" onClick={onRestoreDefaults}>
          Restore defaults
        </button>
      </div>
    </div>
  )
}

export interface ReactionPanelProps {
  /** The reaction of the closed ring; null where it cannot be calculated yet (the stock of the enzyme is not known). */
  reaction: AssemblyReaction | null
  /** The name the system gives its enzyme. */
  enzymeName: string
  overrides: ReactionOverrides
  onOverrides: (next: ReactionOverrides) => void
  onRestoreDefaults: () => void
  onConc: (partId: string, conc: number) => void
  /** Name a plasmid as the backbone; null takes the choice back, so that the ring names it again. */
  onBackbone: (partId: string | null) => void
  onSave: () => void
  /** What the last save said ("Saved: <path>"), or ''. */
  saveMessage: string
}

export default function ReactionPanel({ reaction, enzymeName, overrides, onOverrides, onRestoreDefaults, onConc, onBackbone, onSave, saveMessage }: ReactionPanelProps) {
  const stockKnown = enzymeStockOf(enzymeName, overrides) !== null
  const [open, setOpen] = useState(false)
  const noBackbone = reaction !== null && reaction.backbone === null
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
        <strong>Reaction</strong>
        {saveMessage && <span style={{ ...toolMuted, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', minWidth: 0 }}>{saveMessage}</span>}
        <span style={{ flex: 1 }} />
        <button type="button" className={`bp3-button bp3-small${open ? ' bp3-active' : ''}`} aria-expanded={open} onClick={() => setOpen((o) => !o)}>
          Reaction settings
        </button>
        <button type="button" className="bp3-button bp3-small" disabled={!reaction} title={reaction ? undefined : `Requires the stock of ${enzymeName}.`} onClick={onSave}>
          Save pipetting sheet
        </button>
      </div>
      {!stockKnown && (
        // the one thing that is missing is a number: its field stands right here, where the table will be, and carries the emphasis of the next step
        <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
          <span>Enter the stock of {enzymeName} to calculate the volumes:</span>
          <MissingStockInput name={enzymeName} onStock={(n) => onOverrides(withEnzymeStockOf(overrides, enzymeName, n))} />
          <span style={toolMuted}>U/µL</span>
        </div>
      )}
      {open && <SettingsForm enzymeName={enzymeName} overrides={overrides} onOverrides={onOverrides} onRestoreDefaults={onRestoreDefaults} />}
      {reaction && (
        <>
          {noBackbone && <div>{NO_BACKBONE_NOTE}</div>}
          <table style={toolTable}>
            <thead>
              <tr>
                <th style={toolTh}>Plasmid</th>
                <th style={toolTh}>Role</th>
                <th style={{ ...toolTh, ...num }}>Stock (ng/µL)</th>
                <th style={{ ...toolTh, ...num }}>Length (bp)</th>
                <th style={{ ...toolTh, ...num }}>Amount (fmol)</th>
                <th style={{ ...toolTh, ...num }}>Pipette (µL)</th>
              </tr>
            </thead>
            <tbody>
              {reaction.calc.rows.map((r) => {
                const backbone = r.piece.role === 'backbone'
                return (
                  // the button that changes the role stands on the row under the pointer (or focus), as the one of a result row of Search library does; where the ring names no backbone it stands on every row
                  <tr key={r.piece.id} className="app-hit-row">
                    <td style={{ ...toolTd, ...mid }}>{r.piece.name}</td>
                    <td style={{ ...toolTd, ...mid, whiteSpace: 'nowrap' }}>
                      {/* a flex row, so that the word stands on the middle line of the row whether or not the button beside it is shown */}
                      <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                        <span style={{ fontWeight: backbone ? 600 : 400 }} title={backbone ? backboneTitle(reaction.backbone?.by) : undefined}>
                          {backbone ? 'Backbone' : 'Insert'}
                        </span>
                        {!backbone && (
                          <button type="button" className={`bp3-button bp3-small${noBackbone ? '' : ' app-hit-add'}`} onClick={() => onBackbone(r.piece.id)}>
                            Set as backbone
                          </button>
                        )}
                        {backbone && reaction.backbone?.by === 'chosen' && (
                          <button type="button" className="bp3-button bp3-small app-hit-add" title="The ring names the backbone again" onClick={() => onBackbone(null)}>
                            Detect backbone
                          </button>
                        )}
                      </div>
                    </td>
                    <td style={{ ...toolTd, ...num }}>
                      <StockInput row={r} onConc={onConc} />
                    </td>
                    <td style={{ ...toolTd, ...num }}>{formatNumber(r.piece.bp)}</td>
                    <td style={{ ...toolTd, ...num }}>{formatNumber(r.fmol)}</td>
                    <td style={{ ...toolTd, ...num, fontWeight: 600 }}>{r.pipetteUl === null ? '' : formatDecimal(r.pipetteUl, 1)}</td>
                  </tr>
                )
              })}
              <MixRows reaction={reaction} labelSpan={5} />
            </tbody>
          </table>
          <Facts reaction={reaction} />
          <div style={toolMuted}>{DEFAULT_STOCK_NOTE}</div>
        </>
      )}
    </div>
  )
}
