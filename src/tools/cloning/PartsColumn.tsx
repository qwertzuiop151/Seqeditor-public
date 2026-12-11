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
import type { AssemblyPart } from './assemblyParts'
import { useAssemblyList } from './useAssemblyList'
import { carriedHosts, junctionsByPart } from './cloningViewModel'
import type { CloningPlan, CloningRules, Junction } from './cloningTypes'
import { opensAMap } from '../../ui/opensAMap'
import MadeByChoice from './MadeByChoice'
import { partsRingOf } from './partsRingModel'
import PartsRing, { RING_LABEL_ROOM, partKey, seamKey } from './PartsRing'
import { revealJunction, setShownJunction } from './shownJunction'
import OverlapSideSwitch from './OverlapSideSwitch'
import PartLabelButton from './PartLabelButton'
import { labelledPartsOf, labelledWhere, partLabel, type LabelledPart } from './partLabels'
import { usePickRequest } from './pickRequest'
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
  /** Gibson: the amplicon the user chose to carry the overlap of a junction ('left' or 'right'), by the id of the part the junction follows, and how to choose or release one. */
  overlapPins?: Record<string, string>
  onOverlapSide?: (partId: string, side: 'left' | 'right' | null) => void
  /** Whether the side of an overlap can be chosen at all (a Gibson plan only). */
  overlapChoosable?: boolean
  /** Before the first press (the window is no family yet): "Add family member", beside "Clear". Left out in a family, whose strip has the button. */
  onAddFamilyMember?: () => void
}

