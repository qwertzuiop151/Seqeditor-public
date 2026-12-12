import React, { memo, useRef, useState, useCallback, useEffect, useLayoutEffect, useMemo } from 'react'
import { createPortal } from 'react-dom'
import type { AlignmentRow, Feature } from './types'
import { formatNumber } from '../../util/formatNumber'
import { useStore } from './alignmentStore'
import './tailwind-subset.css'
import AlignedChromatogram, { chromatogramWillRender } from './AlignedChromatogram'
import MiniMap, { MINIMAP_MIN_SVG_H } from './MiniMap'
import FeatureTooltip from './FeatureTooltip'
import { useOutsideClose } from '../../workspace/useOutsideClose'
import NumberInput from '../../ui/NumberInput'
import { CHROME_BG, CHROME_BORDER, CHROME_MUTED, CHROME_TEXT } from '../../ui/chromeColors'
import {
  detectDoublePeaks,
  formatDoublePeakLabel,
  loadDoublePeakSettings,
  saveDoublePeakSettings,
  MIN_DOUBLE_PEAK_THRESHOLD_PCT,
  MAX_DOUBLE_PEAK_THRESHOLD_PCT,
  type DoublePeakHit,
  type DoublePeakSettings,
} from './doublePeaks'
import {
  CHROM_H, CHROM_BG, COV_H, MINIMAP_DEFAULT_H, PANEL_BG,
  RULER_H, FEAT_LANE_H, FEAT_HEADER_H,
  rulerStep, rulerTicks, columnWindow, fmtPos,
  qLabel, readExtent, formatIdentityPercent, rulerTickX, columnsOfBases,
} from './alignment-utils'
import { exportFasta } from './exportAlignmentFasta'
import { packFeatures, packVisible, featColor, isPrimer } from './feature-utils'
import { countUnanimousDifferences, coverageByColumn } from './readAgreement'
import { COLOR_MATCH, COLOR_REF, ROW_FONT, ROW_H, rowFontMetrics } from './rowText'
import { nextZoomStep, scrollLeftAfterZoom, wheelZoom } from './zoomSteps'
import { useDragGesture } from '../../util/useDragGesture'
import {
  blockBetween,
  constructRange,
  isSameAlignSelection,
  selectedBaseCount,
  selectionForFeature,
  selectionText,
  type AlignSelection,
} from './alignSelection'
import type { AlignBasesSelection } from '../alignSelectionRegistry'
import { blastQueryAtNcbi } from '../../io/blastAtNcbi'

type SegmentOfRow = NonNullable<AlignmentRow['segments']>[number]
const NO_SEGMENTS: SegmentOfRow[] = []
/** A row's structural stretches (none for the reference). */
function segmentsOfRow(m: unknown): SegmentOfRow[] {
  return ((m as { segments?: SegmentOfRow[] }).segments) ?? NO_SEGMENTS
}

// ── Scroll performance (04.11.2026: dragging the Overview "not very fluid") ──────────────────
// The panel tracks the visible column window for its own virtualisation, so it re-renders while the
// view moves. Two things keep that cheap:
//  1. The window is QUANTISED to blocks of CHUNK columns (`recomputeView`), so it changes only when the
//     view crosses a block boundary, not on every scroll frame.
//  2. A row is drawn as memoised blocks (`RowChunk`): a block that stays in view keeps its props and
//     React skips it, so a move costs only the blocks that come into view. Everything that does not
//     depend on the window (coverage, ruler, Overview, per-row extent/seam/segments) is memoised.
// The letters of a block are drawn on one canvas (RowChunk), not as one element per column.
const CHUNK = 64

/** Px between the left edge of the scroller's content and column 0 (the content's left padding). */
const SEQ_PAD_L = 8
/** Px by which the name of a feature is moved along its bar at a time (positionFeatureLabels). */
const LABEL_STEP = 120
/** Ms without a scroll frame or a render after which the names of the features are put in place. */
const LABEL_REST_MS = 120
/** Advance of a letter of a feature name (8 px monospace), px. */
const FEAT_CHAR_W = 4.82

// THE NAME COLUMN'S WIDTH IS THE USER'S (issue #202): the border between the names and the rows is
// dragged, and the width is remembered. At the fixed 190 px the line under a read's name was cut off
// ("36.6 % identical · 4 mismatche..."), so the number of gaps could not be read at all.
const NAME_W_KEY = 'seqeditor.align.nameColumnWidth.v1'
// 340 by default (issue #209): the summary line at 12 px ("99.3 % identical · 3 mismatches · 1590 gaps") fits; at 264 it was cut.
const NAME_W_MIN = 120, NAME_W_MAX = 640, NAME_W_DEFAULT = 340

// ISSUE #209 (23.11.2026, look B of four: what matters is bold): the line under a read's name is what the window is read
// for, so it is 12 px in a light grey, and its first figure (identity of a read, differences on the reference row) is bold white.
const SUMMARY_LINE: React.CSSProperties = { fontSize: 12, color: '#94a3b8' }
const SUMMARY_LEAD: React.CSSProperties = { color: '#f1f5f9', fontWeight: 700 }
function storedNameWidth(): number {
  try {
    const v = Number(localStorage.getItem(NAME_W_KEY))
    if (Number.isFinite(v) && v >= NAME_W_MIN && v <= NAME_W_MAX) return v
  } catch { /* no storage: the default */ }
  return NAME_W_DEFAULT
}

interface RowChunkProps {
  seq: string
  reference: string
  isReference: boolean
  qMap: Map<number, number> | null
  from: number
  to: number
  chPx: number
  first: number
  last: number
  seam: [number, number] | null
  /** Whether a letter fits its column (zoom 100 % and above). Below that the row is drawn as bars. */
  letters: boolean
}

// BELOW 100 % A ROW IS DRAWN AS BARS, NOT LEFT OUT (issue #202, 13.11.2026). The rows used to be replaced
// by one sentence ("Bases are shown at 100 % zoom"), centred in a box as wide as the whole alignment, so
// it stood far off screen: zooming out one step made the reference, every read and every open trace
// vanish and showed nothing in their place. Now the same row is drawn without its letters: a thin band
// where the read agrees with the construct, and the same full-height boxes in the same colours as at
// 100 % for a mismatch (or inserted base) and for a deletion. Agreement and difference differ in HEIGHT
// as well as in colour.
const BAND_H = 8
/** How far the letters of a row grow with the zoom: twice their size at 200 % and above. */
const MAX_LETTER_SCALE = 2

/** Columns [from, to] (inclusive) of one row; see "Scroll performance" above. */
// DRAWN ON A CANVAS (04.11.2026). As DOM, a jump of the view (dragging the Overview) created ~2 800
// spans per frame, and recording their paint was half of the frame's main-thread time (measured with
// dev/harness/align-scroll-cost-hidden-window.cjs, ALIGN_ABLATE=1). The canvas copies the look of the
// former cells exactly: the same font, the glyph centred in its column, the baseline where CSS put it
// in a 38 px line box (half-leading), and the 2 px / 1 px padded rounded box behind a mismatch or a
// deletion. Only a mismatch with a quality value keeps a (transparent) element, for its Q tooltip.
// The font, the row height, the two greys and the glyph metrics live in rowText.ts, shared with the
// FASTQ reads window.
const COLOR_DEL = '#CC79A7', COLOR_MIS = '#D55E00'

const RowChunk = memo(function RowChunk({
  seq, reference, isReference, qMap, from, to, chPx, first, last, seam, letters,
}: RowChunkProps) {
  const ref = useRef<HTMLCanvasElement>(null)
  const dpr = typeof window !== 'undefined' ? window.devicePixelRatio || 1 : 1
  // Snapped to device pixels: a canvas at a fractional offset is resampled and its letters blur.
  const x0 = from * chPx, x1 = (to + 1) * chPx
  const left = Math.floor(x0 * dpr) / dpr
  const width = Math.ceil(x1 * dpr) / dpr - left
  useLayoutEffect(() => {
    const cv = ref.current
    if (!cv) return
    cv.width = Math.round(width * dpr)
    cv.height = Math.round(ROW_H * dpr)
    // A CPU canvas: a GPU one is its own compositor layer, and ~50 of them (rows x blocks) made
    // layerization cost ~9.5 ms per frame while dragging the Overview (traced, ALIGN_TRACE=1).
    const ctx = cv.getContext('2d', { willReadFrequently: true })
    if (!ctx) return
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
    ctx.clearRect(0, 0, width, ROW_H)
    const base = rowFontMetrics(ctx)
    // ABOVE 100 % THE LETTERS GROW WITH THE ZOOM, UP TO TWICE THEIR SIZE, AND A MARK FILLS ITS COLUMN
    // (13.11.2026, chosen as "C" from four looks rendered side by side on the pDK590 reads at
    // 300 %, a project rule). Before, the letters stayed 13 px and were only pulled apart, each mismatch a
    // chip of its own (not yet right when zoomed in). Up to 200 % the letters fill
    // their columns as at 100 %; beyond, they keep twice the size and a mark is as wide as its column, so
    // a run of inserted or mismatching bases is one band at every zoom. The three looks not chosen and
    // the switch between them are deleted (panelZoomReview.test.ts pins that they do not come back).
    const scale = Math.max(1, Math.min(MAX_LETTER_SCALE, chPx / base.adv))
    const asc = base.asc * scale, desc = base.desc * scale, adv = base.adv * scale
    ctx.font = scale === 1 ? ROW_FONT : `${13 * scale}px monospace`
    ctx.textAlign = 'center'
    ctx.textBaseline = 'alphabetic'
    const boxTop = (ROW_H - (asc + desc)) / 2
    const baseline = boxTop + asc
    const box = (cx: number, color: string) => {
      ctx.fillStyle = color
      ctx.beginPath()
      if (chPx > adv + 2) ctx.rect(cx - chPx / 2, boxTop - 2, chPx, asc + desc + 4)
      else ctx.roundRect(cx - adv / 2 - 1, boxTop - 2, adv + 2, asc + desc + 4, 2)
      ctx.fill()
    }
    if (!letters) {
      // Bars: one rectangle per RUN of columns of one kind, so neighbouring columns leave no seams.
      // 0 nothing, 1 agrees (or the reference itself), 2 mismatch / inserted base, 3 deletion.
      const kindOf = (col: number): 0 | 1 | 2 | 3 => {
        if (seam && col >= seam[0] && col < seam[1]) return 0
        const ch = seq[col]
        if (ch === '-') return isReference || col < first || col > last || reference[col] === '-' ? 0 : 3
        return isReference || ch === reference[col] ? 1 : 2
      }
      const fullTop = boxTop - 2, fullH = asc + desc + 4
      const minW = 1 / dpr // a single column is never thinner than one device pixel
      for (let col = from; col <= to; ) {
        const kind = kindOf(col)
        let end = col
        while (end + 1 <= to && kindOf(end + 1) === kind) end++
        if (kind !== 0) {
          // A run that reaches the first or last column of this block is drawn to the canvas edge: the
          // canvas is snapped to device pixels, and a run ending a fraction of a pixel short of the edge
          // left a faint line at every block boundary of a long band.
          const x = col === from ? 0 : col * chPx - left
          const xEnd = end === to ? width : (end + 1) * chPx - left
          const w = Math.max(xEnd - x, minW)
          if (kind === 1) {
            ctx.fillStyle = isReference ? COLOR_REF : COLOR_MATCH
            ctx.fillRect(x, (ROW_H - BAND_H) / 2, w, BAND_H)
          } else {
            ctx.fillStyle = kind === 2 ? COLOR_MIS : COLOR_DEL
            ctx.fillRect(x, fullTop, w, fullH)
          }
        }
        col = end + 1
      }
      return
    }
    for (let col = from; col <= to; col++) {
      const ch = seq[col]
      if (seam && col >= seam[0] && col < seam[1]) continue
      const cx = col * chPx + chPx / 2 - left
      if (ch === '-') {
        if (isReference) continue
        if (col < first || col > last) continue          // flank — draw nothing
        if (reference[col] === '-') continue             // both gap — nothing to show
        box(cx, COLOR_DEL)                                // deletion gap
        ctx.fillStyle = '#fff'
        ctx.fillText('-', cx, baseline)
        continue
      }
      if (isReference) { ctx.fillStyle = COLOR_REF; ctx.fillText(ch, cx, baseline); continue }
      if (ch === reference[col]) { ctx.fillStyle = COLOR_MATCH; ctx.fillText(ch, cx, baseline); continue }
      box(cx, COLOR_MIS)                                  // mismatch (incl. an insertion the construct does not have)
      ctx.fillStyle = '#fff'
      ctx.fillText(ch, cx, baseline)
    }
  }, [seq, reference, isReference, from, to, chPx, first, last, seam, letters, dpr, left, width])
  const tips: React.ReactNode[] = []
  if (!isReference && qMap) {
    for (let col = from; col <= to; col++) {
      const ch = seq[col]
      if (ch === '-' || ch === reference[col]) continue
      if (seam && col >= seam[0] && col < seam[1]) continue
      const q = qMap.get(col)
      if (q == null) continue
      tips.push(<span key={col} className="aln-tip" style={{ left: col * chPx, width: chPx }} title={`Q=${q} (${qLabel(q)})`} />)
    }
  }
  return (
    <>
      <canvas ref={ref} className="aln-canvas" style={{ left, width, height: ROW_H }} />
      {tips}
    </>
  )
})

