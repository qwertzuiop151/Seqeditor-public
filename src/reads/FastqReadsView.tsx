// The reads window: what a FASTQ file opens as (11.11.2026).
//
// On the first version, which opened read 1 of 91,641 in a sequence window with the editor's
// chromatogram track as the quality display: there was no way to choose the read to look at, and the quality
// display looked bad; better to take the display, or design elements, of the existing
// modules, e.g. the alignment. So this window is built from the alignment panel's parts:
// one row per read, the name column on the left with a line of figures under the name, the bases on
// the panel's grid in the panel's font and grey (align/view/rowText.ts), its ruler, its zoom control,
// its dark ground, and the frame of its reference row for the read that is selected.
//
// A file may hold 10^5 reads, so nothing here is one element per read or per base: the bases, the
// quality and the ruler of the rows in view are drawn on ONE canvas pinned to the viewport, and the
// name column renders only the rows in view. The scroll container is as large as the whole list, so
// scrolling is the browser's own.
//
// THE QUALITY OF A BASE IS A NARROW COLOUR STRIP UNDER THE BASES, AND IT CAN BE SWITCHED OFF.
// Chosen on 11.11.2026 from four looks rendered side by side (bars in three colours, grey
// bars, this strip, coloured letters without a track): look C, with a switch to turn the colour strip
// off. The other three and the switch between them are deleted.
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import type { FastqRecord } from '../io/fastq'
import type { ToolResultApi } from '../tools/toolTypes'
import { toolHeader, toolMuted } from '../tools/toolWindowStyles'
import { formatBp, formatNumber } from '../util/formatNumber'
import { PANEL_BG, RULER_H, fmtPos, qLabel, rulerStep } from '../align/view/alignment-utils'
import { COLOR_REF, ROW_FONT, ROW_H, rowFontMetrics } from '../align/view/rowText'
import { useNonPassiveWheel } from '../map/useNonPassiveWheel'
import { readString, writeString } from '../util/localStore'
import {
  basesHitsInRead, filterReads, orderReads, readAsFasta, readFileName, readQueryKind, readStats, shownSelection,
  type ReadSort, type ReadSortKey,
} from './fastqReadsModel'

export const FASTQ_READS_KIND = 'fastq-reads'

export interface FastqReadsPayload {
  fileName: string
  records: FastqRecord[]
}

/** Height the quality strip adds to a row, px (the strip itself is 6 px; see the note at the top). */
const QUALITY_STRIP_H = 8
/** Whether the strip is shown: remembered across windows and sessions, on unless switched off. */
export const QUALITY_STRIP_KEY = 'seqeditor.fastqReads.qualityStrip.v1'

// The three quality classes are the alignment panel's own (`qLabel`: High from 30, Medium from 20),
// in the colours of its coverage bar (green, orange, red).
const Q_HIGH = '#22c55e', Q_MEDIUM = '#f97316', Q_LOW = '#ef4444'
const qColor = (q: number) => (q >= 30 ? Q_HIGH : q >= 20 ? Q_MEDIUM : Q_LOW)

const NAME_W = 320
const ROW_LINE = 'rgba(148,163,184,0.45)'
const SELECTED_LINE = 'rgba(99,102,241,0.55)'
const SELECTED_BG = 'rgba(99,102,241,0.10)'
const HIT_BG = 'rgba(250,204,21,0.28)'
const RULER_COLOR = '#4a5568'

const SORTS: { key: ReadSortKey; label: string }[] = [
  { key: 'file', label: 'File order' },
  { key: 'length', label: 'Length' },
  { key: 'meanQ', label: 'Mean quality' },
]

interface DrawArgs {
  records: FastqRecord[]
  order: Int32Array
  selected: number | null
  query: string
  showQuality: boolean
  chPx: number
  rowH: number
  scrollTop: number
  scrollLeft: number
  width: number
  height: number
  showLetters: boolean
}

