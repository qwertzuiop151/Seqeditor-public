// The page of the family: what belongs to the constructs of a family together and to no one of them. It is the page of the tab "Family" (FamilyStrip.tsx), beside the pages of the constructs, which are the pages
// they always were. Read top to bottom: the line that says what the family needs, the oligo table the numbers and the writing go into, and the list of ALL oligos of the family, every oligo once, grouped by how
// many constructs use it (those that every construct uses first), with one ring for every construct and in its column a square, filled where the construct uses the oligo and empty where it does not (a shape,
// never a colour alone). The names of the oligos are typed here as in the Oligos section of a construct: an oligo is its bases, so the name is the name in every construct. "Number oligos" and "Add to
// oligo tables" act on the new oligos of every member, as they did when they stood on the page of a construct.
import { type CSSProperties } from 'react'
import type { useOligoTables } from '../../io/useOligoTables'
import { CHROME_BG, CHROME_MUTED } from '../../ui/chromeColors'
import { stepButton } from '../../ui/nextStep'
import { segmentButtonClass } from '../../ui/segmentButton'
import { OligoListsNotice } from '../../workspace/OligoListsStart'
import { TOOL_BODY_PADDING, toolBody, toolMuted, toolStickyBar, toolTable, toolTd, toolTh } from '../toolWindowStyles'
import FamilyRing from './FamilyRing'
import type { FamilyStripMember } from './FamilyStrip'
import OligoListChooser from './OligoListChooser'
import OligoNameFromList from './OligoNameFromList'
import PrimerNameField from './PrimerNameField'
import type { Chemistry } from './planCloning'
import { findExistingOligoSource, isNamedByList } from './primerNames'
import type { FamilyOligoActions, FamilyOligoRow } from './useFamilyOligoActions'

const FAMILY_METHODS: { id: Chemistry; label: string }[] = [
  { id: 'typeIIS', label: 'Type IIS' },
  { id: 'gibson', label: 'Gibson' },
  { id: 'hybrid', label: 'Type IIS + Gibson' },
]

type Tables = ReturnType<typeof useOligoTables>

export interface FamilyPageProps {
  /** The constructs in the order of the strip, each with its parts for the ring in the head of its column. */
  members: readonly FamilyStripMember[]
  /** The constructs in the order of the strip, with the place of each in the family's job (-1: it has nothing to plan). */
  columns: readonly { id: string; name: string; index: number }[]
  /** Every oligo of the family once; null while the plan of the family has not landed. */
  rows: readonly FamilyOligoRow[] | null
  /** The line that says what the family needs ("3 constructs, 13 oligos, 2 fewer than planned individually"), or null where it is not known yet. */
  summary: string | null
  tables: Tables
  /** The names the chosen list gives the oligos it holds, by bases: such an oligo is shown under the list's name, read-only. */
  listNames: ReadonlyMap<string, string>
  actions: FamilyOligoActions
  /** Gives the oligo of this sequence a name of its own in every construct (an empty name takes it away). */
  onRenamePrimer: (sequence: string, name: string) => void
  /** The user chose an oligo list tile in this window: a window that came from a file names its oligos by the chosen list from then on. */
  onChooseList: () => void
  /** The cloning method shared by all constructs of the family, or 'mixed' when they differ (issue #255). */
  method?: Chemistry | 'mixed'
  /** Sets the cloning method for every construct in the family at once (issue #255). */
  onSetMethod?: (method: Chemistry) => void
}

const sectionTitle: CSSProperties = { fontWeight: 600 }
const mono: CSSProperties = { fontFamily: 'ui-monospace, monospace', fontSize: 12 }
const square = (on: boolean): CSSProperties => ({ display: 'inline-block', width: 11, height: 11, border: `2px solid ${CHROME_MUTED}`, borderRadius: 2, boxSizing: 'border-box', background: on ? CHROME_MUTED : 'transparent' })