/** Read depth per column, drawn as one path per colour (was one <rect> per column, ~4 500 nodes). */
const CoverageBar = memo(function CoverageBar({ cov, chPx, width }: { cov: number[] | undefined; chPx: number; width: number }) {
  if (!cov || cov.length === 0) return <div style={{ height: COV_H }} />
  let maxCov = 0
  for (const c of cov) if (c > maxCov) maxCov = c
  if (maxCov === 0) return <div style={{ height: COV_H }} />
  const d: Record<string, string[]> = { '#ef4444': [], '#f97316': [], '#22c55e': [] }
  for (let i = 0; i < cov.length; i++) {
    const c = cov[i]
    if (c === 0) continue
    const barH = (c / maxCov) * (COV_H - 2)
    const color = c === 1 ? '#ef4444' : c === 2 ? '#f97316' : '#22c55e'
    d[color].push(`M${i * chPx} ${COV_H - 2 - barH}h${chPx}v${barH}h${-chPx}z`)
  }
  return (
    <svg width={width} height={COV_H} style={{ display: 'block', flexShrink: 0 }}>
      {Object.entries(d).map(([color, parts]) => parts.length > 0 && (
        <path key={color} d={parts.join('')} fill={color} opacity={0.7} />
      ))}
    </svg>
  )
})

/** Ticks at the construct's positions, every `rulerStep` bases, for the columns of the view window. */
const Ruler = memo(function Ruler({ alignedToRef, chPx, width, fromCol, toCol }: { alignedToRef: number[]; chPx: number; width: number; fromCol: number; toCol: number }) {
  const step = rulerStep(chPx)
  const ticks: React.ReactNode[] = []
  for (const { col: alignedIdx, refPos } of rulerTicks(alignedToRef, step, fromCol, toCol)) {
    ticks.push(
      <React.Fragment key={refPos}>
        <div style={{
          position: 'absolute', left: rulerTickX(alignedIdx, chPx) - 0.5, top: 0,
          width: 1, height: 6, background: '#4a5568',
        }} />
        <span style={{
          position: 'absolute', left: rulerTickX(alignedIdx, chPx),
          transform: 'translateX(-50%)', top: 8,
          fontFamily: 'monospace', fontSize: 10, color: '#4a5568',
          userSelect: 'none', whiteSpace: 'nowrap',
        }}>{fmtPos(refPos, step)}</span>
      </React.Fragment>,
    )
  }
  return <div style={{ height: RULER_H, position: 'relative', width, flexShrink: 0 }}>{ticks}</div>
})

// ── Panel ─────────────────────────────────────────────────────────────────────
/**
 * The frame around ONE read — its sequence row plus, when open, its chromatogram — in BOTH columns,
 * so the two stay the same height. A clearly visible line between reads (2026-09-27: the
 * lines between reads made stronger). No tint: a tinted open read made the background change
 * between reads and columns, which read as noise (alternately lighter and darker).
 */
function readGroupStyle(isRef: boolean): React.CSSProperties {
  return {
    borderBottom: isRef ? '2px solid rgba(99,102,241,0.55)' : '2px solid rgba(148,163,184,0.45)',
  }
}

/**
 * `headerLeft` (2026-09-27): what the host puts at the left of the ONE header row — in the app, the
 * read pills (tick / remove), which used to be a strip of their own above the panel. The panel's
 * own title, column count and colour legend gave way to them (two bars that only ate
 * space). Without it the panel keeps its original header (the dev spike page).
 */
