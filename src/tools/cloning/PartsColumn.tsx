// The left column of the Custom cloning window: the parts in the order they sit in the finished circle, with the junction the plan chose
// between each two of them. Everything here is about WHAT is cloned: which parts, in which order, in which direction, and (for a Type IIS
// junction) which overhang. Order, direction and the overhang are decisions of the user; the plan (right column) follows from them.
import type { CSSProperties } from 'react'
import { useConfirm } from '../../workspace/confirmService'
import { enzymeNameWithKitNumber } from '../../enzymes/enzymeDisplayName'
import { formatNumber } from '../../util/formatNumber'
import { CHROME_MUTED } from '../../ui/chromeColors'
import { toolMuted } from '../toolWindowStyles'
import { clearAssemblyParts, moveAssemblyPart, removeAssemblyPart, renameAssemblyPart, reverseAssemblyPart, type AssemblyPart } from './assemblyParts'
import { carriedBy, junctionsByPart } from './cloningViewModel'
import type { CloningPlan, Junction } from './cloningTypes'

const mono: CSSProperties = { fontFamily: 'ui-monospace, monospace', fontSize: 12 }
const COLUMNS = '22px minmax(0, 1fr) 52px 30px 84px'
const iconButton = 'bp3-button bp3-minimal bp3-small'

export interface PartsColumnProps {
  parts: AssemblyPart[]
  plan: CloningPlan | null
  /** Overhangs the user fixed, by the id of the part the junction follows. */
  pins: Record<string, string>
  onPin: (partId: string, overhang: string | null) => void
  /** Whether a Type IIS overhang can be chosen at all (not for a Gibson plan). */
  overhangsChoosable: boolean
  /** One pot: the enzymes in the tube, the enzyme the user fixed for a junction (by the id of the part it follows), and how to fix or release one. Left out: the junction shows its enzyme only. */
  onePot?: { enzymes: string[]; pins: Record<string, string>; onPin: (partId: string, enzyme: string | null) => void }
}

export default function PartsColumn({ parts, plan, pins, onPin, overhangsChoosable, onePot }: PartsColumnProps) {
  const confirm = useConfirm()
  const junctions = junctionsByPart(plan)
  const carried = carriedBy(plan)

  const removePart = async (p: AssemblyPart) => {
    const ok = await confirm({ title: 'Remove part', message: `Remove ${p.name} from the assembly?`, confirmLabel: 'Remove', danger: true })
    if (ok) removeAssemblyPart(p.id)
  }
  const clearAll = async () => {
    const ok = await confirm({ title: 'Clear assembly', message: `Remove all ${parts.length} parts from the assembly?`, confirmLabel: 'Clear', danger: true })
    if (ok) clearAssemblyParts()
  }
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 8, minHeight: 0, overflow: 'auto' }}>
      <div style={{ display: 'flex', alignItems: 'baseline', gap: 8 }}>
        <span style={{ fontWeight: 600 }}>Parts</span>
        <span style={toolMuted}>{parts.length ? `${formatNumber(parts.reduce((s, p) => s + p.sequence.length, 0))} bp in a circle` : ''}</span>
        <span style={{ flex: 1 }} />
        {parts.length > 0 && (
          <button type="button" className={iconButton} onClick={() => void clearAll()}>
            Clear
          </button>
        )}
      </div>

      {parts.length === 0 && <div style={toolMuted}>No parts yet. Right-click a selection or a feature on a map and choose Add to assembly.</div>}

      {parts.length > 0 && (
        <div role="list" aria-label="Parts in circle order">
          {parts.map((p, i) => {
            const j = junctions.get(i)
            const host = carried.get(p.id)
            return (
              <div key={p.id} role="listitem">
                <div
                  tabIndex={0}
                  style={{ display: 'grid', gridTemplateColumns: COLUMNS, alignItems: 'center', gap: 4, padding: '4px 0', borderBottom: '1px solid rgba(255,255,255,0.06)' }}
                  onKeyDown={(e) => {
                    const t = e.target as HTMLElement
                    if ((e.key === 'Delete' || e.key === 'Backspace') && t.tagName !== 'INPUT') {
                      e.preventDefault()
                      void removePart(p)
                    }
                  }}
                >
                  <span style={{ ...toolMuted, textAlign: 'right', paddingRight: 4 }}>{i + 1}</span>
                  <div style={{ minWidth: 0 }}>
                    <input
                      key={p.name}
                      className="bp3-input bp3-small field-bare"
                      aria-label={`Name of part ${i + 1}`}
                      title={p.name}
                      style={{ width: '100%', fontWeight: 600, textOverflow: 'ellipsis' }}
                      defaultValue={p.name}
                      onBlur={(e) => {
                        const v = e.target.value.trim()
                        if (v && v !== p.name) renameAssemblyPart(p.id, v)
                        else e.target.value = p.name
                      }}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') (e.target as HTMLInputElement).blur()
                      }}
                    />
                    <div style={{ ...toolMuted, fontSize: 11, padding: '0 6px', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }} title={p.source}>
                      {p.source}
                    </div>
                    {host && <div style={{ color: '#7fb4ec', fontSize: 11, padding: '0 6px' }}>carried in the primer of {host}</div>}
                  </div>
                  <span style={{ textAlign: 'right', fontVariantNumeric: 'tabular-nums' }}>{formatNumber(p.sequence.length)}</span>
                  <button
                    type="button"
                    className={iconButton}
                    aria-label={`Reverse complement ${p.name}`}
                    title={p.reversed ? 'Reverse strand of the source (click to turn back)' : 'Forward strand of the source (click to reverse complement)'}
                    style={{ fontWeight: 700, color: p.reversed ? '#e4a15c' : undefined }}
                    onClick={() => reverseAssemblyPart(p.id)}
                  >
                    {p.reversed ? '←' : '→'}
                  </button>
                  <span style={{ whiteSpace: 'nowrap', textAlign: 'right' }}>
                    <button type="button" className={iconButton} aria-label={`Move ${p.name} up`} disabled={i === 0} onClick={() => moveAssemblyPart(p.id, -1)}>
                      ▲
                    </button>
                    <button type="button" className={iconButton} aria-label={`Move ${p.name} down`} disabled={i === parts.length - 1} onClick={() => moveAssemblyPart(p.id, 1)}>
                      ▼
                    </button>
                    <button type="button" className={iconButton} aria-label={`Remove ${p.name}`} onClick={() => void removePart(p)}>
                      ×
                    </button>
                  </span>
                </div>
                <JunctionRow junction={j} pin={pins[p.id]} choosable={overhangsChoosable} onPin={(seq) => onPin(p.id, seq)} closes={i === parts.length - 1} onePot={onePot ? { enzymes: onePot.enzymes, pin: onePot.pins[p.id], onPin: (name) => onePot.onPin(p.id, name) } : undefined} />
              </div>
            )
          })}
        </div>
      )}

    </div>
  )
}

