// The ring of the slots as the stage of the assembly in the Modular cloning window: a large ring, the parts the user chose as its segments, and beside the segment the pointer is on (or the one the user
// clicked) a small box with what the window knows of that part and the two things that can be done to it: write it as a feature named after its plasmid, and remove it. The box stays open while the pointer
// travels from the segment into it, so that its buttons can be reached; Escape or a click outside closes the one that was pinned by a click. An empty slot answers a click with the fragments that start at its
// overhang (the list on the left), and its box says so. A chosen part that cannot stand on the ring (no site, no overhang the system knows, a slot another part holds) is listed under the ring with a button
// that removes it, so that nothing the user chose is out of sight. This replaces the table of the assembly: the ring is the one view of it.
import { useEffect, useRef, useState, type CSSProperties } from 'react'
import { AnnotateSwitch, ANNOTATE_PART_TOOLTIP_GOLDEN_GATE } from '../../ui/AnnotateSwitch'
import { CHROME_MUTED, CHROME_TEXT } from '../../ui/chromeColors'
import { formatNumber } from '../../util/formatNumber'
import { useOutsideClose } from '../../workspace/useOutsideClose'
import type { AssemblyRow } from './assemblyRows'
import SlotRing, { segmentAnchor } from './SlotRing'
import type { RingSegment, SlotRingModel } from './slotRingModel'

/** A chosen part that is not a segment of the ring. */
export interface NotOnRing {
  id: string
  name: string
}

const BOX_WIDTH = 240
const MIN_SIZE = 280
const MAX_SIZE = 440
/** How long a box stays open after the pointer left the segment, so that the pointer can reach the box. */
const LEAVE_MS = 350

type Key = string
const keyOf = (s: RingSegment): Key => (s.kind === 'part' ? `part:${s.partId}` : `empty:${s.from}`)

export interface RingStageProps {
  model: SlotRingModel
  /** What the window knows of a part by its id: the overhangs it stands between, its length and, where the ring is closed, its position. */
  rowOf: (partId: string) => AssemblyRow | undefined
  /** The name the system gives an overhang. */
  label: (overhang: string) => string
  annotated: (partId: string) => boolean
  onAnnotate: (partId: string, on: boolean) => void
  onRemove: (partId: string) => void
  /** A click on an empty slot. */
  onEmptySlot: (segment: RingSegment) => void
  notOnRing: NotOnRing[]
}

const boxStyle: CSSProperties = {
  position: 'absolute',
  width: BOX_WIDTH,
  zIndex: 6,
  boxSizing: 'border-box',
  background: '#1b2029',
  border: '1px solid rgba(255,255,255,0.24)',
  borderRadius: 6,
  boxShadow: '0 8px 22px rgba(0,0,0,0.55)',
  padding: '10px 12px',
  display: 'flex',
  flexDirection: 'column',
  gap: 6,
}

/** The words of the box beside an empty slot: which slot it is, and what a click on it does. */
export function SlotBoxContent({ slot, firstSeam }: { slot: string; firstSeam: string }) {
  return (
    <>
      <strong style={{ color: CHROME_TEXT }}>{slot}</strong>
      <div style={{ color: CHROME_MUTED }}>No part yet. A click lists the fragments that start at {firstSeam}.</div>
    </>
  )
}

/** The box beside a part: its name, the overhangs it stands between, its length (and position where the ring is closed), the switch that writes it as a feature, and the button that removes it. */
export function PartBoxContent({
  name,
  slot,
  row,
  label,
  annotated,
  onAnnotate,
  onRemove,
}: {
  name: string
  slot: string
  row: AssemblyRow | undefined
  label: (overhang: string) => string
  annotated: boolean
  onAnnotate: (on: boolean) => void
  onRemove: () => void
}) {
  return (
    <>
      <strong style={{ color: CHROME_TEXT, overflowWrap: 'anywhere' }}>{name}</strong>
      <div style={{ color: CHROME_MUTED }}>{row?.left ? `${label(row.left)} to ${label(row.right)}${row.reversed ? ' (reversed)' : ''}` : slot}</div>
      {row?.length != null && (
        <div>
          {formatNumber(row.length)} bp
          {row.span ? <span style={{ color: CHROME_MUTED }}>{` · position ${row.span}`}</span> : null}
        </div>
      )}
      <label title={ANNOTATE_PART_TOOLTIP_GOLDEN_GATE} style={{ color: CHROME_MUTED, fontSize: 12 }}>
        <AnnotateSwitch thing="part" checked={annotated} onChange={onAnnotate} />
      </label>
      <button type="button" className="bp3-button bp3-small" style={{ alignSelf: 'flex-start' }} onClick={onRemove}>
        Remove
      </button>
    </>
  )
}

/** The chosen parts the ring does not show, each with the button that removes it. */
export function NotOnRingList({ parts, onRemove }: { parts: NotOnRing[]; onRemove: (partId: string) => void }) {
  if (parts.length === 0) return null
  return (
    <div
      style={{
        display: 'flex',
        flexWrap: 'wrap',
        alignItems: 'center',
        justifyContent: 'center',
        gap: 6,
      }}
    >
      <span style={{ color: CHROME_MUTED }}>Not on the ring:</span>
      {parts.map((p) => (
        <span
          key={p.id}
          style={{
            display: 'inline-flex',
            alignItems: 'center',
            gap: 2,
            border: '1px solid rgba(255,255,255,0.18)',
            borderRadius: 4,
            paddingLeft: 8,
          }}
        >
          {p.name}
          <button type="button" className="bp3-button bp3-minimal bp3-small" aria-label={`Remove ${p.name}`} title="Remove" onClick={() => onRemove(p.id)}>
            ×
          </button>
        </span>
      ))}
    </div>
  )
}

