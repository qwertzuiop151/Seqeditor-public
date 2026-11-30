// FB-24 — the "New enzyme" popup: define a custom restriction enzyme by drawing where
// it cuts, instead of typing offset numbers. Enter a name + recognition site, then drag
// two arrows (one per strand) to place the cuts; a live readout shows the resulting
// overhang. The two distance fields under the drawing were removed in the module review
// (2026-10-11: the numbers below go, and only dragging the
// arrows remains); the arrows instead LOOK draggable (a handle on a visible
// track) and move with the arrow keys when focused. Type IIS appends an N-spacer and the arrows move
// in it (the enzyme cuts downstream of the site). All geometry lives in the pure
// enzymeCutModel; this file is just the view + drag handling.
import { useEffect, useRef, useState, type CSSProperties } from 'react'
import { useDragGesture } from '../util/useDragGesture'
import Overlay from '../workspace/Overlay'
import { isValidSite, complementSite } from './bpsToRegex'
import {
  displayLength,
  clampGap,
  defaultGaps,
  gapsToOffsets,
  overhang,
  type CutGaps,
} from './enzymeCutModel'

export interface NewEnzymeSpec {
  name: string
  site: string
  topSnipOffset: number
  bottomSnipOffset: number
  isType2S: boolean
}

const CELL_W = 26 // px per base cell
const CELL_H = 30
const RULER_H = 22 // arrow strip above/below the strands (tall enough for the drag handle)
const MID_Y = RULER_H + CELL_H // y of the line between the two strands
const CUT_COLOR = '#E5B25D' // one colour for the whole cut (arrows + staircase)