export default function FamilyPage({ members, columns, rows, summary, tables, listNames, actions, onRenamePrimer, onChooseList, method, onSetMethod }: FamilyPageProps) {
  const withPlan = columns.filter((c) => c.index >= 0).length
  const oligos = rows ?? []
  // the sizes of the groups, the largest first: "In every construct" (all that have a plan), then fewer
  const sizes = [...new Set(oligos.map((o) => o.usedBy.length))].sort((a, b) => b - a)
  const title = (n: number) => (n === withPlan ? 'In every construct' : n === 1 ? 'In one construct only' : `In ${n} constructs`)
  const at = new Map(oligos.map((o, i) => [o.sequence, i]))
  const { blue, canAct, canAdd, working, line, addLine } = actions
  return (
    <div data-family-page="" style={{ ...toolBody, gap: 10 }}>
      {/* the heading with the actions stays in view while the list scrolls under it */}
      <div style={{ display: 'flex', alignItems: 'center', flexWrap: 'wrap', gap: 8, ...toolStickyBar(CHROME_BG, TOOL_BODY_PADDING) }}>
        <span style={sectionTitle}>Family oligos</span>
        {summary && (
          <span data-family-summary="" style={toolMuted}>
            {summary}
          </span>
        )}
        <button type="button" className={stepButton(blue.number)} onClick={actions.number} disabled={!canAct || working} title={line ?? undefined}>
          Number oligos
        </button>
        {actions.newOligos.length > 0 && (
          <button type="button" className={stepButton(false)} onClick={() => void actions.copy()} title="Copy new oligos (name and sequence)">
            {actions.named.length > actions.newOligos.length ? 'Copy new' : 'Copy'}
          </button>
        )}
        {actions.named.length > actions.newOligos.length && (
          <button type="button" className={stepButton(false)} onClick={() => void actions.copyAll()} title="Copy all oligos needed for this family, including existing ones (name and sequence)">
            Copy all
          </button>
        )}
        <button type="button" className={stepButton(blue.add)} onClick={actions.add} disabled={!canAdd || working} title={addLine ?? undefined}>
          Add to oligo tables
        </button>
        {onSetMethod && (
          <div style={{ display: 'flex', alignItems: 'center', gap: 6, marginLeft: 4, paddingLeft: 12, borderLeft: '1px solid rgba(255,255,255,0.14)' }}>
            <span style={toolMuted}>Method</span>
            <div className="bp3-button-group bp3-small" role="radiogroup" aria-label="Cloning method for all constructs" data-family-method="">
              {FAMILY_METHODS.map((m) => (
                <button key={m.id} type="button" role="radio" aria-checked={method === m.id} className={segmentButtonClass(method === m.id)} onClick={() => onSetMethod(m.id)}>
                  {m.label}
                </button>
              ))}
            </div>
            {method === 'mixed' && <span style={toolMuted}>Mixed</span>}
          </div>
        )}
      </div>
      <OligoListChooser
        tables={tables}
        fileLists={actions.fileLists}
        chosen={actions.chosen}
        chooseList={(tileName) => {
          onChooseList()
          actions.chooseList(tileName)
        }}
        standalone
        step={actions.step}
        line={line}
      />
      <OligoListsNotice api={tables} />
      {oligos.length > 0 && (
        <section data-family-oligos="">
          <table style={{ ...toolTable, width: 'auto' }}>
            <thead>
              <tr>
                <th style={{ ...toolTh, verticalAlign: 'bottom' }}>Oligo</th>
                <th style={{ ...toolTh, verticalAlign: 'bottom' }}>Sequence, 5′ to 3′</th>
                <th style={{ ...toolTh, textAlign: 'right', verticalAlign: 'bottom' }}>nt</th>
                {columns.map((c) => {
                  const m = members.find((x) => x.id === c.id)
                  return (
                    <th key={c.id} style={{ ...toolTh, textAlign: 'center', verticalAlign: 'bottom', opacity: 1 }} title={c.name}>
                      <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 2 }}>
                        {m && <FamilyRing parts={m.parts} changed={m.changed} size={64} label={`${c.name}: ${m.parts.length} parts`} />}
                        <span style={{ fontSize: 11, fontWeight: 600, maxWidth: 84, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', opacity: 0.8 }}>{c.name}</span>
                      </div>
                    </th>
                  )
                })}
              </tr>
            </thead>
            <tbody>
              {sizes.map((n) => {
                const group = oligos.filter((o) => o.usedBy.length === n)
                return [
                  <tr key={`group${n}`}>
                    <td colSpan={3 + columns.length} style={{ padding: '10px 10px 3px', fontWeight: 600, fontSize: 12, opacity: 0.85 }}>{`${title(n)} (${group.length})`}</td>
                  </tr>,
                  ...group.map((o) => {
                    const source = o.existing ? findExistingOligoSource(tables.merged.oligos, o.sequence, o.shown) : undefined
                    const existingLocal = o.existing && (tables.reading || source !== undefined)
                    return (
                    <tr key={o.sequence}>
                      <td style={{ ...toolTd, whiteSpace: 'nowrap', verticalAlign: 'middle' }}>
                        {existingLocal ? (
                          <div style={{ fontWeight: 600 }}>{o.shown}</div>
                        ) : isNamedByList(o.sequence, listNames) ? (
                          <OligoNameFromList name={o.shown} listName={actions.chosen?.name} />
                        ) : (
                          <PrimerNameField value={o.shown} placeholder={o.name} conflict={actions.conflicts.get(actions.named[at.get(o.sequence) ?? 0]?.name)} onCommit={(name) => onRenamePrimer(o.sequence, name)} />
                        )}
                        {o.existing && !tables.reading && (
                          <div style={{ ...toolMuted, fontSize: 11 }}>{source === undefined ? 'from saved file, not in the oligo tables' : source ? `in ${source}` : 'existing oligo'}</div>
                        )}
                      </td>
                      <td style={{ ...toolTd, ...mono, overflowWrap: 'anywhere', verticalAlign: 'middle', minWidth: 300, maxWidth: 560 }}>{o.sequence}</td>
                      <td style={{ ...toolTd, textAlign: 'right', verticalAlign: 'middle' }}>{o.sequence.length}</td>
                      {columns.map((c) => (
                        <td key={c.id} style={{ ...toolTd, textAlign: 'center', verticalAlign: 'middle' }} title={c.index >= 0 ? `${c.name}: ${o.usedBy.includes(c.index) ? 'uses it' : 'does not use it'}` : `${c.name}: nothing to plan`}>
                          <span style={square(c.index >= 0 && o.usedBy.includes(c.index))} />
                        </td>
                      ))}
                    </tr>
                    )
                  }),
                ]
              })}
            </tbody>
          </table>
        </section>
      )}
    </div>
  )
}