/** The rows in view: ruler, per-base quality and bases. `width` / `height` are the canvas in CSS px. */
function drawReads(ctx: CanvasRenderingContext2D, a: DrawArgs) {
  const { records, order, chPx, rowH, scrollTop, scrollLeft, width, height } = a
  ctx.clearRect(0, 0, width, height)
  const { asc, desc } = rowFontMetrics(ctx)
  const firstRow = Math.max(0, Math.floor(scrollTop / rowH))
  const lastRow = Math.min(order.length - 1, Math.floor((scrollTop + height - RULER_H) / rowH))
  const firstCol = Math.max(0, Math.floor(scrollLeft / chPx))
  const lastColInView = Math.ceil((scrollLeft + width) / chPx)
  const boxTop = (ROW_H - (asc + desc)) / 2

  for (let r = firstRow; r <= lastRow; r++) {
    const idx = order[r]
    const rec = records[idx]
    const top = RULER_H + r * rowH - scrollTop
    const isSelected = idx === a.selected
    if (isSelected) {
      ctx.fillStyle = SELECTED_BG
      ctx.fillRect(0, top, width, rowH)
    }
    ctx.fillStyle = isSelected ? SELECTED_LINE : ROW_LINE
    ctx.fillRect(0, top + rowH - 2, width, 2)

    const seq = rec.sequence
    const qual = rec.quality
    const lastCol = Math.min(seq.length - 1, lastColInView)
    if (lastCol < firstCol) continue

    // where a bases query lies in this read
    if (a.showLetters) {
      for (const hit of basesHitsInRead(seq, a.query)) {
        if (hit.end <= firstCol || hit.start > lastCol) continue
        ctx.fillStyle = HIT_BG
        ctx.fillRect(hit.start * chPx - scrollLeft, top + boxTop - 2, (hit.end - hit.start) * chPx, asc + desc + 4)
      }
    }

    // the quality strip under the letters: one path per class
    if (a.showQuality) {
      for (const cls of [Q_HIGH, Q_MEDIUM, Q_LOW]) {
        ctx.beginPath()
        for (let c = firstCol; c <= lastCol; c++) {
          if (qColor(qual.charCodeAt(c) - 33) !== cls) continue
          ctx.rect(c * chPx - scrollLeft, top + ROW_H - 2, chPx, QUALITY_STRIP_H - 2)
        }
        ctx.globalAlpha = 0.7
        ctx.fillStyle = cls
        ctx.fill()
        ctx.globalAlpha = 1
      }
    }

    // the bases, on the alignment panel's grid
    if (a.showLetters) {
      ctx.font = ROW_FONT
      ctx.textAlign = 'center'
      ctx.textBaseline = 'alphabetic'
      ctx.fillStyle = COLOR_REF
      const baseline = top + boxTop + asc
      for (let c = firstCol; c <= lastCol; c++) ctx.fillText(seq[c], c * chPx + chPx / 2 - scrollLeft, baseline)
    }
  }

  // the ruler, over the rows: base numbers of the read
  ctx.fillStyle = PANEL_BG
  ctx.fillRect(0, 0, width, RULER_H)
  const step = rulerStep(chPx)
  ctx.font = '10px monospace'
  ctx.textAlign = 'center'
  ctx.textBaseline = 'top'
  ctx.fillStyle = RULER_COLOR
  const firstTick = Math.max(step, Math.ceil((firstCol + 1) / step) * step)
  for (let p = firstTick; p <= lastColInView + 1; p += step) {
    const x = (p - 0.5) * chPx - scrollLeft
    ctx.fillRect(x - 0.5, 0, 1, 6)
    ctx.fillText(fmtPos(p, step), x, 8)
  }
  ctx.fillStyle = 'rgba(148,163,184,0.25)'
  ctx.fillRect(0, RULER_H - 1, width, 1)
}