export default function RingStage({ model, rowOf, label, annotated, onAnnotate, onRemove, onEmptySlot, notOnRing }: RingStageProps) {
  const stageRef = useRef<HTMLDivElement>(null)
  const [width, setWidth] = useState(0)
  useEffect(() => {
    const el = stageRef.current
    if (!el || typeof ResizeObserver === 'undefined') return
    const watch = new ResizeObserver((entries) => setWidth(entries[0].contentRect.width))
    watch.observe(el)
    return () => watch.disconnect()
  }, [])
  // the ring takes the width the boxes on both of its sides leave: a box starts at most 0.485 of the size from the middle of the ring and is BOX_WIDTH wide
  const fits = (px: number) => Math.max(0.485 * px, 0.445 * px + 14) + BOX_WIDTH + 2 <= width / 2
  let size = MAX_SIZE
  if (width > 0) while (size > MIN_SIZE && !fits(size)) size -= 4

  const [hoverKey, setHoverKey] = useState<Key | null>(null)
  const [pinnedKey, setPinnedKey] = useState<Key | null>(null)
  const closeTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)
  useEffect(() => () => clearTimeout(closeTimer.current), [])
  const keep = () => clearTimeout(closeTimer.current)
  const open = (k: Key) => {
    keep()
    setHoverKey(k)
  }
  const leave = () => {
    keep()
    closeTimer.current = setTimeout(() => setHoverKey(null), LEAVE_MS)
  }
  const indexOf = (k: Key | null) => (k === null ? -1 : model.segments.findIndex((s) => keyOf(s) === k))
  const hoverIndex = indexOf(hoverKey)
  const pinnedIndex = indexOf(pinnedKey)
  // a part that was removed takes its pin with it
  useEffect(() => {
    if (pinnedKey !== null && pinnedIndex < 0) setPinnedKey(null)
  }, [pinnedKey, pinnedIndex])
  useOutsideClose(stageRef, pinnedKey !== null, () => setPinnedKey(null))
  useEffect(() => {
    if (pinnedKey === null) return
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setPinnedKey(null)
    }
    document.addEventListener('keydown', onKey)
    return () => document.removeEventListener('keydown', onKey)
  }, [pinnedKey])

  const shownIndex = hoverIndex >= 0 ? hoverIndex : pinnedIndex
  const shown = shownIndex >= 0 ? model.segments[shownIndex] : undefined
  const anchor = shown ? segmentAnchor(model, size, shownIndex) : undefined
  const seam = (j: number) => model.junctions[j].label
  const removeAndClose = (partId: string) => {
    keep()
    setHoverKey(null)
    setPinnedKey(null)
    onRemove(partId)
  }

  const box = (s: RingSegment, a: ReturnType<typeof segmentAnchor>) => {
    const top = Math.max(70, Math.min(size - 70, a.box.y))
    const side: CSSProperties = a.right ? { left: a.box.x } : { right: size - a.box.x }
    const slot = `${seam(s.from)} to ${seam(s.to)}`
    const row = s.kind === 'part' ? rowOf(s.partId) : undefined
    return (
      <>
        {/* the short line between the segment and its box */}
        <svg
          width={size}
          height={size}
          style={{
            position: 'absolute',
            left: 0,
            top: 0,
            overflow: 'visible',
            pointerEvents: 'none',
          }}
          aria-hidden="true"
        >
          <line x1={a.edge.x} y1={a.edge.y} x2={a.box.x} y2={top} stroke="rgba(255,255,255,0.5)" strokeWidth={1.2} />
        </svg>
        <div
          role="group"
          aria-label={s.kind === 'part' ? `Part ${s.name}` : `Slot ${slot}`}
          style={{ ...boxStyle, ...side, top, transform: 'translateY(-50%)' }}
          onMouseEnter={keep}
          onMouseLeave={leave}
          onFocus={keep}
          onBlur={leave}
        >
          {s.kind === 'part' ? (
            <PartBoxContent
              name={s.name}
              slot={slot}
              row={row}
              label={label}
              annotated={annotated(s.partId)}
              onAnnotate={(on) => onAnnotate(s.partId, on)}
              onRemove={() => removeAndClose(s.partId)}
            />
          ) : (
            <SlotBoxContent slot={slot} firstSeam={seam(s.from)} />
          )}
        </div>
      </>
    )
  }

  return (
    <div
      ref={stageRef}
      style={{
        display: 'flex',
        flexDirection: 'column',
        alignItems: 'center',
        gap: 10,
      }}
    >
      {model.slotCount >= 2 && (
        <div style={{ position: 'relative', width: size, height: size }}>
          <SlotRing
            model={model}
            size={size}
            hoverIndex={hoverIndex >= 0 ? hoverIndex : null}
            pinnedIndex={pinnedIndex >= 0 ? pinnedIndex : null}
            onHover={(i) => (i === null ? leave() : open(keyOf(model.segments[i])))}
            onSegment={(s) => {
              if (s.kind === 'empty') onEmptySlot(s)
              else setPinnedKey((k) => (k === keyOf(s) ? null : keyOf(s)))
            }}
            onSegmentDelete={(s) => s.kind === 'part' && removeAndClose(s.partId)}
          />
          {shown && anchor && box(shown, anchor)}
        </div>
      )}
      <NotOnRingList parts={notOnRing} onRemove={onRemove} />
    </div>
  )
}
