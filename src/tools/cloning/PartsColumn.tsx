// The left column of the Custom cloning window: the parts as a RING TO SCALE in the order they sit in the finished circle, with the junction the plan chose at each seam, and under the ring a card for the part or the
// junction the user picked (or points at). Everything here is about WHAT is cloned: which parts, in which order (dragged along the ring), in which direction, and (for a Type IIS junction) which overhang. Order,
// direction and the overhang are decisions of the user; the plan (right column) follows from them. The card carries what the rows of the list carried before: the name, the source, the length, the strand, the switch
// "Annotate part", how the part is made, the move and the removal of the part, and for a junction its overhang and its enzyme.
import { useEffect, useRef, useState, type CSSProperties } from 'react'
import { useConfirm } from '../../workspace/confirmService'
import { enzymeNameWithKitNumber } from '../../enzymes/enzymeDisplayName'
import { formatNumber } from '../../util/formatNumber'
import { CHROME_MUTED, CHROME_TEXT } from '../../ui/chromeColors'
import { toolMuted, toolStickyBar } from '../toolWindowStyles'
import { AnnotateSwitch, ANNOTATE_PART_TOOLTIP_CUSTOM_CLONING } from '../../ui/AnnotateSwitch'
import { clearAssemblyParts, moveAssemblyPart, moveAssemblyPartTo, removeAssemblyPart, renameAssemblyPart, reverseAssemblyPart, setAssemblyPartMadeBy, setAssemblyPartUnmarked, type AssemblyPart } from './assemblyParts'
import { carriedHosts, junctionsByPart } from './cloningViewModel'
import type { CloningPlan, CloningRules, Junction } from './cloningTypes'
import { opensAMap } from '../../ui/opensAMap'
import MadeByChoice from './MadeByChoice'
import { partsRingOf } from './partsRingModel'
import PartsRing, { RING_LABEL_ROOM, partKey, seamKey } from './PartsRing'
import { revealJunction, setShownJunction } from './shownJunction'
import type { Chemistry } from './planCloning'
import { NoPartsYet } from './PartsEmptyState'

const mono: CSSProperties = { fontFamily: 'ui-monospace, monospace', fontSize: 12 }
const iconButton = 'bp3-button bp3-minimal bp3-small'
const CHOSEN = '#e4a15c'
const MIN_SIZE = 260
const MAX_SIZE = 440
/** The card keeps this height, so that the column does not jump as the pointer passes from part to part. */
const CARD_MIN_HEIGHT = 236
/** How long the pointer has to rest on an arc or a seam before the card shows it: a pass over the ring on the way down to the card changes nothing (the arc itself is lifted at once). */
const HOVER_INTENT_MS = 140

export interface PartsColumnProps {
  parts: AssemblyPart[]
  plan: CloningPlan | null
  /** Overhangs the user fixed, by the id of the part the junction follows. */
  pins: Record<string, string>
  onPin: (partId: string, overhang: string | null) => void
  /** Whether a Type IIS overhang can be chosen at all (not for a Gibson plan). */
  overhangsChoosable: boolean
  /** The method of the window: which ways to make a part apply to a part (annealed oligos are planned with Type IIS only). The window's own default, Type IIS, where none is given. */
  chemistry?: Chemistry
  /** One pot: the enzymes in the tube, the enzyme the user fixed for a junction (by the id of the part it follows), and how to fix or release one. Left out: the junction shows its enzyme only. */
  onePot?: { enzymes: string[]; pins: Record<string, string>; onPin: (partId: string, enzyme: string | null) => void }
  /** The limits and rules the planners work with (the settings of the window), for the lengths up to which a part is carried, annealed or made by overlap extension; the defaults where none are given. */
  rules?: CloningRules
  /** "Open in source construct" of a part that was taken from a construct: the window of the source, with the part selected. Left out: the card has no such button. */
  onOpenSource?: (part: AssemblyPart) => void
}