export default function NewEnzymeDialog({
  onClose,
  onAdd,
}: {
  onClose: () => void
  onAdd: (spec: NewEnzymeSpec) => void
}) {
  const beginArrowDrag = useDragGesture()
  const [name, setName] = useState('')
  const [site, setSite] = useState('')
  const [isType2S, setIsType2S] = useState(false)
  const [gaps, setGaps] = useState<CutGaps>({ top: 0, bottom: 0 })
  const trackRef = useRef<HTMLDivElement>(null)

  const validSite = isValidSite(site)
  const siteLen = validSite ? site.length : 0
  const canAdd = name.trim().length > 0 && validSite

  // Re-seed the arrows whenever the geometry changes (site length or Type IIS toggle),
  // so they always start in a sensible, in-range spot.
  useEffect(() => {
    setGaps(defaultGaps(siteLen, isType2S))
  }, [siteLen, isType2S])

  // Esc + backdrop-dismiss are handled by <Overlay>.

  const gapFromClientX = (clientX: number): number => {
    const rect = trackRef.current?.getBoundingClientRect()
    if (!rect) return 0
    return clampGap((clientX - rect.left) / CELL_W, siteLen, isType2S)
  }

  // Drag (or click) an arrow along its strand. One handler serves both strands.
  const startDrag = (strand: 'top' | 'bottom') => (e: React.MouseEvent) => {
    if (!validSite) return
    e.preventDefault()
    const set = (clientX: number) => setGaps((g) => ({ ...g, [strand]: gapFromClientX(clientX) }))
    set(e.clientX)
    // Absolute pointer x maps to a cut position, so the raw event is what matters here too.
    beginArrowDrag(e, { onMove: (_dx, _dy, ev) => set(ev.clientX) })
  }

  // Keyboard path for the same move: Left/Right step the focused arrow by one base.
  const nudge = (strand: 'top' | 'bottom', by: number) =>
    setGaps((g) => ({ ...g, [strand]: clampGap(g[strand] + by, siteLen, isType2S) }))

  const cells = displayLength(siteLen, isType2S)
  const topStrand = (site.toUpperCase() + 'N'.repeat(Math.max(0, cells - siteLen))).slice(0, cells)
  const bottomStrand = (complementSite(site).toUpperCase() + 'N'.repeat(Math.max(0, cells - siteLen))).slice(0, cells)
  const oh = overhang(gaps)

  const submit = () => {
    if (!canAdd) return
    const { topSnipOffset, bottomSnipOffset } = gapsToOffsets(gaps)
    onAdd({ name: name.trim(), site: site.trim(), topSnipOffset, bottomSnipOffset, isType2S })
  }

  return (
    <Overlay onDismiss={onClose}>
      <div style={dialog} className="bp3-dark" role="dialog" aria-label="New enzyme">
        <div style={header}>
          <h3 style={{ margin: 0, fontSize: 16 }}>New enzyme</h3>
          <button type="button" className="bp3-button bp3-minimal bp3-icon-cross" aria-label="Close" onClick={onClose} />
        </div>

        {/* 1 — identity */}
        <div style={row}>
          <input
            className="bp3-input"
            placeholder="Name (e.g. EcoRI)"
            value={name}
            onChange={(e) => setName(e.target.value)}
            style={{ flex: '0 0 160px' }}
            autoFocus
          />
          <input
            className="bp3-input"
            placeholder="Recognition site (e.g. GAATTC)"
            value={site}
            onChange={(e) => setSite(e.target.value)}
            style={{ flex: 1, fontFamily: 'monospace', letterSpacing: 1 }}
          />
          <label style={chip}>
            <input type="checkbox" checked={isType2S} onChange={(e) => setIsType2S(e.target.checked)} /> Type IIS
          </label>
        </div>

        {/* 2 — the interactive double strand */}
        {validSite ? (
          <div style={{ overflowX: 'auto', padding: '4px 30px' }}>
            <div ref={trackRef} style={{ position: 'relative', width: cells * CELL_W, margin: '0 auto', userSelect: 'none' }}>
              {/* top cut ruler (click/drag to move the top arrow) */}
              <Ruler onMouseDown={startDrag('top')} onNudge={(by) => nudge('top', by)} gap={gaps.top} label="▼" strand="top" />
              <StrandRow seq={topStrand} siteLen={siteLen} five="5'" three="3'" />
              <StrandRow seq={bottomStrand} siteLen={siteLen} five="3'" three="5'" />
              <Ruler onMouseDown={startDrag('bottom')} onNudge={(by) => nudge('bottom', by)} gap={gaps.bottom} label="▲" strand="bottom" />
              {/* the classic staggered cut: top vertical (upper half) + middle horizontal
                  over the overhang + bottom vertical (lower half) */}
              <CutPath top={gaps.top} bottom={gaps.bottom} color={CUT_COLOR} />
            </div>
          </div>
        ) : (
          <div style={{ opacity: 0.6, fontSize: 13, padding: '14px 4px' }}>
            Enter a recognition site (IUPAC codes).
          </div>
        )}

        {/* 3 — the result of where the arrows stand */}
        {validSite && (
          <div style={readout}>
            <span style={{ opacity: 0.6 }}>Result</span>
            <strong>{oh.kind === 'blunt' ? 'Blunt ends' : `${oh.length} nt ${oh.kind} overhang`}</strong>
          </div>
        )}

        <div style={footer}>
          <button type="button" className="bp3-button bp3-minimal" onClick={onClose}>
            Cancel
          </button>
          {/* UI prototype F14 / R61: the dialog's one next step is blue like every other (#50, #61), not green. */}
          <button type="button" className={canAdd ? 'bp3-button bp3-intent-primary' : 'bp3-button'} onClick={submit} disabled={!canAdd}>
            Add enzyme
          </button>
        </div>
      </div>
    </Overlay>
  )
}

// A strand of base cells; the recognition-site cells are highlighted, spacer N's dimmed.
// The 5'/3' labels are positioned OUTSIDE the flow (right:100% / left:100%) so the base
// cells start exactly at the track's left edge — otherwise the arrows/cut-lines (placed
// at gap×cellWidth from that edge) would not line up with the bases.
function StrandRow({ seq, siteLen, five, three }: { seq: string; siteLen: number; five: string; three: string }) {
  return (
    <div style={{ display: 'flex', alignItems: 'center', position: 'relative', width: seq.length * CELL_W }}>
      <span style={{ ...endLabel, position: 'absolute', right: '100%' }}>{five}</span>
      {seq.split('').map((ch, i) => (
        <span
          key={i}
          style={{
            width: CELL_W,
            height: CELL_H,
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            fontFamily: 'monospace',
            fontSize: 15,
            color: i < siteLen ? '#e8ecf2' : 'rgba(255,255,255,0.4)',
            background: i < siteLen ? 'rgba(127,178,229,0.14)' : 'transparent',
          }}
        >
          {ch}
        </span>
      ))}
      <span style={{ ...endLabel, position: 'absolute', left: '100%' }}>{three}</span>
    </div>
  )
}

