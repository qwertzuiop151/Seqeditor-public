// The oligos of the whole family, in the plan column below the steps: every distinct oligo once, grouped by how many constructs use it (those that every construct uses first), with one square for each construct,
// filled where the construct uses the oligo and empty where it does not (a shape, never a colour alone). The section can be folded and starts folded (the table is the long part); the choice is remembered, as for the
// oligos of one plan (PlanResult.tsx). The names are the ones the plan of the construct on screen carries: numbered over the whole family, or the names given.
import { useSyncExternalStore, type CSSProperties } from 'react'
import { CHROME_MUTED } from '../../ui/chromeColors'
import { storedKey } from '../../util/storedKey'
import { toolMuted } from '../toolWindowStyles'

const OPEN_KEY = 'seqeditor.customCloning.familyOligosOpen.v1'
const openStore = storedKey(OPEN_KEY)
const iconButton = 'bp3-button bp3-minimal bp3-small'
const cell: CSSProperties = { padding: '3px 10px', borderBottom: '1px solid rgba(255,255,255,0.06)' }
const head: CSSProperties = { textAlign: 'left', padding: '4px 10px', borderBottom: '1px solid rgba(255,255,255,0.15)', opacity: 0.7, fontWeight: 600, fontSize: 12 }
/** How many bases of an oligo the table shows before the rest is behind an ellipsis (the whole oligo is the tooltip). */
const SEQUENCE_SHOWN = 36

export interface FamilyOligosProps {
  oligos: readonly { sequence: string; name: string; usedBy: number[]; existing: boolean }[]
  /** The constructs, in the order of the strip: the place of each one in `usedBy` (-1 for a construct that has nothing to plan). */
  columns: readonly { id: string; name: string; index: number }[]
}

const square = (on: boolean): CSSProperties => ({ display: 'inline-block', width: 11, height: 11, border: `2px solid ${CHROME_MUTED}`, borderRadius: 2, boxSizing: 'border-box', background: on ? CHROME_MUTED : 'transparent' })

export default function FamilyOligos({ oligos, columns }: FamilyOligosProps) {
  const open = useSyncExternalStore(openStore.subscribe, openStore.read) === '1'
  const withPlan = columns.filter((c) => c.index >= 0).length
  // the sizes of the groups, the largest first: "In every construct" (all that have a plan), then fewer
  const sizes = [...new Set(oligos.map((o) => o.usedBy.length))].sort((a, b) => b - a)
  const title = (n: number) => (n === withPlan ? 'In every construct' : n === 1 ? 'In one construct only' : `In ${n} constructs`)
  return (
    <section data-family-oligos="">
      <div style={{ display: 'flex', alignItems: 'center', flexWrap: 'wrap', gap: 8, marginBottom: open ? 6 : 0 }}>
        <button type="button" className={iconButton} aria-expanded={open} aria-label={open ? 'Fold the oligos of the family' : 'Unfold the oligos of the family'} onClick={() => openStore.write(open ? '0' : '1')}>
          <span className={`bp3-icon bp3-icon-chevron-${open ? 'down' : 'right'}`} />
          <span style={{ fontWeight: 600 }}>Family oligos</span>
        </button>
        <span style={toolMuted}>{`${oligos.length} different oligos for ${withPlan} constructs`}</span>
      </div>
      {open && (
        <table style={{ borderCollapse: 'collapse', width: '100%', maxWidth: 980, fontSize: 13 }}>
          <thead>
            <tr>
              <th style={head}>Oligo</th>
              <th style={head}>Sequence (5' to 3')</th>
              <th style={{ ...head, textAlign: 'right' }}>nt</th>
              {columns.map((c, k) => (
                <th key={c.id} style={{ ...head, textAlign: 'center' }} title={c.name}>
                  {k + 1}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {sizes.map((n) => {
              const rows = oligos.filter((o) => o.usedBy.length === n)
              return [
                <tr key={`group${n}`}>
                  <td colSpan={3 + columns.length} style={{ padding: '8px 10px 3px', fontWeight: 600, fontSize: 12, opacity: 0.85 }}>{`${title(n)} (${rows.length})`}</td>
                </tr>,
                ...rows.map((o) => (
                  <tr key={o.sequence}>
                    <td style={cell}>{o.name}</td>
                    <td style={{ ...cell, fontFamily: 'ui-monospace, monospace', fontSize: 12 }} title={o.sequence}>
                      {o.sequence.length > SEQUENCE_SHOWN ? `${o.sequence.slice(0, SEQUENCE_SHOWN - 2)}...` : o.sequence}
                    </td>
                    <td style={{ ...cell, textAlign: 'right' }}>{o.sequence.length}</td>
                    {columns.map((c) => (
                      <td key={c.id} style={{ ...cell, textAlign: 'center' }} title={c.index >= 0 ? `${c.name}: ${o.usedBy.includes(c.index) ? 'uses it' : 'does not use it'}` : `${c.name}: nothing to plan`}>
                        <span style={square(c.index >= 0 && o.usedBy.includes(c.index))} />
                      </td>
                    ))}
                  </tr>
                )),
              ]
            })}
          </tbody>
        </table>
      )}
    </section>
  )
}