export default function PartsColumn({ parts, plan, pins, onPin, overhangsChoosable, chemistry = 'typeIIS', onePot, rules, onOpenSource, overlapPins, onOverlapSide, overlapChoosable, onAddFamilyMember }: PartsColumnProps) {
  const confirm = useConfirm()
  const list = useAssemblyList()
  const junctions = junctionsByPart(plan)
  const carried = carriedHosts(plan)
  const labelled = labelledPartsOf(parts, new Set(carried.keys()))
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
    if (ok) list.remove(p.id)
  }
  const clearAll = async () => {
    const ok = await confirm({ title: 'Clear parts', message: `Remove all ${parts.length} parts?`, confirmLabel: 'Clear', danger: true })
    if (ok) list.clear()
  }

  const model = partsRingOf(
    parts.map((p) => ({ id: p.id, name: p.name, bp: p.sequence.length, reversed: p.reversed, madeBy: p.madeBy })),
    (i) => junctions.get(i),
    new Set(carried.keys()),
    (i) => pins[parts[i].id],
    (i) => onePot?.pins[parts[i].id],
    (i) => overlapPins?.[parts[i].id],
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
  // a click on the label of a part anywhere in the window (PCR 2 in the title of a junction row, in the section Steps) picks that part here: its card, the detail window, holds the full name. A request from before this
  // window opened is not answered, and one for a part of another window is left to that window.
  const request = usePickRequest()
  const seenRequest = useRef(request?.seq ?? 0)
  useEffect(() => {
    if (!request || request.seq === seenRequest.current) return
    seenRequest.current = request.seq
    if (parts.some((p) => p.id === request.partId)) setPickedKey(partKey(request.partId))
  }, [request, parts])
  // a pick (not a mere pointing) of a seam also brings the row of its junction into view in the plan
  const pick = (key: string) => {
    setPickedKey(key)
    if (key.startsWith('seam:')) {
      const i = parts.findIndex((p) => seamKey(p.id) === key)
      if (i >= 0) revealJunction(i)
    }
  }

  return (
    <div data-parts-column="" data-tour="custom-parts" style={{ display: 'flex', flexDirection: 'column', gap: 8, minHeight: 0, overflow: 'auto' }}>
      {/* the heading with the total and "Clear" stays in view while the column scrolls under it (30.11.2026) */}
      <div style={{ display: 'flex', alignItems: 'baseline', gap: 8, ...toolStickyBar() }}>
        <span style={{ fontWeight: 600 }}>Parts</span>
        <span style={toolMuted}>{parts.length ? `${formatNumber(parts.reduce((s, p) => s + p.sequence.length, 0))} bp in a circle` : ''}</span>
        <span style={{ flex: 1 }} />
        {onAddFamilyMember && parts.length > 1 && (
          <button type="button" className={iconButton} title="Keeps this construct as a member and continues with a copy of it" onClick={onAddFamilyMember}>
            Add family member
          </button>
        )}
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
            onMoveTo={(id, to) => list.moveTo(id, to)}
            onMoveBy={(id, delta) => list.move(id, delta)}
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
                    leftLabel={partLabel(i, { madeBy: parts[i].madeBy, carried: carried.has(parts[i].id) })}
                    rightLabel={partLabel((i + 1) % parts.length, { madeBy: parts[(i + 1) % parts.length].madeBy, carried: carried.has(parts[(i + 1) % parts.length].id) })}
                    onPickPart={(side) => pick(partKey(parts[side === 'left' ? i : (i + 1) % parts.length].id))}
                    names={labelled}
                    pin={pins[parts[i].id]}
                    choosable={overhangsChoosable}
                    onPin={(seq) => onPin(parts[i].id, seq)}
                    onePot={onePot ? { enzymes: onePot.enzymes, pin: onePot.pins[parts[i].id], onPin: (name) => onePot.onPin(parts[i].id, name) } : undefined}
                    overlap={overlapChoosable && onOverlapSide ? { chosen: overlapPins?.[parts[i].id] === 'left' || overlapPins?.[parts[i].id] === 'right' ? (overlapPins[parts[i].id] as 'left' | 'right') : undefined, onChoose: (side) => onOverlapSide(parts[i].id, side) } : undefined}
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
  const list = useAssemblyList()
  return (
    <div role="group" aria-label={`Part ${index + 1}: ${part.name}`} style={cardStyle(selected)}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
        <span style={{ ...toolMuted, minWidth: 14, textAlign: 'right', whiteSpace: 'nowrap' }}>{partLabel(index, { madeBy: part.madeBy, carried: !!host })}</span>
        <input
          key={part.name}
          className="bp3-input bp3-small"
          aria-label={`Name of part ${index + 1}`}
          title={part.name}
          style={{ flex: 1, minWidth: 0, fontWeight: 600, textOverflow: 'ellipsis' }}
          defaultValue={part.name}
          onBlur={(e) => {
            const v = e.target.value.trim()
            if (v && v !== part.name) list.rename(part.id, v)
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
          onClick={() => list.reverse(part.id)}
        >
          {part.reversed ? '←' : '→'}
        </button>
        {/* the same switch as the block of a design and the part of Golden Gate: whether the finished construct gets a feature named after this part (issue #219); a part that came from a block that was switched off shows it off */}
        <label title={ANNOTATE_PART_TOOLTIP_CUSTOM_CLONING} style={{ ...toolMuted, fontSize: 12 }}>
          <AnnotateSwitch thing="part" checked={!part.unmarked} onChange={(on) => list.setUnmarked(part.id, !on)} />
        </label>
      </div>
      <MadeByChoice partName={part.name} length={part.sequence.length} chemistry={chemistry} current={part.madeBy} onChoose={(way) => list.setMadeBy(part.id, way)} rules={rules} style={{ padding: '2px 0' }} />
      <div style={{ display: 'flex', alignItems: 'center', gap: 6, marginTop: 'auto', flexWrap: 'wrap' }}>
        <button type="button" className="bp3-button bp3-small" aria-label={`Move ${part.name} earlier`} disabled={index === 0} title={index === 0 ? 'Already the first part' : undefined} onClick={() => list.move(part.id, -1)}>
          ◀ Earlier
        </button>
        <button type="button" className="bp3-button bp3-small" aria-label={`Move ${part.name} later`} disabled={index === count - 1} title={index === count - 1 ? 'Already the last part' : undefined} onClick={() => list.move(part.id, 1)}>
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

/**
 * The card of the junction after a part: the two parts it joins, told by their labels (PCR 1 | PCR 2; a click picks that part, its card holds the full name) and the controls of the junction. The group keeps the
 * names in its accessible name.
 */
export function JunctionCard({ junction, left, right, leftLabel = left, rightLabel = right, onPickPart = () => undefined, names = [], pin, choosable, onPin, onePot, overlap }: { junction: Junction | undefined; left: string; right: string; leftLabel?: string; rightLabel?: string; onPickPart?: (side: 'left' | 'right') => void; names?: readonly LabelledPart[]; pin: string | undefined; choosable: boolean; onPin: (overhang: string | null) => void; onePot?: { enzymes: string[]; pin: string | undefined; onPin: (enzyme: string | null) => void }; overlap?: { chosen: 'left' | 'right' | undefined; onChoose: (side: 'left' | 'right' | null) => void } }) {
  return (
    <div role="group" aria-label={`Junction: ${left} | ${right}`} style={cardStyle(true)}>
      <strong style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
        <PartLabelButton label={leftLabel} name={left} onPick={() => onPickPart('left')} />
        <span style={{ opacity: 0.6 }}>|</span>
        <PartLabelButton label={rightLabel} name={right} onPick={() => onPickPart('right')} />
      </strong>
      {junction?.where && <div style={{ ...toolMuted, fontSize: 12 }}>{labelledWhere(junction, names)}</div>}
      <JunctionControls junction={junction} pin={pin} choosable={choosable} onPin={onPin} onePot={onePot} overlap={overlap ? { ...overlap, leftLabel, rightLabel } : undefined} />
    </div>
  )
}

/**
 * The controls of a junction: the overhang the plan chose, which can be replaced by any other overhang a window at this junction can read (a list of what is possible, never free text), or the overlap the plan made.
 * A chosen overhang is marked and can be released; in one pot the enzyme is the same kind of choice.
 */
export function JunctionControls({ junction, pin, choosable, onPin, onePot, overlap }: { junction: Junction | undefined; pin: string | undefined; choosable: boolean; onPin: (overhang: string | null) => void; onePot?: { enzymes: string[]; pin: string | undefined; onPin: (enzyme: string | null) => void }; overlap?: { chosen: 'left' | 'right' | undefined; onChoose: (side: 'left' | 'right' | null) => void; leftLabel: string; rightLabel: string } }) {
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
      {overlap && junction?.kind === 'overlap' && <OverlapSideSwitch junction={junction} leftLabel={overlap.leftLabel} rightLabel={overlap.rightLabel} chosen={overlap.chosen} onChoose={overlap.onChoose} />}
      {overlap && !junction && overlap.chosen && <OverlapSideSwitch junction={{ overlapOn: overlap.chosen }} leftLabel={overlap.leftLabel} rightLabel={overlap.rightLabel} chosen={overlap.chosen} onChoose={overlap.onChoose} />}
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