export default function PartsColumn({ parts, plan, pins, onPin, overhangsChoosable, chemistry = 'typeIIS', onePot, rules, onOpenSource }: PartsColumnProps) {
  const confirm = useConfirm()
  const junctions = junctionsByPart(plan)
  const carried = carriedHosts(plan)
  const [pickedKey, setPickedKey] = useState<string | null>(null)
  const [hoverKey, setHoverKey] = useState<string | null>(null)
  const [previewKey, setPreviewKey] = useState<string | null>(null)
  useEffect(() => {
    const t = setTimeout(() => setPreviewKey(hoverKey), HOVER_INTENT_MS)
    return () => clearTimeout(t)
  }, [hoverKey])

  // the ring takes the width of the column
  const stageRef = useRef<HTMLDivElement>(null)
  const [width, setWidth] = useState(0)
  const hasParts = parts.length > 0
  useEffect(() => {
    const el = stageRef.current
    if (!el || typeof ResizeObserver === 'undefined') return
    const watch = new ResizeObserver((entries) => setWidth(entries[0].contentRect.width))
    watch.observe(el)
    return () => watch.disconnect()
  }, [hasParts])
  const size = width > 0 ? Math.max(MIN_SIZE, Math.min(MAX_SIZE, Math.floor(width) - 8 - 2 * RING_LABEL_ROOM)) : MAX_SIZE

  const removePart = async (p: AssemblyPart) => {
    const ok = await confirm({ title: 'Remove part', message: `Remove ${p.name} from the parts?`, confirmLabel: 'Remove', danger: true })
    if (ok) removeAssemblyPart(p.id)
  }
  const clearAll = async () => {
    const ok = await confirm({ title: 'Clear parts', message: `Remove all ${parts.length} parts?`, confirmLabel: 'Clear', danger: true })
    if (ok) clearAssemblyParts()
  }

  const model = partsRingOf(
    parts.map((p) => ({ id: p.id, name: p.name, bp: p.sequence.length, reversed: p.reversed })),
    (i) => junctions.get(i),
    new Set(carried.keys()),
    (i) => pins[parts[i].id],
    (i) => onePot?.pins[parts[i].id],
  )
  // what a key stands for now: a part of the list, or a seam that still has a junction or a choice; the first part where the picked one is gone
  const exists = (key: string | null): key is string => !!key && (model.arcs.some((a) => partKey(a.id) === key) || model.seams.some((s) => s.kind !== 'none' && seamKey(s.afterId) === key))
  const picked = exists(pickedKey) ? pickedKey : parts.length ? partKey(parts[0].id) : null
  const shown = exists(previewKey) ? previewKey : picked
  // the junction the card shows (a seam, picked or pointed at): the plan marks its row and a line joins its field on the ring to the field in front of it in the plan (shownJunction.ts)
  const shownSeam = shown?.startsWith('seam:') ? parts.findIndex((p) => seamKey(p.id) === shown) : -1
  useEffect(() => {
    setShownJunction(shownSeam >= 0 ? shownSeam : null)
  }, [shownSeam])
  useEffect(() => () => setShownJunction(null), [])
  // a pick (not a mere pointing) of a seam also brings the row of its junction into view in the plan
  const pick = (key: string) => {
    setPickedKey(key)
    if (key.startsWith('seam:')) {
      const i = parts.findIndex((p) => seamKey(p.id) === key)
      if (i >= 0) revealJunction(i)
    }
  }

  return (
    <div data-parts-column="" style={{ display: 'flex', flexDirection: 'column', gap: 8, minHeight: 0, overflow: 'auto' }}>
      {/* the heading with the total and "Clear" stays in view while the column scrolls under it (30.11.2026) */}
      <div style={{ display: 'flex', alignItems: 'baseline', gap: 8, ...toolStickyBar() }}>
        <span style={{ fontWeight: 600 }}>Parts</span>
        <span style={toolMuted}>{parts.length ? `${formatNumber(parts.reduce((s, p) => s + p.sequence.length, 0))} bp in a circle` : ''}</span>
        <span style={{ flex: 1 }} />
        {parts.length > 0 && (
          <button type="button" className={iconButton} onClick={() => void clearAll()}>
            Clear
          </button>
        )}
      </div>

      {parts.length === 0 && <NoPartsYet />}

      {parts.length > 0 && (
        <div ref={stageRef} style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 10 }}>
          <PartsRing
            model={model}
            size={size}
            selectedKey={picked}
            hoverKey={hoverKey}
            onHover={setHoverKey}
            onSelect={pick}
            onMoveTo={moveAssemblyPartTo}
            onMoveBy={moveAssemblyPart}
            onDelete={(id) => {
              const p = parts.find((x) => x.id === id)
              if (p) void removePart(p)
            }}
          />
          <div style={{ width: '100%', minHeight: CARD_MIN_HEIGHT }}>
            {shown?.startsWith('part:') &&
              (() => {
                const i = parts.findIndex((p) => partKey(p.id) === shown)
                return i < 0 ? null : (
                  <PartCard
                    part={parts[i]}
                    index={i}
                    count={parts.length}
                    host={carried.get(parts[i].id)}
                    chemistry={chemistry}
                    rules={rules}
                    selected={shown === picked}
                    onRemove={() => void removePart(parts[i])}
                    onOpenSource={onOpenSource && parts[i].template ? () => onOpenSource(parts[i]) : undefined}
                  />
                )
              })()}
            {shown?.startsWith('seam:') &&
              (() => {
                const i = parts.findIndex((p) => seamKey(p.id) === shown)
                return i < 0 ? null : (
                  <JunctionCard
                    junction={junctions.get(i)}
                    left={parts[i].name}
                    right={parts[(i + 1) % parts.length].name}
                    pin={pins[parts[i].id]}
                    choosable={overhangsChoosable}
                    onPin={(seq) => onPin(parts[i].id, seq)}
                    onePot={onePot ? { enzymes: onePot.enzymes, pin: onePot.pins[parts[i].id], onPin: (name) => onePot.onPin(parts[i].id, name) } : undefined}
                  />
                )
              })()}
          </div>
        </div>
      )}
    </div>
  )
}