// The draggable strip carrying an arrow at the current gap. The arrow sits in a HANDLE on a
// visible track, so it reads as something to slide (module review 2026-10-11: a new user
// cannot tell that the arrows can be dragged by hand). Side chevrons (◀ ▶) were
// tried and removed the same hour as unnecessary: the handle already reads as draggable.
function Ruler({
  onMouseDown,
  onNudge,
  gap,
  label,
  strand,
}: {
  onMouseDown: (e: React.MouseEvent) => void
  onNudge: (by: number) => void
  gap: number
  label: string
  strand: 'top' | 'bottom'
}) {
  const [hover, setHover] = useState(false)
  return (
    <div
      onMouseDown={onMouseDown}
      onMouseEnter={() => setHover(true)}
      onMouseLeave={() => setHover(false)}
      title="Drag the arrow to set the cut position"
      style={{ position: 'relative', height: RULER_H, cursor: 'ew-resize' }}
    >
      {/* the track the handle slides on */}
      <div style={{ position: 'absolute', left: 0, right: 0, top: RULER_H / 2, height: 0, borderTop: `1px dashed ${hover ? CUT_COLOR : 'rgba(229,178,93,0.35)'}`, pointerEvents: 'none' }} />
      <span
        role="slider"
        tabIndex={0}
        aria-label={`${strand === 'top' ? 'Top' : 'Bottom'} strand cut position`}
        aria-valuenow={gap}
        onKeyDown={(e) => {
          if (e.key === 'ArrowLeft') { e.preventDefault(); onNudge(-1) }
          if (e.key === 'ArrowRight') { e.preventDefault(); onNudge(1) }
        }}
        style={{
          position: 'absolute',
          left: gap * CELL_W,
          top: 1,
          transform: 'translateX(-50%)',
          display: 'inline-flex',
          alignItems: 'center',
          height: RULER_H - 2,
          padding: '0 6px',
          borderRadius: 9,
          border: `1px solid ${CUT_COLOR}`,
          background: hover ? 'rgba(229,178,93,0.32)' : 'rgba(229,178,93,0.16)',
          color: CUT_COLOR,
          fontSize: 12,
          lineHeight: 1,
          cursor: 'grab',
          outline: 'none',
        }}
      >
        {label}
      </span>
    </div>
  )
}

// The classic staggered restriction cut: the top strand's cut is a vertical in the UPPER
// half only, the bottom strand's a vertical in the LOWER half only, joined by a horizontal
// line through the middle spanning the overhang bases. Coincident cuts → the two verticals
// align and the horizontal has zero length (a straight blunt cut).
function CutPath({ top, bottom, color }: { top: number; bottom: number; color: string }) {
  const xTop = top * CELL_W
  const xBot = bottom * CELL_W
  const left = Math.min(xTop, xBot)
  const width = Math.abs(xBot - xTop)
  const seg: CSSProperties = { position: 'absolute', background: color, pointerEvents: 'none' }
  return (
    <>
      {/* top strand cut — upper half */}
      <div style={{ ...seg, left: xTop, top: RULER_H, height: CELL_H, width: 2, marginLeft: -1 }} />
      {/* middle connector over the overhang */}
      {width > 0 && <div style={{ ...seg, left, top: MID_Y - 1, width, height: 2 }} />}
      {/* bottom strand cut — lower half */}
      <div style={{ ...seg, left: xBot, top: MID_Y, height: CELL_H, width: 2, marginLeft: -1 }} />
    </>
  )
}

// ---- styles ----
const dialog: CSSProperties = {
  background: '#1c2128',
  color: '#e8ecf2',
  border: '1px solid rgba(255,255,255,0.12)',
  borderRadius: 8,
  padding: 16,
  width: 'min(680px, 92vw)',
  maxHeight: '90vh',
  overflowY: 'auto',
  boxShadow: '0 12px 40px rgba(0,0,0,0.5)',
}
const header: CSSProperties = { display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 12 }
const row: CSSProperties = { display: 'flex', gap: 8, alignItems: 'center', marginBottom: 12 }
const chip: CSSProperties = { display: 'flex', alignItems: 'center', gap: 5, fontSize: 13, whiteSpace: 'nowrap' }
const endLabel: CSSProperties = { fontFamily: 'monospace', fontSize: 11, opacity: 0.5, padding: '0 6px' }
const readout: CSSProperties = {
  display: 'flex',
  gap: 10,
  alignItems: 'baseline',
  fontSize: 13,
  marginTop: 12,
  padding: '10px 12px',
  background: '#12151a',
  borderRadius: 6,
}
const footer: CSSProperties = { display: 'flex', justifyContent: 'flex-end', gap: 8, marginTop: 16 }