/**
 * The junction after a part: the overhang the plan chose, which can be replaced by any other overhang a window at this junction can read (a
 * list of what is possible, never free text), or the overlap the plan made. A chosen overhang is marked and can be released.
 */
function JunctionRow({ junction, pin, choosable, onPin, closes, onePot }: { junction: Junction | undefined; pin: string | undefined; choosable: boolean; onPin: (overhang: string | null) => void; closes: boolean; onePot?: { enzymes: string[]; pin: string | undefined; onPin: (enzyme: string | null) => void } }) {
  // a choice (an overhang, an enzyme) keeps its row while the plan fails and there is no junction: it can be released there
  if (!junction && !pin && !onePot?.pin) return <div style={{ height: 6 }} />
  const shown = pin ?? junction?.sequence ?? ''
  const options = junction?.kind === 'overhang' ? junction.alternatives ?? [] : []
  return (
    <div style={{ display: 'grid', gridTemplateColumns: COLUMNS, alignItems: 'center', gap: 4, padding: '2px 0 3px', color: CHROME_MUTED }} title={junction?.where}>
      <span style={{ textAlign: 'right', paddingRight: 4 }}>{closes ? '↺' : '↓'}</span>
      <div style={{ display: 'flex', alignItems: 'center', gap: 8, minWidth: 0, fontSize: 12 }}>
        {choosable && options.length > 1 ? (
          <select
            className="bp3-input bp3-small"
            aria-label="Overhang at this junction"
            title={pin ? 'Chosen overhang' : 'Overhang chosen by the plan; another one can be chosen'}
            value={shown}
            style={{ ...mono, width: 76, borderColor: pin ? '#e4a15c' : undefined }}
            onChange={(e) => onPin(e.target.value)}
          >
            {options.map((o) => (
              <option key={o} value={o}>
                {o}
              </option>
            ))}
          </select>
        ) : (
          <span style={{ ...mono, color: pin ? '#e4a15c' : undefined }}>{junction?.kind === 'overlap' ? `${junction.sequence.length} nt` : shown}</span>
        )}
        {junction && junction.kind === 'overhang' && onePot ? (
          <select
            className="bp3-input bp3-small"
            aria-label="Enzyme that cuts this junction"
            title={onePot.pin ? 'Chosen enzyme' : 'Enzyme chosen by the plan; another one can be chosen'}
            value={onePot.pin ?? junction.enzyme ?? ''}
            style={{ borderColor: onePot.pin ? '#e4a15c' : undefined }}
            onChange={(e) => onePot.onPin(e.target.value)}
          >
            {onePot.enzymes.map((name) => (
              <option key={name} value={name}>
                {enzymeNameWithKitNumber(name)}
              </option>
            ))}
          </select>
        ) : (
          junction && <span>{junction.kind === 'overhang' ? enzymeNameWithKitNumber(junction.enzyme ?? '') : `overlap, ${junction.gc} G/C`}</span>
        )}
        {onePot?.pin && (
          <button type="button" className={iconButton} aria-label="Release the chosen enzyme" title="Let the plan choose this enzyme again" onClick={() => onePot.onPin(null)}>
            ×
          </button>
        )}
        {pin && (
          <button type="button" className={iconButton} aria-label="Release the chosen overhang" title="Let the plan choose this overhang again" onClick={() => onPin(null)}>
            ×
          </button>
        )}
      </div>
    </div>
  )
}