const cardStyle = (selected: boolean): CSSProperties => ({
  boxSizing: 'border-box',
  width: '100%',
  minHeight: CARD_MIN_HEIGHT,
  background: '#161a21',
  border: `1px solid ${selected ? 'rgba(255,255,255,0.32)' : 'rgba(255,255,255,0.14)'}`,
  borderRadius: 6,
  padding: '10px 12px',
  display: 'flex',
  flexDirection: 'column',
  gap: 7,
  fontSize: 13,
  color: CHROME_TEXT,
})

/** The card of a part: what the row of the list carried. `selected` is false while the card only shows the part under the pointer. */
export function PartCard({ part, index, count, host, chemistry, rules, selected = true, onRemove, onOpenSource }: { part: AssemblyPart; index: number; count: number; host: string[] | undefined; chemistry: Chemistry; rules?: CloningRules; selected?: boolean; onRemove: () => void; onOpenSource?: () => void }) {
  return (
    <div role="group" aria-label={`Part ${index + 1}: ${part.name}`} style={cardStyle(selected)}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
        <span style={{ ...toolMuted, minWidth: 14, textAlign: 'right' }}>{index + 1}</span>
        <input
          key={part.name}
          className="bp3-input bp3-small field-bare"
          aria-label={`Name of part ${index + 1}`}
          title={part.name}
          style={{ flex: 1, minWidth: 0, fontWeight: 600, textOverflow: 'ellipsis' }}
          defaultValue={part.name}
          onBlur={(e) => {
            const v = e.target.value.trim()
            if (v && v !== part.name) renameAssemblyPart(part.id, v)
            else e.target.value = part.name
          }}
          onKeyDown={(e) => {
            if (e.key === 'Enter') (e.target as HTMLInputElement).blur()
          }}
        />
      </div>
      <div style={{ display: 'flex', alignItems: 'center', gap: 8, minWidth: 0 }}>
        <div style={{ ...toolMuted, fontSize: 12, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', flex: 1, minWidth: 0 }} title={part.source}>
          {part.source}
        </div>
        {onOpenSource && (
          <button type="button" className={opensAMap('bp3-button bp3-small')} aria-label={`Open ${part.name} in its source construct`} title="Open the construct this part was taken from, with the part selected" onClick={onOpenSource}>
            Open in source construct
          </button>
        )}
      </div>
      {host && <div style={{ color: '#7fb4ec', fontSize: 12 }}>{host.length > 1 ? `carried in the primers of ${host.join(' and ')}` : `carried in the primer of ${host[0]}`}</div>}
      <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
        <span style={{ fontVariantNumeric: 'tabular-nums' }}>{formatNumber(part.sequence.length)} bp</span>
        <button
          type="button"
          className={iconButton}
          aria-label={`Reverse complement ${part.name}`}
          title={part.reversed ? 'Reverse strand of the source (click to turn back)' : 'Forward strand of the source (click to reverse complement)'}
          style={{ fontWeight: 700, color: part.reversed ? CHOSEN : undefined }}
          onClick={() => reverseAssemblyPart(part.id)}
        >
          {part.reversed ? '←' : '→'}
        </button>
        {/* the same switch as the block of a design and the part of Golden Gate: whether the finished construct gets a feature named after this part (issue #219); a part that came from a block that was switched off shows it off */}
        <label title={ANNOTATE_PART_TOOLTIP_CUSTOM_CLONING} style={{ ...toolMuted, fontSize: 12 }}>
          <AnnotateSwitch thing="part" checked={!part.unmarked} onChange={(on) => setAssemblyPartUnmarked(part.id, !on)} />
        </label>
      </div>
      <MadeByChoice partName={part.name} length={part.sequence.length} chemistry={chemistry} current={part.madeBy} onChoose={(way) => setAssemblyPartMadeBy(part.id, way)} rules={rules} style={{ padding: '2px 0' }} />
      <div style={{ display: 'flex', alignItems: 'center', gap: 6, marginTop: 'auto' }}>
        <button type="button" className="bp3-button bp3-small" aria-label={`Move ${part.name} earlier`} disabled={index === 0} onClick={() => moveAssemblyPart(part.id, -1)}>
          ◀ Earlier
        </button>
        <button type="button" className="bp3-button bp3-small" aria-label={`Move ${part.name} later`} disabled={index === count - 1} onClick={() => moveAssemblyPart(part.id, 1)}>
          Later ▶
        </button>
        <span style={{ flex: 1 }} />
        <button type="button" className="bp3-button bp3-small" aria-label={`Remove ${part.name}`} onClick={onRemove}>
          Remove
        </button>
      </div>
    </div>
  )
}

/** The card of the junction after a part: the parts it joins and the controls of the junction. */
export function JunctionCard({ junction, left, right, pin, choosable, onPin, onePot }: { junction: Junction | undefined; left: string; right: string; pin: string | undefined; choosable: boolean; onPin: (overhang: string | null) => void; onePot?: { enzymes: string[]; pin: string | undefined; onPin: (enzyme: string | null) => void } }) {
  return (
    <div role="group" aria-label={`Junction: ${left} | ${right}`} style={cardStyle(true)}>
      <strong style={{ overflowWrap: 'anywhere' }}>
        {left} | {right}
      </strong>
      {junction?.where && <div style={{ ...toolMuted, fontSize: 12 }}>{junction.where}</div>}
      <JunctionControls junction={junction} pin={pin} choosable={choosable} onPin={onPin} onePot={onePot} />
    </div>
  )
}

/**
 * The controls of a junction: the overhang the plan chose, which can be replaced by any other overhang a window at this junction can read (a list of what is possible, never free text), or the overlap the plan made.
 * A chosen overhang is marked and can be released; in one pot the enzyme is the same kind of choice.
 */
export function JunctionControls({ junction, pin, choosable, onPin, onePot }: { junction: Junction | undefined; pin: string | undefined; choosable: boolean; onPin: (overhang: string | null) => void; onePot?: { enzymes: string[]; pin: string | undefined; onPin: (enzyme: string | null) => void } }) {
  const shown = pin ?? junction?.sequence ?? ''
  const options = junction?.kind === 'overhang' ? (junction.alternatives ?? []) : []
  return (
    <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap', color: CHROME_MUTED, fontSize: 12 }} title={junction?.where}>
      {choosable && options.length > 1 ? (
        <select className="bp3-input bp3-small" aria-label="Overhang at this junction" title={pin ? 'Chosen overhang' : 'Overhang chosen by the plan; another one can be chosen'} value={shown} style={{ ...mono, width: 76, borderColor: pin ? CHOSEN : undefined }} onChange={(e) => onPin(e.target.value)}>
          {options.map((o) => (
            <option key={o} value={o}>
              {o}
            </option>
          ))}
        </select>
      ) : (
        <span style={{ ...mono, color: pin ? CHOSEN : undefined }}>{junction?.kind === 'overlap' ? `${junction.sequence.length} nt` : shown}</span>
      )}
      {junction && junction.kind === 'overhang' && onePot ? (
        <select
          className="bp3-input bp3-small"
          aria-label="Enzyme that cuts this junction"
          title={onePot.pin ? 'Chosen enzyme' : 'Enzyme chosen by the plan; another one can be chosen'}
          value={onePot.pin ?? junction.enzyme ?? ''}
          style={{ borderColor: onePot.pin ? CHOSEN : undefined }}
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
  )
}