export default function FastqReadsView({ payload, api }: { payload: FastqReadsPayload; api: ToolResultApi }) {
  const { records, fileName } = payload
  const stats = useMemo(() => readStats(records), [records])

  const [showQuality, setShowQuality] = useState(() => readString(QUALITY_STRIP_KEY, 'on') !== 'off')
  const toggleQuality = (on: boolean) => {
    setShowQuality(on)
    writeString(QUALITY_STRIP_KEY, on ? 'on' : 'off')
  }
  const rowH = ROW_H + (showQuality ? QUALITY_STRIP_H : 0) + 2

  const [text, setText] = useState('')
  const [query, setQuery] = useState('')
  // The list is filtered once typing pauses: a bases query reads every read of the file.
  useEffect(() => {
    const t = window.setTimeout(() => setQuery(text), 180)
    return () => window.clearTimeout(t)
  }, [text])
  const [sort, setSort] = useState<ReadSort>({ key: 'file', ascending: true })
  const kept = useMemo(() => filterReads(records, query), [records, query])
  const order = useMemo(() => orderReads(stats, kept, sort), [stats, kept, sort])
  const maxLength = useMemo(() => {
    let m = 0
    for (let i = 0; i < order.length; i++) if (stats.length[order[i]] > m) m = stats.length[order[i]]
    return m
  }, [order, stats])

  const [chosen, setSelected] = useState<number | null>(records.length ? 0 : null)
  // what the actions act on: the chosen read only while the list shows it
  const selected = useMemo(() => shownSelection(chosen, kept), [chosen, kept])

  // ── geometry ─────────────────────────────────────────────────────────────────────────────────
  const scrollRef = useRef<HTMLDivElement>(null)
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const [viewport, setViewport] = useState({ w: 0, h: 0 })
  const [scroll, setScroll] = useState({ top: 0, left: 0 })
  const [zoom, setZoom] = useState(1)
  const [baseCharPx, setBaseCharPx] = useState(13 * 0.6)
  const chPx = baseCharPx * zoom
  const seqW = Math.max(0, viewport.w - NAME_W)

  useLayoutEffect(() => {
    const ctx = canvasRef.current?.getContext('2d')
    if (ctx) setBaseCharPx(rowFontMetrics(ctx).adv)
  }, [])

  useLayoutEffect(() => {
    const el = scrollRef.current
    if (!el) return
    const measure = () => setViewport((v) => (v.w === el.clientWidth && v.h === el.clientHeight ? v : { w: el.clientWidth, h: el.clientHeight }))
    measure()
    const ro = new ResizeObserver(measure)
    ro.observe(el)
    return () => ro.disconnect()
  }, [])

  const raf = useRef<number | null>(null)
  const onScroll = useCallback(() => {
    if (raf.current != null) return
    raf.current = requestAnimationFrame(() => {
      raf.current = null
      const el = scrollRef.current
      if (el) setScroll((s) => (s.top === el.scrollTop && s.left === el.scrollLeft ? s : { top: el.scrollTop, left: el.scrollLeft }))
    })
  }, [])
  useEffect(() => () => { if (raf.current != null) cancelAnimationFrame(raf.current) }, [])

  // A new list starts at its top (the read under the old scroll position is another one now).
  useEffect(() => {
    const el = scrollRef.current
    if (el) el.scrollTop = 0
  }, [kept, sort])

  // ── zoom: the panel's control and steps; the base under the pointer (or the centre) stays put ──
  const zoomRef = useRef(zoom)
  zoomRef.current = zoom
  const pendingAnchor = useRef<{ base: number; x: number } | null>(null)
  const applyZoom = useCallback((delta: number, mouseX?: number) => {
    const el = scrollRef.current
    if (!el) return
    const current = zoomRef.current
    let next = Math.min(8, Math.max(0.25, current * (1 - delta * 0.002)))
    // 100 % is where the bases start to be drawn; a step across it lands on it first (as in the alignment panel)
    if ((current > 1 && next < 1) || (current < 1 && next > 1)) next = 1
    if (next === current) return
    const x = mouseX ?? Math.max(0, el.clientWidth - NAME_W) / 2
    pendingAnchor.current = { base: (el.scrollLeft + x) / (baseCharPx * current), x }
    setZoom(next)
  }, [baseCharPx])
  useLayoutEffect(() => {
    const el = scrollRef.current
    const a = pendingAnchor.current
    if (el && a) {
      el.scrollLeft = Math.max(0, a.base * chPx - a.x)
      pendingAnchor.current = null
      onScroll()
    }
  }, [chPx, onScroll])
  const wheel = useNonPassiveWheel(scrollRef, [])
  wheel.current = (e: WheelEvent) => {
    if (!(e.ctrlKey || e.metaKey)) return
    e.preventDefault()
    const el = scrollRef.current
    if (el) applyZoom(e.deltaY, e.clientX - el.getBoundingClientRect().left - NAME_W)
  }

  // ── drawing ──────────────────────────────────────────────────────────────────────────────────
  const canvasH = viewport.h
  const dpr = window.devicePixelRatio || 1
  useLayoutEffect(() => {
    const cv = canvasRef.current
    if (!cv || seqW <= 0 || canvasH <= 0) return
    const w = Math.round(seqW * dpr), h = Math.round(canvasH * dpr)
    if (cv.width !== w) cv.width = w
    if (cv.height !== h) cv.height = h
    const ctx = cv.getContext('2d')
    if (!ctx) return
    const t0 = performance.now()
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
    drawReads(ctx, {
      records, order, selected, query, showQuality, chPx, rowH,
      scrollTop: scroll.top, scrollLeft: scroll.left, width: seqW, height: canvasH, showLetters: zoom >= 1,
    })
    // read by dev/harness/ui-review-fastq-open.mjs: the cost of one redraw, ms
    ;(window as unknown as { __seqEditorFastqDrawMs?: number }).__seqEditorFastqDrawMs = performance.now() - t0
  }, [records, order, selected, query, showQuality, chPx, rowH, scroll, seqW, canvasH, zoom, dpr])

  // ── the rows in view, for the name column ────────────────────────────────────────────────────
  const firstRow = Math.max(0, Math.floor(scroll.top / rowH))
  const lastRow = Math.min(order.length - 1, Math.floor((scroll.top + Math.max(0, canvasH - RULER_H)) / rowH))
  const rows: number[] = []
  for (let r = firstRow; r <= lastRow; r++) rows.push(r)

  const rowAt = (clientY: number): number | null => {
    const el = scrollRef.current
    if (!el) return null
    const y = clientY - el.getBoundingClientRect().top - RULER_H
    if (y < 0) return null
    const r = Math.floor((el.scrollTop + y) / rowH)
    return r >= 0 && r < order.length ? r : null
  }

  // ── actions ──────────────────────────────────────────────────────────────────────────────────
  const openAsSequence = (idx: number) => api.openFile(readFileName(fileName, idx), readAsFasta(records[idx]))
  const copySequence = (idx: number) => {
    void navigator.clipboard
      .writeText(records[idx].sequence)
      .then(() => window.toastr?.success(`${formatBp(records[idx].sequence.length)} copied.`, 'Read'))
      .catch(() => window.toastr?.error('The clipboard could not be written.', 'Read'))
  }
  const moveSelection = (by: number) => {
    if (!order.length) return
    const at = selected == null ? -1 : order.indexOf(selected)
    const next = Math.min(order.length - 1, Math.max(0, at < 0 ? 0 : at + by))
    setSelected(order[next])
    const el = scrollRef.current
    if (!el) return
    const top = next * rowH
    if (top < el.scrollTop) el.scrollTop = top
    else if (top + rowH > el.scrollTop + el.clientHeight - RULER_H) el.scrollTop = top + rowH - (el.clientHeight - RULER_H)
  }
  const onKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === 'ArrowDown') { e.preventDefault(); moveSelection(1) }
    else if (e.key === 'ArrowUp') { e.preventDefault(); moveSelection(-1) }
    else if (e.key === 'PageDown') { e.preventDefault(); moveSelection(Math.max(1, rows.length - 1)) }
    else if (e.key === 'PageUp') { e.preventDefault(); moveSelection(-Math.max(1, rows.length - 1)) }
    else if (e.key === 'Enter' && selected != null) { e.preventDefault(); openAsSequence(selected) }
    else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'c' && selected != null && !window.getSelection()?.toString()) {
      e.preventDefault()
      copySequence(selected)
    }
  }

  // the base under the pointer, as the canvas tooltip (set on the element: no render per mouse move)
  const onCanvasMove = (e: React.MouseEvent<HTMLCanvasElement>) => {
    const cv = e.currentTarget
    const r = rowAt(e.clientY)
    const el = scrollRef.current
    if (r == null || !el) { cv.title = ''; return }
    const rec = records[order[r]]
    const col = Math.floor((el.scrollLeft + e.clientX - cv.getBoundingClientRect().left) / chPx)
    if (col < 0 || col >= rec.sequence.length) { cv.title = ''; return }
    const q = rec.quality.charCodeAt(col) - 33
    cv.title = `Base ${formatNumber(col + 1)}: ${rec.sequence[col]}, Q=${q} (${qLabel(q)})`
  }

  const queryKind = readQueryKind(query)
  const noSelection = 'Select a read first.'
  const contentW = Math.max(viewport.w, NAME_W + maxLength * chPx + 24)
  const contentH = Math.max(viewport.h, RULER_H + order.length * rowH)

  return (
    <div data-fastq-reads style={{ display: 'flex', flexDirection: 'column', height: '100%', background: PANEL_BG, color: '#e8ecf2', font: '13px system-ui, sans-serif' }}>
      <div style={{ ...toolHeader, flexWrap: 'wrap', alignItems: 'center', gap: 12 }}>
        <strong>{fileName}</strong>
        <span style={toolMuted}>
          {formatNumber(records.length)} read{records.length === 1 ? '' : 's'} · {formatBp(stats.bases)}
        </span>
        <button type="button" className="bp3-button bp3-small bp3-intent-primary" disabled={selected == null}
          title={selected == null ? noSelection : 'Open the selected read in a sequence window (Enter)'}
          onClick={() => selected != null && openAsSequence(selected)}>
          Open as sequence
        </button>
        <button type="button" className="bp3-button bp3-small bp3-intent-primary" disabled={selected == null}
          title={selected == null ? noSelection : 'Copy the bases of the selected read (Ctrl+C)'}
          onClick={() => selected != null && copySequence(selected)}>
          Copy sequence
        </button>
        <div className="bp3-input-group bp3-small" style={{ width: 300 }}>
          <span className="bp3-icon bp3-icon-search" />
          <input className="bp3-input bp3-small" style={{ width: '100%' }} placeholder="Filter by name or bases" aria-label="Filter reads by name or bases"
            value={text} onChange={(e) => setText(e.target.value)} />
        </div>
        {queryKind !== 'none' && (
          <span style={toolMuted} data-fastq-shown>
            {formatNumber(order.length)} of {formatNumber(records.length)} reads, {queryKind === 'bases' ? 'bases on either strand' : 'by name'}
          </span>
        )}
        <div className="bp3-button-group bp3-small" role="radiogroup" aria-label="Order of the reads">
          {SORTS.map((s) => {
            const on = sort.key === s.key
            return (
              <button key={s.key} type="button" role="radio" aria-checked={on}
                className={`bp3-button bp3-small${on ? ' bp3-intent-primary' : ''}`}
                title={on ? 'Reverse the order' : undefined}
                onClick={() => setSort(on ? { key: s.key, ascending: !sort.ascending } : { key: s.key, ascending: s.key === 'file' })}>
                {s.label}{on ? (sort.ascending ? ' ▲' : ' ▼') : ''}
              </button>
            )
          })}
        </div>
        <label style={{ display: 'flex', alignItems: 'center', gap: 6, cursor: 'pointer' }} title="Colour strip under the bases: green from Q30, orange Q20 to 29, red below Q20">
          <input type="checkbox" checked={showQuality} onChange={(e) => toggleQuality(e.target.checked)} />
          <span style={{ fontSize: 12 }}>Quality strip</span>
        </label>
        <div style={{ flex: 1 }} />
        <div className="bp3-button-group" role="group" aria-label="Zoom" style={{ alignItems: 'center' }}>
          <button type="button" onClick={() => applyZoom(100)} className="bp3-button bp3-icon-zoom-out" aria-label="Zoom out" title="Zoom out (Ctrl+Scroll)" />
          <span title="Ctrl+Scroll: zoom · Shift+Scroll: horizontal · bases are drawn from 100 %"
            style={{ minWidth: 56, textAlign: 'center', fontSize: 13, fontWeight: 600, color: '#e8ecf2', fontVariantNumeric: 'tabular-nums', userSelect: 'none' }}>
            {Math.round(zoom * 100)}%
          </span>
          <button type="button" onClick={() => applyZoom(-125)} className="bp3-button bp3-icon-zoom-in" aria-label="Zoom in" title="Zoom in (Ctrl+Scroll)" />
        </div>
      </div>

      <div ref={scrollRef} onScroll={onScroll} onKeyDown={onKeyDown} tabIndex={0} role="listbox" aria-label="Reads"
        style={{ flex: 1, minHeight: 0, overflow: 'auto', position: 'relative', outline: 'none' }}>
        <div style={{ width: contentW, height: contentH, position: 'relative' }}>
          {/* pinned to the viewport: the scroll container moves the numbers, this layer draws what they show */}
          <div style={{ position: 'sticky', top: 0, left: 0, width: viewport.w, height: viewport.h, overflow: 'hidden' }}>
            <canvas ref={canvasRef}
              style={{ position: 'absolute', left: NAME_W, top: 0, width: seqW, height: canvasH, display: 'block', cursor: 'default' }}
              onMouseMove={onCanvasMove}
              onMouseDown={(e) => { const r = rowAt(e.clientY); if (r != null) setSelected(order[r]) }}
              onDoubleClick={(e) => { const r = rowAt(e.clientY); if (r != null) openAsSequence(order[r]) }}
            />
            <div style={{ position: 'absolute', left: 0, top: 0, width: NAME_W, height: RULER_H, background: PANEL_BG, borderBottom: '1px solid rgba(148,163,184,0.25)', borderRight: '1px solid rgba(148,163,184,0.18)', boxSizing: 'border-box' }} />
            <div style={{ position: 'absolute', left: 0, top: RULER_H, width: NAME_W, bottom: 0, overflow: 'hidden', background: PANEL_BG, borderRight: '1px solid rgba(148,163,184,0.18)', boxSizing: 'border-box' }}>
              {rows.map((r) => {
                const idx = order[r]
                const rec = records[idx]
                const on = idx === selected
                return (
                  <div key={idx} role="option" aria-selected={on} tabIndex={-1} data-read-row={idx}
                    onClick={() => {
                      setSelected(idx)
                      // Keys go to the list, not to this row: the row unmounts once it scrolls out of view, and a focused row
                      // that unmounts hands focus to <body>, where arrow keys reach nothing (whole-app review, search-reads-designer-09).
                      scrollRef.current?.focus({ preventScroll: true })
                    }}
                    onDoubleClick={() => openAsSequence(idx)}
                    onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); setSelected(idx) } }}
                    style={{
                      position: 'absolute', left: 0, right: 0, top: r * rowH - scroll.top, height: rowH, boxSizing: 'border-box',
                      display: 'flex', flexDirection: 'column', justifyContent: 'center', gap: 2,
                      paddingLeft: 14, paddingRight: 10, cursor: 'pointer',
                      borderLeft: `3px solid ${on ? 'rgba(99,102,241,0.7)' : 'rgba(45,212,191,0.18)'}`,
                      borderBottom: `2px solid ${on ? SELECTED_LINE : ROW_LINE}`,
                      background: on ? SELECTED_BG : undefined,
                    }}>
                    <span title={rec.name} style={{ fontSize: 12, fontWeight: 500, color: on ? '#818cf8' : '#cbd5e1', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                      {rec.name || `read ${idx + 1}`}
                    </span>
                    <span style={{ fontSize: 11, color: COLOR_REF, fontVariantNumeric: 'tabular-nums', whiteSpace: 'nowrap' }}>
                      #{formatNumber(idx + 1)} · {formatBp(stats.length[idx])} · mean Q {stats.meanQ[idx].toFixed(1)}
                    </span>
                  </div>
                )
              })}
            </div>
          </div>
        </div>
      </div>
    </div>
  )
}