export default function AlignmentPanel({ headerLeft, onBasesSelected, exportIsNextStep = true }: {
  headerLeft?: React.ReactNode
  /** The selected bases as a module receives them (BLAST from the top bar), or null when nothing is selected. */
  onBasesSelected?: (sel: AlignBasesSelection | null) => void
  /** The host's word on whether exporting is the module's one next step; false while the result is out of date. */
  exportIsNextStep?: boolean
} = {}) {
  const {
    alignments, activeAlignmentId, sequences,
    setActiveAlignmentId,
  } = useStore()

  const traceMap = useMemo(
    () => new Map(sequences.map(s => [s.id, s.traceData])),
    [sequences]
  )
  // ONE predicate for "this member shows a chromatogram", asked both by the height the left column
  // RESERVES and by the component the right column DRAWS. Two copies of the conditions is how a row
  // ends up beside the wrong name (see chromatogramWillRender).
  const hasChromatogram = (m: { id: string; baseIndices?: number[] }) =>
    chromatogramWillRender(traceMap.get(m.id), m.baseIndices)
  const chromExpanded = (m: { id: string; baseIndices?: number[] }) =>
    hasChromatogram(m) && expandedChromIds.has(m.id)

  const seqScrollRef = useRef<HTMLDivElement>(null)
  const nameScrollRef = useRef<HTMLDivElement>(null)
  const nameInnerRef = useRef<HTMLDivElement>(null)
  const [nameW, setNameW] = useState(storedNameWidth)
  const nameWRef = useRef(nameW)
  nameWRef.current = nameW
  const startDrag = useDragGesture()
  const onNameBorderDown = (e: React.MouseEvent) => {
    const startW = nameWRef.current
    startDrag(e, {
      onMove: (dx) => setNameW(Math.max(NAME_W_MIN, Math.min(NAME_W_MAX, startW + dx))),
      // the running value, not the one this closure saw when the drag began
      onEnd: () => { try { localStorage.setItem(NAME_W_KEY, String(Math.round(nameWRef.current))) } catch { /* not remembered */ } },
    })
  }
  const measureRef = useRef<HTMLSpanElement>(null)
  const groupHeaderRefs = useRef<Map<string, HTMLDivElement>>(new Map())
  const [baseCharPx, setBaseCharPx] = useState(13 * 0.6)
  const [zoom, setZoom] = useState(1)
  // Horizontal virtualization window (column indices). Positioned cells (Phase 1)
  // require windowing — only columns in view are rendered.
  const [view, setView] = useState<{ start: number; end: number }>({ start: 0, end: 400 })
  const rafRef = useRef<number | null>(null)
  const [minimapHeight, setMinimapHeight] = useState(MINIMAP_DEFAULT_H)
  const [activeClusterKey, setActiveClusterKey] = useState<string | null>(null)
  const [expandedChromIds, setExpandedChromIds] = useState<Set<string>>(new Set())
  // Issue #172: chromatogram double-peak flagging (enabled + % threshold, persisted across sessions).
  const [dpSettings, setDpSettings] = useState<DoublePeakSettings>(loadDoublePeakSettings)
  const updateDpSettings = useCallback((next: DoublePeakSettings) => {
    setDpSettings(next)
    saveDoublePeakSettings(next)
  }, [])
  const [settingsOpen, setSettingsOpen] = useState(false)
  const settingsBtnRef = useRef<HTMLButtonElement>(null)
  const settingsPopRef = useRef<HTMLDivElement>(null)
  const [settingsPos, setSettingsPos] = useState<{ left: number; top: number }>({ left: 16, top: 48 })
  useOutsideClose(settingsPopRef, settingsOpen, () => setSettingsOpen(false))
  const toggleSettingsPopover = () => {
    if (!settingsOpen && settingsBtnRef.current) {
      const r = settingsBtnRef.current.getBoundingClientRect()
      setSettingsPos({ left: Math.max(8, Math.min(window.innerWidth - 310, r.right - 296)), top: r.bottom + 6 })
    }
    setSettingsOpen((v) => !v)
  }
  const toggleChrom = (id: string) =>
    setExpandedChromIds(prev => {
      const next = new Set(prev)
      if (next.has(id)) next.delete(id)
      else next.add(id)
      return next
    })

  // Which reads show their TRIMMED ENDS, drawn in place at the ends of the trace (AlignedChromatogram).
  // One switch per read: the ends used to be two separate strips, one per side, each stretched over
  // the whole alignment, and each needing its own arrow.
  const [trimShownIds, setTrimShownIds] = useState<Set<string>>(new Set())
  const toggleTrim = (id: string) =>
    setTrimShownIds(prev => {
      const next = new Set(prev)
      if (next.has(id)) next.delete(id)
      else next.add(id)
      return next
    })

  // A BLOCK OF BASES CAN BE SELECTED AND COPIED (16.11.2026: "BASEN SIND IMMERNOCH NICHT KOPIERBAR ALS
  // STRING"). The rows are a canvas, so the browser's text selection has nothing to select: dragging over the
  // rows selects a block of rows x columns of its own (Shift+click extends it, Escape clears it), Ctrl+C or
  // the Copy button writes its bases (alignSelection.ts: one row = the bases as a string, several = FASTA).
  const rootRef = useRef<HTMLDivElement>(null)
  const [sel, setSel] = useState<AlignSelection | null>(null)
  const selAnchorRef = useRef<{ row: number; col: number } | null>(null)
  const selSourceRef = useRef(new Map<string, { rows: Array<{ name: string; seq: string }>; reference: string }>())
  const selDrag = useDragGesture()
  const cellAt = (key: string, clientX: number, clientY: number, fallbackRow: number): { row: number; col: number } | null => {
    const hit = document.elementFromPoint(clientX, clientY)?.closest('[data-aln-row]') as HTMLElement | null
    const rowEl = hit && hit.dataset.alnKey === key
      ? hit
      : (rootRef.current?.querySelector(`[data-aln-key="${CSS.escape(key)}"][data-aln-row="${fallbackRow}"]`) as HTMLElement | null)
    if (!rowEl) return null
    const src = selSourceRef.current.get(key)
    const len = src ? src.reference.length : 0
    const col = Math.max(0, Math.min(len - 1, Math.floor((clientX - rowEl.getBoundingClientRect().left) / (chPxRef.current || 1))))
    return { row: Number(rowEl.dataset.alnRow), col }
  }
  const onRowMouseDown = (e: React.MouseEvent, key: string, row: number) => {
    if (e.button !== 0) return
    rootRef.current?.focus({ preventScroll: true })
    const here = cellAt(key, e.clientX, e.clientY, row)
    if (!here) return
    const anchor = e.shiftKey && sel && sel.key === key && selAnchorRef.current ? selAnchorRef.current : here
    selAnchorRef.current = anchor
    setSel(blockBetween(key, anchor, here))
    let last = here.row
    selDrag(e, {
      onMove: (_dx, _dy, ev) => {
        const sc = seqScrollRef.current
        if (sc) {
          // past the edge of the rows the view moves along, so a stretch longer than the window can be selected
          const r = sc.getBoundingClientRect()
          if (ev.clientX > r.right - 24) sc.scrollLeft += 24
          else if (ev.clientX < r.left + 24) sc.scrollLeft -= 24
        }
        const c = cellAt(key, ev.clientX, ev.clientY, last)
        if (!c) return
        last = c.row
        setSel(blockBetween(key, anchor, c))
      },
    })
  }
  const copySelection = useCallback(async () => {
    if (!sel) return
    const src = selSourceRef.current.get(sel.key)
    if (!src) return
    const text = selectionText(src.rows, sel, src.reference)
    if (!text) { window.toastr?.warning('The selection holds no bases.'); return }
    try {
      await navigator.clipboard.writeText(text)
      const n = selectedBaseCount(src.rows, sel)
      window.toastr?.success(`Copied ${formatNumber(n)} ${n === 1 ? 'base' : 'bases'}${sel.r1 > sel.r0 ? ` of ${sel.r1 - sel.r0 + 1} rows (FASTA)` : ''}.`)
    } catch {
      window.toastr?.error('The clipboard could not be written.')
    }
  }, [sel])
  const onRootKeyDown = (e: React.KeyboardEvent) => {
    if (!sel) return
    if ((e.ctrlKey || e.metaKey) && (e.key === 'c' || e.key === 'C')) { e.preventDefault(); e.stopPropagation(); void copySelection() }
    else if (e.key === 'Escape') { e.stopPropagation(); setSel(null) }
  }
  // a new alignment (Align again, another file) has other rows and columns
  useEffect(() => { setSel(null); selAnchorRef.current = null }, [alignments])
  // What the selection is to a module that takes bases (BLAST): the same text Copy writes, and its name.
  const basesOfSelection = useCallback((): AlignBasesSelection | null => {
    if (!sel) return null
    const src = selSourceRef.current.get(sel.key)
    if (!src) return null
    const range = constructRange(src.reference, sel.c0, sel.c1)
    const ref = (src.rows[0]?.name ?? 'construct').replace(/\.[^.]+$/, '')
    const rows = sel.r1 > sel.r0 ? `, ${sel.r1 - sel.r0 + 1} rows` : ` (${src.rows[sel.r0]?.name ?? 'row'})`
    return {
      query: selectionText(src.rows, sel, src.reference),
      bases: selectedBaseCount(src.rows, sel),
      title: `${ref} ${range ? `${range[0]}-${range[1]}` : 'inserted bases'}${rows}`,
    }
  }, [sel])
  const onBasesSelectedRef = useRef(onBasesSelected)
  onBasesSelectedRef.current = onBasesSelected
  useEffect(() => { onBasesSelectedRef.current?.(basesOfSelection()) }, [basesOfSelection])
  useEffect(() => () => onBasesSelectedRef.current?.(null), [])
  const blastSelection = () => {
    const b = basesOfSelection()
    if (b) blastQueryAtNcbi(b.query, b.bases, b.title, 'The selection')
  }

  const handleMinimapResize = (e: React.MouseEvent) => {
    e.preventDefault()
    const startY = e.clientY, startH = minimapHeight
    const onMove = (me: MouseEvent) =>
      // the svg is 6 px lower than the strip (height={minimapHeight - 6}); below MINIMAP_MIN_SVG_H the variant zone has no height
      setMinimapHeight(Math.max(MINIMAP_MIN_SVG_H + 6, Math.min(300, startH + startY - me.clientY)))
    const onUp = () => {
      document.removeEventListener('mousemove', onMove)
      document.removeEventListener('mouseup', onUp)
    }
    document.addEventListener('mousemove', onMove)
    document.addEventListener('mouseup', onUp)
  }

  // Measured BEFORE the first paint and before the opening position is set (issue #202): the opening
  // position used the estimate above (7.8 px) while the letters are 7.15 px wide here, so the view opened
  // 8 % too far right, with the first 40 columns of the first read of pDK590 left of the window.
  useLayoutEffect(() => {
    const el = measureRef.current
    if (!el) return
    const w = el.getBoundingClientRect().width / 100
    if (w > 0) setBaseCharPx(w) // 0: mounted while not laid out; the estimate stays
  }, [])
  const [showFeatures, setShowFeatures] = useState(true)
  // Letters are drawn from 100 %: below it a column is narrower than a letter, and the rows are bars.
  const lettersFit = zoom >= 1

  type Tooltip = { feat: Feature; x: number; y: number }
  const [tooltip, setTooltip] = useState<Tooltip | null>(null)
  const tooltipRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    const hide = () => setTooltip(null)
    window.addEventListener('blur', hide)
    return () => window.removeEventListener('blur', hide)
  }, [])

  // Arrow keys to switch tabs
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return
      const idx = alignments.findIndex(a => a.id === activeAlignmentId)
      if (idx === -1) return
      if (e.key === 'ArrowLeft' && idx > 0) setActiveAlignmentId(alignments[idx - 1].id)
      if (e.key === 'ArrowRight' && idx < alignments.length - 1) setActiveAlignmentId(alignments[idx + 1].id)
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [alignments, activeAlignmentId, setActiveAlignmentId])

  // Recompute the visible column window from the scroll position (uses live CH_PX via chPxRef).
  const recomputeView = useCallback(() => {
    const c = seqScrollRef.current
    if (!c) return
    // Snapped to CHUNK boundaries ("Scroll performance" above): the window, and with it the panel's
    // render, only changes when the view crosses a block edge. Always covers [left - pad, right + pad].
    const { start, end } = columnWindow(c.scrollLeft, c.clientWidth, chPxRef.current || 1, CHUNK)
    setView(v => (v.start === start && v.end === end ? v : { start, end }))
  }, [])

  // The window follows the scroller's SIZE too (alignment-utils.columnWindow): maximise, a wider app
  // window, a document window restored from minimised.
  useEffect(() => {
    const c = seqScrollRef.current
    if (!c || typeof ResizeObserver === 'undefined') return
    const observer = new ResizeObserver(() => recomputeView())
    observer.observe(c)
    return () => observer.disconnect()
  }, [recomputeView])

  // THE NAME OF A FEATURE STAYS NEAR THE LEFT EDGE OF THE VIEW while its bar is under it (issue #202): as
  // text at the bar's first column, every feature that begins left of the view was a bar without a name,
  // at 100 % and above most of the track. The name is SVG text as before, and only its x is moved here,
  // in steps of LABEL_STEP px, once the view has come to rest (scheduleFeatureLabels). Two other ways were measured
  // and dropped (dev/harness/align-scroll-cost-hidden-window.cjs, main-thread ms per step of an Overview
  // drag; the previous build 4.9): names as elements with CSS sticky positioning 7.0, names as elements
  // moved by a transform 5.7.
  const positionFeatureLabels = useCallback(() => {
    const sc = seqScrollRef.current
    if (!sc) return
    const edge = sc.scrollLeft - SEQ_PAD_L
    for (const el of sc.querySelectorAll<SVGTextElement>('text.aln-feat-name')) {
      const x0 = Number(el.dataset.x), room = Number(el.dataset.room)
      const behind = edge - x0
      const shift = behind <= 0 ? 0 : Math.max(0, Math.min(Math.ceil(behind / LABEL_STEP) * LABEL_STEP, room))
      // compared with the attribute itself: a render puts x back to the bar's first column when the bar moved
      const want = String(x0 + shift)
      if (el.getAttribute('x') !== want) el.setAttribute('x', want)
    }
  }, [])
  // ONLY WHEN THE VIEW HAS COME TO REST (LABEL_REST_MS after the last scroll frame or render): moving a
  // name while the view moves means laying out and painting text on every step of an Overview drag,
  // measured at +16 % of the step's main-thread time on an idle machine and +27 % on a busy one. Nobody
  // reads a name while the view moves; when it stops, the names are where they can be read.
  const labelTimer = useRef<ReturnType<typeof setTimeout> | null>(null)
  const scheduleFeatureLabels = useCallback(() => {
    if (labelTimer.current != null) clearTimeout(labelTimer.current)
    labelTimer.current = setTimeout(() => { labelTimer.current = null; positionFeatureLabels() }, LABEL_REST_MS)
  }, [positionFeatureLabels])
  // After every render too: a feature that came into view has a new element, and a zoom moves every bar.
  useEffect(() => { scheduleFeatureLabels() })
  useEffect(() => () => { if (labelTimer.current != null) clearTimeout(labelTimer.current) }, [])

  // Sync vertical scroll + schedule a (rAF-throttled) view recompute on horizontal scroll
  const onSeqScroll = useCallback(() => {
    // THE NAMES ARE MOVED, NOT SCROLLED (issue #202). The name column used to follow by its own scrollTop,
    // but it is shorter than the rows' scroller (which has a bottom padding and a horizontal scroll bar),
    // so its scrollTop was clamped 50 px early: with traces open and the view scrolled to the bottom,
    // every name stood 50 px beside its row. A transform cannot be clamped.
    if (nameInnerRef.current && seqScrollRef.current) {
      nameInnerRef.current.style.transform = `translateY(${-seqScrollRef.current.scrollTop}px)`
    }
    if (rafRef.current == null) {
      rafRef.current = requestAnimationFrame(() => { rafRef.current = null; recomputeView(); scheduleFeatureLabels() })
    }
  }, [recomputeView, scheduleFeatureLabels])

  const zoomRef = useRef(zoom)
  zoomRef.current = zoom
  type ClusterNav = Array<{ a: { id: string }; clusterData: Array<{ collapseKey: string; firstReadCol?: number }> }>
  const groupDataRef = useRef<ClusterNav>([])
  const chPxRef = useRef(0)

  useEffect(() => {
    const container = seqScrollRef.current
    if (!container || !groupDataRef.current.length) return
    // Open on the first read, a few columns of context before it — never on column 1.
    const g = groupDataRef.current.find((x) => x.a.id === activeAlignmentId) ?? groupDataRef.current[0]
    const c = g.clusterData.find((x) => x.collapseKey === activeClusterKey) ?? g.clusterData[0]
    const firstCol = Math.max(0, (c?.firstReadCol ?? 0) - 8)
    container.scrollLeft = firstCol * (chPxRef.current || 0)
    recomputeView()
  // baseCharPx: set once, by the measurement on mount, so this runs again with the measured width
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeClusterKey, activeAlignmentId, baseCharPx])

  // Cancel any pending view-recompute frame on unmount
  useEffect(() => () => { if (rafRef.current != null) cancelAnimationFrame(rafRef.current) }, [])

  const pendingScrollAdjRef = useRef<number | null>(null)

  useLayoutEffect(() => {
    const container = seqScrollRef.current
    if (!container) return
    const adj = pendingScrollAdjRef.current
    if (adj != null) {
      container.scrollLeft = adj
      pendingScrollAdjRef.current = null
    }
    recomputeView()
  }, [zoom, recomputeView])

  // The zoom arithmetic (stops of the buttons, the wheel's factor, the scroll position that keeps the
  // anchor column in place) is in zoomSteps.ts, tested there.
  const zoomTo = useCallback((newZoom: number, anchorX?: number) => {
    const container = seqScrollRef.current
    if (!container) return
    const currentZoom = zoomRef.current
    if (newZoom === currentZoom) return
    const ax = anchorX ?? container.clientWidth / 2
    pendingScrollAdjRef.current = scrollLeftAfterZoom(container.scrollLeft, ax, SEQ_PAD_L, newZoom / currentZoom)
    setZoom(newZoom)
  }, [])
  const zoomStep = useCallback((dir: 1 | -1) => zoomTo(nextZoomStep(zoomRef.current, dir)), [zoomTo])

  // Native wheel listener
  useEffect(() => {
    const container = seqScrollRef.current
    if (!container) return
    const handler = (e: WheelEvent) => {
      if (e.ctrlKey || e.metaKey) {
        e.preventDefault()
        e.stopPropagation()
        const mouseX = e.clientX - container.getBoundingClientRect().left
        zoomTo(wheelZoom(zoomRef.current, e.deltaY), mouseX)
      } else {
        e.preventDefault()
        // Wheel = up/down, Shift+wheel = sideways (2026-09-27; it was the other way round).
        // Windows reports Shift+wheel either as deltaY with shiftKey or already as deltaX.
        if (e.shiftKey) {
          container.scrollLeft += (e.deltaY || e.deltaX) * 1.5
        } else {
          container.scrollTop += e.deltaY
          if (e.deltaX) container.scrollLeft += e.deltaX
        }
      }
    }
    container.addEventListener('wheel', handler, { passive: false })
    return () => container.removeEventListener('wheel', handler)
  }, [zoomTo])

  // (No early return here: every hook below must run on every render, also with no alignment. The
  // empty case returns after the LAST hook — a return between hooks changes their count between
  // renders, which React answers with a crash, #310, the way LinearMap went down on 2026-11-03.)
  const activeAlignment = alignments.find(a => a.id === activeAlignmentId) ?? alignments[0]
  const CH_PX = baseCharPx * zoom
  chPxRef.current = CH_PX

  const seqLen = Math.max(...alignments.map(a => a.referenceAligned.length))

  /**
   * The columns between the two pieces of a read that was cut at the origin. They are NOT a
   * deletion — they are the part of the construct the read never reached — so nothing is drawn
   * there. Located by BASE count (`originSplitAfterBase`), which survives column filtering, rather
   * than by a column index, which does not.
   */
  const seamOf = (seq: string, afterBase: number | undefined): [number, number] | null => {
    if (afterBase == null || afterBase <= 0) return null
    let bases = 0, from = -1
    for (let col = 0; col < seq.length; col++) {
      if (seq[col] === '-') continue
      bases++
      if (bases === afterBase) { from = col + 1; break }
    }
    if (from < 0) return null
    let to = from
    while (to < seq.length && seq[to] === '-') to++
    return to > from ? [from, to] : null
  }

  // ── Punkt 5: Split groupData into clustering (zoom-independent) + feature packing (zoom-dependent) ──

  // Memo 1: Clustering, coverage, quality maps — independent of zoom (CH_PX)
  const clusteringData = useMemo(() => alignments.map(a => {
    const allSeqs = [
      { alignedSeq: a.referenceAligned },
      ...a.queries,
    ]
    const refMember = () => ({
      isRef: true as const, id: a.ref.id, name: a.ref.name, alignedSeq: a.referenceAligned,
      identity: null as number | null, mismatches: null as number | null, gaps: null as number | null,
    })
    // ONE group: the reference and every read (issue #171). The "Group reads at" slider grouped reads by
    // their identity to one another, a tool for reads without a reference (contigs, de novo). Here the
    // construct IS the reference and each read states its own identity to it; reads of one clone that do
    // not overlap scored 0 to each other, so the grouping could not even sort reads by clone.
    const rawClusters = [allSeqs.map((_, i) => i)].map(idxList => {
      const hasRef = idxList.includes(0)
      // THE REFERENCE IS THE ONE BASELINE (issue #104) — of EVERY cluster, not only of the one the
      // clustering happened to put it in. Every colour in this panel means "agrees / disagrees with
      // the construct", never "agrees with the other reads", so a group of reads without the
      // reference row would be coloured against a sequence that is drawn nowhere, and its ruler
      // would restart at 1 in the middle of the plasmid.
      const reads = idxList.filter(i => i !== 0).map(i => ({ isRef: false as const, ...a.queries[i - 1] }))
      const members = [refMember(), ...reads]
      const referenceSeq = a.referenceAligned
      const activeCols: number[] = []
      for (let i = 0; i < referenceSeq.length; i++) {
        if (members.some(m => m.alignedSeq[i] !== '-')) activeCols.push(i)
      }
      const filterSeq = (seq: string) => activeCols.map(i => seq[i]).join('')
      const filteredReference = filterSeq(referenceSeq)
      const filteredMemberSeqs = members.map(m => filterSeq(m.alignedSeq))
      // The reference is member 0 and is NOT a read: both numbers below are about the reads only,
      // and both are decided in readAgreement.ts so the headless instrument cannot drift from them.
      // A read cut at the origin does not cover its own seam — without that, ONE split read would
      // report the whole untouched middle of the plasmid as positions the reads contradict.
      const filteredReadSeqs = filteredMemberSeqs.slice(1)
      const readSeams = filteredReadSeqs.map((seq, i) =>
        seamOf(seq, (members[i + 1] as { originSplitAfterBase?: number }).originSplitAfterBase))
      const variantCount = countUnanimousDifferences(filteredReference, filteredReadSeqs, readSeams)
      // Per-read identity / mismatches / gaps come from the ALIGNER, which measured every read
      // against this same reference. They used to be recomputed against a per-cluster consensus
      // whenever the reference was not in that cluster, so one read could report two different
      // identities depending on which group it landed in.
      const displayMembers = members
      const qualityMaps = displayMembers.map((m, mi) => {
        const seq = sequences.find(s => s.id === m.id)
        const qual = seq?.quality
        if (!qual) return null
        const filtered = filteredMemberSeqs[mi]
        const baseIndices = (m as { baseIndices?: number[] }).baseIndices
        const qMap = new Map<number, number>()
        let baseIdx = 0
        for (let col = 0; col < filtered.length; col++) {
          if (filtered[col] !== '-') {
            const orig = baseIndices ? baseIndices[baseIdx] : baseIdx
            if (orig != null && orig < qual.length) qMap.set(col, qual[orig])
            baseIdx++
          }
        }
        return qMap
      })
      const coverage = coverageByColumn(filteredReadSeqs, filteredReference.length, readSeams)
      // Where the first read begins, so the view can open THERE and not at column 1 of a plasmid
      // whose reads start at 1,300 (UX review 09.10., S5-05: empty read rows on first sight).
      const firstReadCol = filteredReadSeqs.reduce((best, seq) => {
        const i = seq.search(/[^-]/)
        return i >= 0 && i < best ? i : best
      }, Number.POSITIVE_INFINITY)
      return { idxList, members: displayMembers, filteredReference, filteredMemberSeqs, variantCount, hasRef, qualityMaps, coverage, firstReadCol: Number.isFinite(firstReadCol) ? firstReadCol : 0 }
    })
    rawClusters.sort((x, y) => {
      if (x.hasRef !== y.hasRef) return x.hasRef ? -1 : 1
      return y.members.length - x.members.length
    })
    const clusterData = rawClusters.map((c, ci) => ({ ...c, collapseKey: `${a.id}:${ci}` }))
    const refFeatures = a.ref.features ?? []
    return { a, clusterData, refFeatures }
  }), [alignments, sequences])

  // Memo 2: Feature packing — depends on zoom (CH_PX). This is the expensive half (every feature is
  // mapped through the gapped reference), so it must NOT depend on the scroll position.
  //
  // ONE COLUMN SPACE, AND IT IS THE SHOWN CLUSTER'S. The features used to be mapped through the
  // FULL alignment (`a.referenceAligned`) while the rows, the ruler and the coverage bar live in
  // the cluster's filtered space — identical at the default threshold, because nothing is dropped
  // there, and wrong by one column per dropped insertion as soon as the Cluster slider moves. The
  // filtered reference keeps every reference BASE (the reference is a member of every cluster, so
  // its columns are never dropped), so mapping through it lands features on the same grid the
  // bases are drawn on.
  const featurePacking = useMemo(() => clusteringData.map(({ a, clusterData, refFeatures }) => {
    const shown = clusterData.find(c => c.collapseKey === activeClusterKey) ?? clusterData[0]
    const { items: allItems } = refFeatures.length > 0
      ? packFeatures(refFeatures, shown.filteredReference, CH_PX)
      : { items: [] }
    return { a, clusterData, refFeatures, allItems }
  }), [clusteringData, CH_PX, activeClusterKey])

  // Memo 3: the track is as tall as what is ON SCREEN (issue #102). The lanes from memo 2 are global
  // and sparse in any one view, so the visible features are packed again; `view` already carries the
  // column window (with overscan), which is why this runs per scroll frame over ~30 items and the
  // reference mapping above does not.
  const groupData = useMemo(() => featurePacking.map(({ a, clusterData, refFeatures, allItems }) => {
    const { lanes, laneCount: visibleLanes } = packVisible(allItems, view.start * CH_PX, view.end * CH_PX)
    const featItems = allItems
      .filter((i) => lanes.has(i.idx))
      .map((i) => ({ ...i, lane: lanes.get(i.idx)! }))
    // `laneCount` still answers "does this construct have features at all" — it gates whether the
    // track exists, and that must not depend on where the view happens to sit, or the track would
    // vanish over an empty stretch and shove everything below it up and down while scrolling.
    const laneCount = allItems.length > 0 ? 1 : 0
    const featureTrackH = laneCount > 0
      ? (showFeatures ? Math.max(1, visibleLanes) * FEAT_LANE_H + 6 : FEAT_HEADER_H) : 0
    return { a, clusterData, refFeatures, featItems, laneCount, featureTrackH }
  }), [featurePacking, view, CH_PX, showFeatures])

  groupDataRef.current = groupData

  const activeCluster = useMemo(() => {
    for (const g of groupData) {
      const c = g.clusterData.find(c => c.collapseKey === activeClusterKey)
      if (c) return { cluster: c, refFeatures: g.refFeatures }
    }
    const g = groupData.find(g => g.a.id === activeAlignmentId)
    return g ? { cluster: g.clusterData[0], refFeatures: g.refFeatures } : null
  }, [activeClusterKey, groupData, activeAlignmentId])

  // Issue #172: detect chromatogram double peaks once per alignment/threshold change (never per scroll frame).
  const doublePeaksByCluster = useMemo(() => {
    const byCluster = new Map<string, DoublePeakHit[][]>()
    for (const g of clusteringData) for (const c of g.clusterData) {
      byCluster.set(c.collapseKey, c.members.map((m, mi): DoublePeakHit[] => {
        if (!dpSettings.enabled || m.isRef) return []
        const trace = traceMap.get(m.id)
        const baseIndices = (m as { baseIndices?: number[] }).baseIndices
        if (!chromatogramWillRender(trace, baseIndices)) return []
        const seq = c.filteredMemberSeqs[mi]
        const seam = seamOf(seq, (m as { originSplitAfterBase?: number }).originSplitAfterBase)
        return detectDoublePeaks({
          trace,
          alignedSeq: seq,
          baseIndices,
          isReversed: (m as { isReversed?: boolean }).isReversed ?? false,
          thresholdPct: dpSettings.thresholdPct,
          seam,
        })
      }))
    }
    return byCluster
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [clusteringData, traceMap, dpSettings])

  const mc = activeCluster?.cluster
  const mmReference = mc ? mc.filteredReference : ''
  // Each read WITH its origin seam and chromatogram double peaks: the Overview shows every deviation
  // (substitutions, deletions, insertions, and potential double peaks) at a glance.
  const mmMembers = useMemo(() => mc
    ? mc.members
        .map((m, i) => ({
          name: m.name, isRef: m.isRef, alignedSeq: mc.filteredMemberSeqs[i],
          seam: m.isRef ? null : seamOf(mc.filteredMemberSeqs[i], (m as { originSplitAfterBase?: number }).originSplitAfterBase),
          bands: m.isRef ? [] : segmentsOfRow(m).flatMap((sg) => {
            const cols = columnsOfBases(mc.filteredMemberSeqs[i], sg.fromBase, sg.toBase)
            return cols ? [{ from: cols[0], to: cols[1], kind: sg.kind, refFrom: sg.refFrom, refTo: sg.refTo, strand: sg.strand }] : []
          }),
          doublePeaks: doublePeaksByCluster.get(mc.collapseKey)?.[i] ?? [],
        }))
        .filter(m => !m.isRef)
    : []
  // eslint-disable-next-line react-hooks/exhaustive-deps
  , [mc, doublePeaksByCluster])

  // What each drawn row needs that does not depend on the view: its extent, its origin seam and its
  // structural stretches. Computed per scroll frame before, each an O(row length) walk.
  type RowGeometry = { first: number; last: number; seam: [number, number] | null; markers: React.ReactNode[] }
  const rowGeometry = useMemo(() => {
    const byCluster = new Map<string, RowGeometry[]>()
    for (const g of clusteringData) for (const c of g.clusterData) {
      byCluster.set(c.collapseKey, c.members.map((m, mi): RowGeometry => {
        const seq = c.filteredMemberSeqs[mi]
        const [first, last] = m.isRef ? [0, seq.length - 1] : readExtent(seq)
        const seam = seamOf(seq, (m as { originSplitAfterBase?: number }).originSplitAfterBase)
        const markers: React.ReactNode[] = []
        // STRUCTURAL STRETCHES (anchor-chain core, 2026-11-03): an inverted stretch, or bases matching the
        // construct elsewhere. Drawn FIRST, so the letters stay on top. How it looks is decided by the
        // class `align-seg--<kind>` on the marker and nothing else, so variants can be judged on the
        // real panel by swapping CSS. (The letters had a class `align-cell--<kind>` too; no rule ever
        // used it, and they are drawn on a canvas since 04.11.2026.)
        for (const sg of segmentsOfRow(m)) {
          const cols = columnsOfBases(seq, sg.fromBase, sg.toBase)
          if (!cols) continue
          const where = `${formatNumber(sg.refFrom)}-${formatNumber(sg.refTo)}`
          markers.push(
            <div key={`seg${cols[0]}`} className={`align-seg align-seg--${sg.kind}`}
              style={{ position: 'absolute', left: cols[0] * CH_PX, width: (cols[1] - cols[0] + 1) * CH_PX, top: 0, height: ROW_H }}
              title={sg.kind === 'inverted'
                ? `Inverted relative to the construct (${where})`
                : `Matches the construct at ${where}${sg.strand === -1 ? ' (reverse strand)' : ''}`}>
              <span className="align-seg__label">{sg.kind === 'inverted' ? 'inverted' : 'elsewhere'}</span>
            </div>,
          )
        }
        return { first, last, seam, markers }
      }))
    }
    return byCluster
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [clusteringData, CH_PX])

  const onOverviewFeatureHover = useCallback((feat: Feature | null, x: number, y: number) => {
    setTooltip(feat ? { feat, x, y } : null)
  }, [])

  // Issue #231: clicking a feature in the Feature track (or Overview) selects its exact column span
  // across the reference and every aligned clone; clicking the same feature again clears the selection.
  const selectFeatureColumns = useCallback((
    cluster: { collapseKey: string; members: readonly unknown[]; filteredReference: string },
    feat: Feature,
  ) => {
    const next = selectionForFeature(cluster.collapseKey, cluster.members.length, cluster.filteredReference, feat)
    if (!next) return
    setSel((cur) => (isSameAlignSelection(cur, next) ? null : next))
    rootRef.current?.focus({ preventScroll: true })
  }, [])

  const clusterSeqLen = mc?.filteredReference.length ?? seqLen
  // Keyed on the reference row ITSELF: the collapse key is the same string for every alignment
  // ("alignment:0"), so a new alignment without a remount kept the previous ruler (review 2026-11-03).
  const alignedToRefForRuler = useMemo<number[]>(() => {
    if (!mmReference) return []
    let refPos = 0
    return [...mmReference].map(ch => ch === '-' ? -1 : ++refPos)
  }, [mmReference])

  // THE NAME COLUMN DOES NOT FOLLOW THE VIEW: rebuilt only when what it shows changes (rows, open
  // traces, the feature track's height), not on every move of the column window ("Scroll performance").
  const trackHeightsKey = groupData.map((g) => g.featureTrackH).join(',')
  const nameColumn = useMemo(() => (
    groupData.map(({ a, laneCount, featureTrackH, clusterData }) => {
      const isActive = a.id === activeAlignmentId
      const multi = clusterData.length > 1
      const activeClusterInGroup = clusterData.find(c => c.collapseKey === activeClusterKey) ?? clusterData[0]
      const cluster = activeClusterInGroup
      const ci = clusterData.indexOf(cluster)
      return (
        <div key={a.id}>
          {multi && (
            <div className="flex gap-1 px-2" style={{ height: ROW_H, alignItems: 'center' }}>
              {clusterData.map((c, idx) => {
                const isTab = c.collapseKey === cluster.collapseKey
                return (
                  <button key={c.collapseKey}
                    onClick={() => { setActiveAlignmentId(a.id); setActiveClusterKey(c.collapseKey) }}
                    style={{
                      fontSize: 10, fontWeight: isTab ? 700 : 500, borderRadius: 4,
                      padding: '2px 8px', cursor: 'pointer',
                      background: isTab ? 'rgba(45,212,191,0.18)' : 'rgba(45,212,191,0.06)',
                      color: isTab ? '#2DD4BF' : '#4b6c6a',
                      border: isTab ? '1px solid rgba(45,212,191,0.5)' : '1px solid rgba(45,212,191,0.15)',
                    }}
                  >
                    {`Cluster ${idx + 1}`}
                    <span style={{ opacity: 0.6, marginLeft: 4 }}>{c.members.length} seq</span>
                  </button>
                )
              })}
            </div>
          )}

          <div>
            {/* Feature track header */}
            {laneCount > 0 && (
              <div className="flex items-center gap-2 border-b border-slate-800/50"
                style={{ height: featureTrackH, paddingLeft: 24, paddingRight: 8, borderLeft: '3px solid rgba(45,212,191,0.2)' }}>
                <button onClick={() => setShowFeatures(f => !f)}
                  className="text-slate-500 hover:text-slate-300 transition-colors leading-none shrink-0 text-[10px]"
                  title={showFeatures ? 'Hide features' : 'Show features'}
                >{showFeatures ? '▼' : '▶'}</button>
                <span className="text-[10px] uppercase tracking-widest text-slate-600 select-none">Features</span>
              </div>
            )}

            {/* Member rows, reference first — it is the baseline every read is coloured
                against. Selecting a cluster or another alignment is the tab strips' job; the
                row was briefly a selector too and its only observable effect was resetting
                the horizontal scroll (the effect on activeClusterKey), since the cluster it
                picked was already the shown one. */}
            {cluster.members.map((m, mi) => {
              const dpCount = doublePeaksByCluster.get(cluster.collapseKey)?.[mi]?.length ?? 0
              return (
              <div key={m.id} style={readGroupStyle(m.isRef)}>
                {/* The chromatogram sits ABOVE its read (as in SeqMan and every trace viewer);
                    the arrow says so by pointing up while it is open. */}
                {chromExpanded(m) && (
                  <div style={{
                    height: CHROM_H,
                    background: CHROM_BG,
                    borderLeft: '3px solid rgba(45,212,191,0.45)',
                  }} />
                )}
                <div
                  className="flex items-center gap-1.5"
                  style={{
                    height: ROW_H,
                    paddingLeft: 20, paddingRight: 8,
                    borderBottom: '1px solid rgba(148,163,184,0.1)',
                    borderLeft: m.isRef
                      ? `3px solid ${isActive ? 'rgba(99,102,241,0.7)' : 'rgba(99,102,241,0.4)'}`
                      : '3px solid rgba(45,212,191,0.18)',
                    ...(m.isRef ? { background: 'rgba(99,102,241,0.10)' } : {}),
                  }}>
                  {m.isRef && (
                    <span style={{
                      fontSize: 8, fontWeight: 800, letterSpacing: '0.06em',
                      background: '#6366f1', color: '#fff',
                      borderRadius: 3, padding: '1px 4px', lineHeight: 1.5, flexShrink: 0,
                    }}>REF</span>
                  )}
                  {hasChromatogram(m) && (
                    <button
                      onClick={() => toggleChrom(m.id)}
                      style={{
                        fontSize: 8, color: expandedChromIds.has(m.id) ? '#2DD4BF' : '#475569',
                        cursor: 'pointer', background: 'none', border: 'none',
                        padding: '0 2px', flexShrink: 0, lineHeight: 1,
                      }}
                      title="Toggle chromatogram"
                    >
                      {/* Up while open: the trace opens ABOVE the read (2026-09-27 — the
                          old ▼ pointed away from it, which made several open reads unreadable). */}
                      {expandedChromIds.has(m.id) ? '▲' : '▶'}
                    </button>
                  )}
                  <div className="flex flex-col justify-center min-w-0 flex-1">
                    <div className="flex items-center gap-1">
                      <span className="text-xs font-medium truncate"
                        style={{ color: m.isRef ? '#818cf8' : '#cbd5e1' }}
                        title={m.name}>{m.name}</span>
                      {!m.isRef && (m as { isReversed?: boolean }).isReversed && (
                        <span
                          title="Reverse complement: read aligned as the reverse complement"
                          style={{
                            fontSize: 8, fontWeight: 700,
                            background: 'rgba(234,179,8,0.2)', color: '#eab308',
                            borderRadius: 2, padding: '1px 3px', flexShrink: 0,
                          }}
                        >RC</span>
                      )}
                    </div>
                    {m.isRef ? (
                      // What the window is read for: how many positions the reads disagree
                      // with this construct at. It sits on the reference row because the
                      // reference is what they are compared against.
                      <span className="truncate" style={SUMMARY_LINE}
                        title="Positions at which all covering reads differ from the construct">
                        <span style={SUMMARY_LEAD}>{cluster.variantCount} difference{cluster.variantCount !== 1 ? 's' : ''}</span>
                        {` · ${cluster.members.length - 1} read${cluster.members.length - 1 !== 1 ? 's' : ''}`}
                        {multi ? ` · cluster ${ci + 1}` : ''}
                      </span>
                    ) : (
                      <span
                        className="truncate"
                        style={SUMMARY_LINE}
                        title="Identity, mismatches and gaps relative to the construct"
                      >
                        {m.identity != null && (
                          <span style={SUMMARY_LEAD}>{formatIdentityPercent(m.identity, (m.mismatches ?? 0) + (m.gaps ?? 0) > 0)} % identical</span>
                        )}
                        {m.mismatches != null
                          ? `${m.identity != null ? ' · ' : ''}${m.mismatches} mismatch${m.mismatches === 1 ? '' : 'es'} · ${m.gaps} gap${m.gaps === 1 ? '' : 's'}`
                          : null}
                        {dpCount > 0 && (
                          <span
                            style={{ color: '#F0E442', fontWeight: 600 }}
                            title={`${dpCount} potential double peak${dpCount === 1 ? '' : 's'} at >= ${dpSettings.thresholdPct}% secondary peak height`}
                          >
                            {` · ${dpCount} double peak${dpCount === 1 ? '' : 's'}`}
                          </span>
                        )}
                      </span>
                    )}
                  </div>
                  {/* One switch for the trimmed ends, drawn in place at both ends of the trace */}
                  {chromExpanded(m) && (() => {
                    const trd = traceMap.get(m.id)!
                    const nTrim = (trd.preTrimPeaks?.length ?? 0) + (trd.postTrimPeaks?.length ?? 0)
                    if (!nTrim) return null
                    const on = trimShownIds.has(m.id)
                    return (
                      <button
                        onClick={() => toggleTrim(m.id)}
                        style={{
                          fontSize: 9, flexShrink: 0, cursor: 'pointer', borderRadius: 3, padding: '0 4px',
                          color: on ? '#f59e0b' : '#64748b',
                          background: on ? 'rgba(245,158,11,0.12)' : 'none',
                          border: `1px solid ${on ? 'rgba(245,158,11,0.5)' : 'rgba(100,116,139,0.4)'}`,
                        }}
                        title={`${on ? 'Hide' : 'Show'} ${nTrim} low-quality bases trimmed from the read ends`}
                      >trimmed</button>
                    )
                  })()}
                </div>
              </div>
              )
            })}
          </div>
        </div>
      )
    })
  // eslint-disable-next-line react-hooks/exhaustive-deps
  ), [clusteringData, trackHeightsKey, activeAlignmentId, activeClusterKey, showFeatures, expandedChromIds, trimShownIds, traceMap, doublePeaksByCluster, dpSettings.thresholdPct])

  // The empty case, AFTER the last hook (see above).
  if (alignments.length === 0 || !activeAlignment) return null

  const totalSeqs = alignments.reduce((sum, a) => sum + 1 + a.queries.length, 0)

  // ── Phase 1: render a row's bases as positioned column cells on the exact x(col) grid ──
  // Every cell is absolutely positioned at left = col * CH_PX, width = CH_PX. No text-flow /
  // letterSpacing → glyphs share the identical grid as the ruler, coverage and chromatogram.
  // Only columns inside the virtualization window [view.start, view.end] are rendered, in blocks of
  // CHUNK columns that React skips while they stay in view (RowChunk, "Scroll performance" above).
  const renderRowCells = (
    seq: string,
    isReference: boolean,
    reference: string,
    qMap: Map<number, number> | null,
    geo: RowGeometry,
  ): React.ReactNode[] => {
    const out: React.ReactNode[] = [...geo.markers]
    const last = Math.min(seq.length - 1, view.end)
    for (let from = Math.max(0, view.start); from <= last; from += CHUNK) {
      out.push(
        <RowChunk key={`c${from}`} seq={seq} reference={reference} isReference={isReference} qMap={qMap}
          from={from} to={Math.min(last, from + CHUNK - 1)} chPx={CH_PX}
          first={geo.first} last={geo.last} seam={geo.seam} letters={lettersFit} />,
      )
    }
    return out
  }

  // The rows a selection reads from: per group the cluster on screen, as drawn (filtered columns).
  for (const { clusterData } of groupData) {
    const cluster = clusterData.find(c => c.collapseKey === activeClusterKey) ?? clusterData[0]
    selSourceRef.current.set(cluster.collapseKey, {
      rows: cluster.members.map((m, mi) => ({ name: m.name, seq: cluster.filteredMemberSeqs[mi] })),
      reference: cluster.filteredReference,
    })
  }

  return (
    // THE ROOT'S LAYOUT IS INLINE, NOT CLASSES (2026-09-27). The subset scopes every utility as
    // `.align-view .x` — a DESCENDANT of .align-view — and this element IS .align-view, so its own
    // `h-full flex flex-col relative` never applied: the panel grew with its content instead of
    // filling the window, and the Overview strip scrolled away at the bottom (extremely
    // important: it stays fixed at the bottom edge). Bounded, the rows scroll INSIDE and the
    // header and the Overview stay put.
    <div className="align-view" ref={rootRef} tabIndex={-1} onKeyDown={onRootKeyDown} style={{
      background: PANEL_BG, height: '100%', minHeight: 0, display: 'flex', flexDirection: 'column', position: 'relative', outline: 'none',
    }}>
      <style>{`
        .align-view .aln-canvas { position: absolute; top: 0; display: block; pointer-events: none; }
        .align-view .aln-tip { position: absolute; top: 0; height: ${ROW_H}px; }
        .align-view .aln-name-border { flex: 0 0 5px; cursor: col-resize; background: #1e293b; }
        .align-view .aln-name-border:hover { background: #64748b; }
        .seq-scroll::-webkit-scrollbar { height: 18px; width: 14px; }
        .seq-scroll::-webkit-scrollbar-corner { background: #090b13; }
        .seq-scroll::-webkit-scrollbar-track { background: #090b13; }
        .seq-scroll::-webkit-scrollbar-thumb { background: #334155; border-radius: 4px; border: 3px solid #090b13; }
        .seq-scroll::-webkit-scrollbar-thumb:hover { background: #475569; }
      `}</style>
      <span
        ref={measureRef}
        aria-hidden
        style={{
          position: 'absolute', visibility: 'hidden', pointerEvents: 'none',
          fontFamily: 'monospace', fontSize: 13, whiteSpace: 'pre',
          top: 0, left: 0,
        }}
      >{'A'.repeat(100)}</span>

      {/* Header */}
      <div
        className="flex items-center gap-3 px-4 py-2 border-b border-slate-800 shrink-0"
        style={{ background: '#0d0f1c' }}
      >
        {headerLeft !== undefined ? (
          // The pills take whatever width is left and scroll sideways when there are many, so the
          // controls on the right can never be pushed out of the window.
          <div className="flex items-center gap-1.5 flex-1 min-w-0"
            style={{ overflowX: 'auto', scrollbarWidth: 'thin', paddingBottom: 1 }}>
            {headerLeft}
          </div>
        ) : (
          <>
            <span className="text-sm font-semibold text-slate-300">Alignment</span>
            {/* COLUMNS, not bp: the alignment is wider than the construct by however many bases the
                reads insert (4487 columns for a 4476 bp pDC070). Calling that "bp" invited the reader
                to check it against the construct's length and find it wrong. */}
            <span className="text-xs text-slate-600">{seqLen} columns · {totalSeqs} seq.</span>
            <div className="flex items-center gap-4 ml-3 text-[11px] text-slate-500">
              <span className="flex items-center gap-1.5">
                <span className="inline-block w-4 h-3 rounded-sm" style={{ background: '#D55E00' }} />Mismatch
              </span>
              <span className="flex items-center gap-1.5">
                <span className="inline-block w-4 h-3 rounded-sm" style={{ background: '#CC79A7' }} />Gap
              </span>
              <span className="flex items-center gap-1.5">
                <span className="inline-block w-4 h-3 rounded-sm bg-slate-700" />Match
              </span>
            </div>
            <div className="flex-1" />
          </>
        )}

        <div className="flex items-center gap-3 shrink-0">

        {sel && (() => {
          const src = selSourceRef.current.get(sel.key)
          const n = src ? selectedBaseCount(src.rows, sel) : 0
          const range = src ? constructRange(src.reference, sel.c0, sel.c1) : null
          return (
            <button type="button" className="bp3-button bp3-intent-primary bp3-small" onClick={() => void copySelection()}
              title={`${range ? `Construct ${formatNumber(range[0])}-${formatNumber(range[1])}` : 'Inserted bases only'}, ${sel.r1 - sel.r0 + 1} ${sel.r1 > sel.r0 ? 'rows (FASTA)' : 'row'} (Ctrl+C; Escape clears)`}>
              Copy {formatNumber(n)} {n === 1 ? 'base' : 'bases'}
            </button>
          )
        })()}
        {sel && (
          // R61 (UI prototype 28.11.2026): with a selection, Copy is the one blue next step; BLAST is the other way out, normal look.
          <button type="button" className="bp3-button bp3-small" onClick={blastSelection}
            title="BLAST the selected bases at NCBI (opens in the browser); several rows are sent as one query per row">
            BLAST
          </button>
        )}

        {/* N5 / R61 (UI prototype 28.11.2026): the one export carries the result out of the window, so it is a button (#50, #54), and
            blue as the next step of the module while nothing is selected; with a selection, Copy is that step. It was 11 px grey text. */}
        <button type="button" onClick={() => exportFasta(activeAlignment)}
          className={sel || !exportIsNextStep ? 'bp3-button bp3-small bp3-icon-export' : 'bp3-button bp3-intent-primary bp3-small bp3-icon-export'}
          title="Export the active alignment as FASTA">Export FASTA</button>
        {/* No Save here (2026-09-27): an alignment window is saved like any document, with
            Save / Save As in the top bar — see align/alignSession.ts. */}

        {/* Zoom (issue #170: tiny, in faint grey and nearly invisible, although very important): the app's own
            Blueprint buttons with the magnifier icons and the percentage in full contrast, not 11 px slate-600 text. */}
        <div className="bp3-button-group" role="group" aria-label="Zoom" style={{ alignItems: 'center' }}>
          <button type="button" onClick={() => zoomStep(-1)}
            className="bp3-button bp3-icon-zoom-out" aria-label="Zoom out" title="Zoom out (Ctrl+Scroll)" />
          <span title="Ctrl+Scroll: zoom · Shift+Scroll: horizontal · letters are drawn from 100 %"
            style={{ minWidth: 56, textAlign: 'center', fontSize: 13, fontWeight: 600, color: '#e8ecf2', fontVariantNumeric: 'tabular-nums', userSelect: 'none' }}>
            {Math.round(zoom * 100)}%
          </span>
          <button type="button" onClick={() => zoomStep(1)}
            className="bp3-button bp3-icon-zoom-in" aria-label="Zoom in" title="Zoom in (Ctrl+Scroll)" />
        </div>
        <button
          ref={settingsBtnRef}
          type="button"
          className="bp3-button bp3-small bp3-icon-cog"
          aria-label="Alignment settings"
          aria-expanded={settingsOpen}
          title={`Alignment settings (double-peak flagging: ${dpSettings.enabled ? `on, ${dpSettings.thresholdPct}%` : 'off'})`}
          onClick={toggleSettingsPopover}
        />
        {/* No "x" here: it called a no-op (the window holds one alignment and closes with its own
            title-bar button), so it was a close button that did nothing (UX review 09.10.2026). */}
        </div>
      </div>

      {/* THE TAB STRIP IS GONE (2026-09-27). It listed the open alignments with an "x" each
          and a "+" to start another — in this app a window holds exactly one alignment, so the row
          only said the construct's name again and offered a "+" that could not open anything. */}
      {/* Content */}
      <div className="flex flex-1 overflow-hidden">

        {/* Left: name column */}
        {/* The names follow the rows' vertical scroll (onSeqScroll); a wheel over the names scrolls
            the rows too — it had nothing to scroll while the panel was unbounded. */}
        <div ref={nameScrollRef} onWheel={(e) => { if (seqScrollRef.current && !e.ctrlKey) seqScrollRef.current.scrollTop += e.deltaY }}
          className="shrink-0 overflow-hidden"
          style={{ width: nameW, background: PANEL_BG }}>
          <div ref={nameInnerRef} style={{ willChange: 'transform' }}>
            <div style={{ height: RULER_H + COV_H }} />

            {nameColumn}
          </div>
        </div>
        {/* The border between names and rows, dragged to set the width of the name column. */}
        <div role="separator" aria-orientation="vertical" aria-label="Width of the name column" className="aln-name-border"
          title="Drag to resize" onMouseDown={onNameBorderDown} />

        {/* Right: sequence area */}
        <div ref={seqScrollRef} className="flex-1 overflow-auto seq-scroll"
          style={{ background: PANEL_BG }} onScroll={onSeqScroll}>
          <div style={{ padding: `0 12px 32px ${SEQ_PAD_L}px` }}>

            {/* Coverage bar (memoised: does not depend on the scroll position) */}
            <CoverageBar cov={mc?.coverage} chPx={CH_PX} width={clusterSeqLen * CH_PX} />

            {/* Ruler */}
            <Ruler alignedToRef={alignedToRefForRuler} chPx={CH_PX} width={clusterSeqLen * CH_PX} fromCol={view.start} toCol={view.end} />

            {/* Alignment groups */}
            {groupData.map(({ a, clusterData, featItems, laneCount, featureTrackH }) => {
              const multi = clusterData.length > 1
              const cluster = clusterData.find(c => c.collapseKey === activeClusterKey) ?? clusterData[0]
              return (
                <div
                  key={a.id}
                  ref={el => {
                    if (el) groupHeaderRefs.current.set(a.id, el)
                    else groupHeaderRefs.current.delete(a.id)
                  }}
                >
                  {multi && <div style={{ height: ROW_H }} />}

                  <div>
                    {/* Feature track */}
                    {laneCount > 0 && (
                      <div style={{ height: featureTrackH }} className="border-b border-slate-800/50">
                        {showFeatures && (
                          <svg width={cluster.filteredReference.length * CH_PX} height={featureTrackH} style={{ display: 'block' }}>
                            {featItems.map(({ feat, lane, x, w, idx }) => {
                              const y = lane * FEAT_LANE_H + 3, H = 14
                              const primer = isPrimer(feat)
                              const color = primer
                                ? (feat.strand === 1 ? '#F5C518' : feat.strand === -1 ? '#E53E3E' : '#CC79A7')
                                : featColor(feat.type, idx)
                              const ah = Math.min(9, w * 0.3)
                              const maxChars = Math.floor((primer ? w - ah : w) / 6) - 1
                              const textX = primer && feat.strand === -1 ? x + ah + 3 : x + 4
                              const shown = feat.label.length > maxChars ? feat.label.slice(0, Math.max(1, maxChars)) + '...' : feat.label
                              // how far the name can move along its bar before it would leave it at the far end
                              const room = Math.max(0, x + w - (primer && feat.strand !== -1 ? ah : 0) - 4 - textX - shown.length * FEAT_CHAR_W)
                              const featSel = selectionForFeature(cluster.collapseKey, cluster.members.length, cluster.filteredReference, feat)
                              const featIsSelected = isSameAlignSelection(sel, featSel)
                              return (
                                <g key={idx} style={{ cursor: 'pointer' }}
                                  data-aln-feature={feat.label}
                                  data-aln-feature-selected={featIsSelected ? 'true' : undefined}
                                  onClick={(e) => { e.stopPropagation(); selectFeatureColumns(cluster, feat) }}
                                  onMouseMove={(e) => setTooltip({ feat, x: e.clientX, y: e.clientY })}
                                  onMouseLeave={() => setTooltip(null)}>
                                  <rect x={x} y={y - 2} width={w} height={H + 4} fill="transparent" />
                                  {primer && w > ah + 2 ? (
                                    feat.strand === -1 ? (
                                      <>
                                        <polygon points={`${x},${y + H / 2} ${x + ah},${y} ${x + ah},${y + H}`} fill={color} opacity={0.9} />
                                        <rect x={x + ah} y={y} width={w - ah} height={H} fill={color} opacity={0.9} />
                                      </>
                                    ) : (
                                      <>
                                        <rect x={x} y={y} width={w - ah} height={H} fill={color} opacity={0.9} />
                                        <polygon points={`${x + w - ah},${y} ${x + w},${y + H / 2} ${x + w - ah},${y + H}`} fill={color} opacity={0.9} />
                                      </>
                                    )
                                  ) : (
                                    <>
                                      <rect x={x} y={y} width={w} height={H} fill={color} opacity={featIsSelected ? 1 : 0.8} rx={2}
                                        stroke={featIsSelected ? '#ffffff' : undefined} strokeWidth={featIsSelected ? 1.5 : undefined} />
                                      {feat.strand === -1 && w > 12 && (
                                        <polygon points={`${x},${y + H / 2} ${x + 6},${y} ${x + 6},${y + H}`} fill={color} opacity={0.9} />
                                      )}
                                    </>
                                  )}
                                  {featIsSelected && primer && (
                                    <rect x={x} y={y} width={w} height={H} fill="none" stroke="#ffffff" strokeWidth={1.5} rx={1} />
                                  )}
                                  {w > 20 && (
                                    <text className="aln-feat-name" x={textX} data-x={textX} data-room={room} y={y + H / 2} fontSize={8} fill="white"
                                      fontFamily="monospace" dominantBaseline="middle">
                                      {shown}
                                    </text>
                                  )}
                                </g>
                              )
                            })}
                          </svg>
                        )}
                      </div>
                    )}

                    {/* Member rows */}
                    {cluster.members.map((m, mi) => {
                      const rowDps = doublePeaksByCluster.get(cluster.collapseKey)?.[mi] ?? []
                      return (
                      <div key={m.id} data-aln-row={mi} data-aln-key={cluster.collapseKey} style={{
                        ...readGroupStyle(m.isRef),
                        // As wide as the sequence, not the viewport: a block inside the scroller is only
                        // viewport-wide, so the line between reads vanished as soon as one scrolled right.
                        width: cluster.filteredMemberSeqs[mi].length * CH_PX,
                      }}>
                        {chromExpanded(m) && (
                          <AlignedChromatogram
                            trace={traceMap.get(m.id)!}
                            alignedSeq={cluster.filteredMemberSeqs[mi]}
                            chPx={CH_PX}
                            baseIndices={(m as { baseIndices?: number[] }).baseIndices ?? []}
                            isReversed={(m as { isReversed?: boolean }).isReversed ?? false}
                            showTrimmed={trimShownIds.has(m.id)}
                            doublePeaks={rowDps}
                          />
                        )}
                        <div onMouseDown={(e) => onRowMouseDown(e, cluster.collapseKey, mi)}
                          style={{
                            position: 'relative',
                            width: cluster.filteredMemberSeqs[mi].length * CH_PX,
                            height: ROW_H, fontFamily: 'monospace', cursor: 'text',
                            borderBottom: '1px solid rgba(148,163,184,0.1)',
                            ...(m.isRef ? {
                              background: 'rgba(99,102,241,0.10)',
                              borderTop: '1px solid rgba(99,102,241,0.15)',
                              borderBottom: '1px solid rgba(99,102,241,0.15)',
                            } : {}),
                          }}>
                          {renderRowCells(cluster.filteredMemberSeqs[mi], m.isRef, cluster.filteredReference, cluster.qualityMaps[mi],
                            rowGeometry.get(cluster.collapseKey)![mi])}
                          {rowDps.length > 0 && rowDps.filter((h) => h.col >= view.start && h.col <= view.end).map((hit) => (
                            <span
                              key={`dp${hit.col}`}
                              data-aln-double-peak={hit.col}
                              title={`Double peak: ${formatDoublePeakLabel(hit)}`}
                              style={{
                                position: 'absolute',
                                left: hit.col * CH_PX,
                                width: Math.max(2, CH_PX),
                                top: 0,
                                height: ROW_H,
                                borderTop: '2.5px solid #F0E442',
                                borderBottom: '2.5px solid #F0E442',
                                background: 'rgba(240,228,66,0.14)',
                                boxSizing: 'border-box',
                              }}
                            />
                          ))}
                          {sel && sel.key === cluster.collapseKey && mi >= sel.r0 && mi <= sel.r1 && (
                            <div aria-hidden style={{
                              position: 'absolute', top: 0, height: ROW_H, left: sel.c0 * CH_PX, width: (sel.c1 - sel.c0 + 1) * CH_PX,
                              background: 'rgba(96,165,250,0.30)', boxShadow: 'inset 0 0 0 1px rgba(147,197,253,0.9)', pointerEvents: 'none',
                            }} />
                          )}
                        </div>
                      </div>
                      )
                    })}
                  </div>
                </div>
              )
            })}
          </div>
        </div>
      </div>

      {/* Mini-Map strip */}
      <div className="shrink-0 flex flex-col" style={{ background: '#090b13' }}>
        <div
          className="shrink-0 flex items-center justify-center border-t border-slate-800 hover:border-slate-500 transition-colors"
          style={{ height: 6, cursor: 'ns-resize' }}
          onMouseDown={handleMinimapResize}
        >
          <div style={{ width: 32, height: 2, borderRadius: 1, background: 'rgba(100,116,139,0.4)' }} />
        </div>

        <div className="flex flex-1 min-h-0">
          <div
            style={{ width: nameW + 5, flexShrink: 0, height: minimapHeight - 6 }}
            className="flex items-center justify-center border-r border-slate-800"
          >
            <span
              className="text-[11px] font-semibold uppercase tracking-widest text-slate-500 select-none"
              style={{ writingMode: 'vertical-rl', transform: 'rotate(180deg)' }}
            >Overview</span>
          </div>

          <MiniMap
            seqLen={mc?.filteredReference.length ?? 0}
            CH_PX={CH_PX}
            scrollRef={seqScrollRef}
            clusterReference={mmReference}
            clusterMembers={mmMembers}
            refFeatures={activeCluster?.refFeatures ?? []}
            height={minimapHeight - 6}
            onFeatureHover={onOverviewFeatureHover}
            onFeatureClick={mc ? (feat) => selectFeatureColumns(mc, feat) : undefined}
          />
        </div>
      </div>

      {/* Feature tooltip */}
      {tooltip && (
        <FeatureTooltip feat={tooltip.feat} clientX={tooltip.x} clientY={tooltip.y} ref={tooltipRef} />
      )}

      {/* Alignment settings popover (Issue #172: chromatogram double-peak flagging) */}
      {settingsOpen && createPortal(
        <div
          ref={settingsPopRef}
          className="bp3-dark"
          role="dialog"
          aria-label="Alignment settings"
          style={{
            position: 'fixed',
            left: settingsPos.left,
            top: settingsPos.top,
            width: 296,
            padding: 12,
            borderRadius: 6,
            background: CHROME_BG,
            border: `1px solid ${CHROME_BORDER}`,
            boxShadow: '0 10px 28px rgba(0,0,0,0.55)',
            color: CHROME_TEXT,
            fontSize: 12,
            zIndex: 100000,
            display: 'flex',
            flexDirection: 'column',
            gap: 10,
          }}
        >
          <div style={{ fontWeight: 600, fontSize: 12.5 }}>Chromatogram double peaks</div>
          <label style={{ display: 'flex', alignItems: 'center', gap: 8, cursor: 'pointer' }}>
            <input
              type="checkbox"
              checked={dpSettings.enabled}
              onChange={(e) => updateDpSettings({ ...dpSettings, enabled: e.target.checked })}
            />
            <span>Flag double peaks in Overview and reads</span>
          </label>
          <label style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8, opacity: dpSettings.enabled ? 1 : 0.55 }}>
            <span>Secondary peak threshold</span>
            <span style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>
              <NumberInput
                className="bp3-input bp3-small"
                aria-label="Secondary peak threshold (%)"
                style={{ width: 64, textAlign: 'right' }}
                disabled={!dpSettings.enabled}
                value={dpSettings.thresholdPct}
                min={MIN_DOUBLE_PEAK_THRESHOLD_PCT}
                max={MAX_DOUBLE_PEAK_THRESHOLD_PCT}
                onCommit={(v) => updateDpSettings({ ...dpSettings, thresholdPct: Math.round(v) })}
              />
              <span>%</span>
            </span>
          </label>
          <div style={{ color: CHROME_MUTED, fontSize: 11, lineHeight: 1.4 }}>
            Flags peaks where the second-highest dye channel reaches at least {dpSettings.thresholdPct}% of the primary peak inside trimmed Sanger reads (.ab1).
          </div>
          {(() => {
            const totalDp = mc ? (doublePeaksByCluster.get(mc.collapseKey) ?? []).reduce((s, arr) => s + arr.length, 0) : 0
            const hasAnyTrace = mc ? mc.members.some((m) => !m.isRef && hasChromatogram(m)) : false
            return (
              <div style={{ fontSize: 11, color: totalDp > 0 ? '#F0E442' : CHROME_MUTED }}>
                {!hasAnyTrace
                  ? 'No chromatogram traces (.ab1) in this alignment.'
                  : dpSettings.enabled
                    ? `${formatNumber(totalDp)} double peak${totalDp === 1 ? '' : 's'} flagged in this alignment.`
                    : 'Double-peak flagging is off.'}
              </div>
            )
          })()}
        </div>,
        document.body,
      )}
    </div>
  )
}
