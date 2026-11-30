// The "Linear map" window: the construct's sequence and annotations in the real Sequence View (EmbeddedSequenceView, a project rule) on the
// left, the list of annotations and the live slide on the right. A click on an annotation, in the view or in the list, puts it on the slide
// or takes it off; a name and a colour class can be set per annotation; Save PowerPoint writes the one-slide .pptx. Built from the standalone
// page approved on 2026-11-19 (the standalone tool linear-map-from-genbank), with its rules: the view is there for its LOOK only (no
// dialog on double-click, no right-click menu), the sequence view takes the whole left side, list over slide on the right, the list sorts.
// A shape per annotation (2026-11-23): chosen in the list, saved as a native PowerPoint shape (see linearMapCore.ts).
// Loaded with React.lazy by linearMapTool.tsx: a static import would pull OVE's store and stylesheet into the module graph of the tool, which the
// node tests cannot parse.
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import EmbeddedSequenceView from '../../enzymes/EmbeddedSequenceView'
import { nativeSave } from '../../io/saveTextAs'
import { useDragGesture } from '../../util/useDragGesture'
import { formatNumber } from '../../util/formatNumber'
import { toolRoot } from '../toolWindowStyles'
import WipBadge from '../../ui/WipBadge'
import {
  CLASS_LABELS, MAP_CLASSES, SHAPE_LABELS, SLIDE_W_IN, defaultClassOf, defaultSelection, defaultShapeOf, defaultTitle, makeLinearMap, outlineOf,
  visibleFeatures, wrapLines,
  type MapFeature, type MapInput, type MapResult,
} from './linearMap'
import { savePptxNatively } from './savePptxNatively'
import { curveCircularLabels, drawCircularMap, ogdrawRecordFromMapInput, ogdrawToSvg, type OgdrawDrawing } from '../ogdraw/ogdraw'
import { colourKey } from '../ogdraw/ogdrawClasses'
import { ogdrawPptx, stackDrawings } from './ogdrawSlide'
import { framedMapOfSelection } from './framedLinearMap'
import './linearMap.css'
// R61: the chosen drawing is pressed, not blue.
import { segmentButtonClass } from '../../ui/segmentButton'

export interface LinearMapPayload {
  editorName: string
  docTitle: string
  /** The annotations of the window when the module was started (a copy: later edits there do not move the slide); with a selection, ONLY
   *  the selected stretch (sliceMapInput). */
  input: MapInput
  /** Where the stretch lies in the construct (1-based inclusive; start after end = across the origin); null = the whole construct. */
  region: { start: number; end: number; total: number } | null
  /** What the OGDRAW drawing needs beside the annotations (issue #216); absent in a window opened by an older build. */
  ogdraw?: { circular: boolean; definition: string; organism: string | null; locusName: string; originalLocations?: Record<string, string[]> }
}

/** How the slide is drawn (24.11.2026: OGDRAW comes as a second choice, the box map stays). */
type Drawing = 'boxes' | 'ogdraw-linear' | 'ogdraw-circular'
const DRAWINGS: { key: Drawing; label: string }[] = [
  { key: 'boxes', label: 'Boxes to scale' },
  { key: 'ogdraw-linear', label: 'OGDRAW linear' },
  { key: 'ogdraw-circular', label: 'OGDRAW circular' },
]
const DRAWING_KEY = 'seqeditor.linearMap.drawing.v1'
const readDrawing = (): Drawing => {
  try { const v = localStorage.getItem(DRAWING_KEY); return v === 'ogdraw-linear' || v === 'ogdraw-circular' ? v : 'boxes' } catch { return 'boxes' }
}

const EXCLUDED_COLOR = '#d4d4d4'
const SPLIT_KEY = 'seqeditor.linearMap.split.v1'
type SortKey = 'position' | 'name' | 'type' | 'colour' | 'shape'

function readSplit(): { left: number; top: number } {
  try {
    const v = JSON.parse(localStorage.getItem(SPLIT_KEY) || '{}')
    return { left: v.left >= 0.2 && v.left <= 0.8 ? v.left : 0.55, top: v.top >= 0.15 && v.top <= 0.85 ? v.top : 0.55 }
  } catch { return { left: 0.55, top: 0.55 } }
}

export default function LinearMapView({ payload }: { payload: LinearMapPayload }) {
  const { input, region } = payload
  const viewName = `${payload.editorName}-lmap`
  const [on, setOn] = useState<Set<number>>(() => new Set(defaultSelection(input)))
  const [labels, setLabels] = useState<Record<number, string>>({})
  const [klass, setKlass] = useState<Record<number, string>>({})
  const [shapes, setShapes] = useState<Record<number, string>>({})
  // primers are left out unless asked for (2026-11-23); a primer chosen before stays chosen and comes back with the tick
  const [showPrimers, setShowPrimers] = useState(false)
  const visible = useMemo(() => visibleFeatures(input, showPrimers), [input, showPrimers])
  const primerCount = useMemo(() => input.features.filter((f) => f.isPrimer).length, [input])
  const [title, setTitle] = useState(() => defaultTitle(payload.docTitle))
  const [filter, setFilter] = useState('')
  const [sort, setSort] = useState<{ key: SortKey; dir: 1 | -1 }>({ key: 'position', dir: 1 })
  const [split, setSplit] = useState(readSplit)
  const [message, setMessage] = useState('')
  const [drawing, setDrawingState] = useState<Drawing>(readDrawing)
  const setDrawing = (d: Drawing) => { setDrawingState(d); try { localStorage.setItem(DRAWING_KEY, d) } catch { /* private window */ } }
  // a selection is a stretch, so OGDRAW draws it linear (OGDRAW's own zoom region is a linear map too)
  const circularBlocked = region ? 'A selected region is drawn as a linear map.' : null
  const engine: Drawing = drawing === 'ogdraw-circular' && circularBlocked ? 'ogdraw-linear' : drawing

  const classOf = useCallback((f: MapFeature) => klass[f.index] || defaultClassOf(f) || 'other', [klass])
  const labelOf = useCallback((f: MapFeature) => (labels[f.index] ?? '').trim() || f.label, [labels])
  const shapeOf = useCallback((f: MapFeature) => shapes[f.index] || defaultShapeOf(f), [shapes])

  const res: MapResult | { error: string } = useMemo(() => {
    try {
      const classOverrides: Record<number, string> = {}
      const shapeOverrides: Record<number, string> = {}
      for (const f of input.features) { classOverrides[f.index] = classOf(f); shapeOverrides[f.index] = shapeOf(f) }
      const selected = visible.filter((f) => on.has(f.index)).map((f) => f.index)
      // constructRange: the notes and shape names of a selection state positions in the construct, as the list below does
      return makeLinearMap(input, { fileName: payload.docTitle, title, selected, classOverrides, labelOverrides: labels, shapeOverrides, constructRange: region ?? undefined })
    } catch (e) { return { error: e instanceof Error ? e.message : String(e) } }
  }, [input, visible, payload.docTitle, title, on, labels, classOf, shapeOf, region])
  const ok = 'bytes' in res ? res : null

  // OGDRAW look. LINEAR: the framed map (framedLinearMap.ts), drawn from the chosen annotations with the rules of the box map (a larger one
  // stays visible as a frame, the smaller lie on it; boxes exactly as wide as their bases; one length line instead of OGDRAW's 100 bp bar;
  // no legend); it follows the Title field. Its own memo, so typing a title does not redraw the circular map (a large genome is costly, #43).
  const ogLinear: { drawings: OgdrawDrawing[]; svg: string } | { error: string } | null = useMemo(() => {
    if (engine !== 'ogdraw-linear') return null
    try {
      const drawings = [framedMapOfSelection(input, { selected: visible.filter((f) => on.has(f.index)), classOf, labelOf, title }).drawing]
      return { drawings, svg: ogdrawToSvg(stackDrawings(drawings)) }
    } catch (e) { return { error: e instanceof Error ? e.message : String(e) } }
  }, [engine, visible, on, input, classOf, labelOf, title])
  // CIRCULAR: the port of OGDRAW 1.1.1 (src/tools/ogdraw), which draws a name typed in the list in place of the file's
  const ogCircular: { drawings: OgdrawDrawing[]; svg: string } | { error: string } | null = useMemo(() => {
    if (engine !== 'ogdraw-circular') return null
    try {
      // OGDRAW names each annotation by the name in the list (a typed one included), and the list's Colour column gives its colour and
      // legend row (24.11.2026: the colour column for OGDRAW too); OGDRAW's own gene classes still win on an organelle genome
      const colourByName: Record<string, { color: [number, number, number]; text: string }> = {}
      const chosen = visible.filter((f) => on.has(f.index)).map((f) => {
        const name = labelOf(f)
        const hex = MAP_CLASSES[classOf(f)][0]
        colourByName[colourKey(f.type, name)] = { color: [0, 2, 4].map((i) => parseInt(hex.slice(i, i + 2), 16)) as [number, number, number], text: CLASS_LABELS[classOf(f)] }
        return { ...f, label: name, qualifiers: { ...f.qualifiers, gene: [name] } }
      })
      const h = payload.ogdraw ?? { circular: !region, definition: '', organism: null, locusName: payload.docTitle }
      const record = ogdrawRecordFromMapInput({ ...input, features: chosen },
        { circular: h.circular, definition: h.definition, organism: h.organism, locusName: h.locusName }, h.originalLocations)
      // every chosen annotation is drawn (24.11.2026: draw every chosen one); the construct's name in the centre when no organism
      // is known; the two grey direction arrows of OGDRAW 1.3.1 on the circular map (chosen the same evening)
      const name = payload.docTitle.replace(/^.*[\\/]/, '').replace(/\.[A-Za-z0-9]+$/, '')
      // labels along the ring, larger text (the look approved on 2026-10-05; the radial ones stuck out like antennas, 24.11.2026)
      const drawings = [curveCircularLabels(drawCircularMap(record, { drawAllChosen: true, directionArrows: true, title: name, colourByName }).drawing)]
      return { drawings, svg: ogdrawToSvg(stackDrawings(drawings)) }
    } catch (e) { return { error: e instanceof Error ? e.message : String(e) } }
  }, [engine, visible, on, input, payload.ogdraw, payload.docTitle, region, labelOf, classOf])
  const og = engine === 'ogdraw-linear' ? ogLinear : engine === 'ogdraw-circular' ? ogCircular : null
  const ogOk = og && 'drawings' in og ? og : null
  const canSave = engine === 'boxes' ? !!ok : !!ogOk

  // what the sequence view shows: every annotation, in its slide colour when chosen, grey when not
  const sequenceData = useMemo(() => ({
    name: payload.docTitle,
    sequence: input.sequence,
    circular: false,
    features: visible.map((f) => ({
      id: f.id, name: labelOf(f), type: f.type, start: f.start - 1, end: f.end - 1, forward: f.strand !== -1,
      color: on.has(f.index) ? '#' + MAP_CLASSES[classOf(f)][0] : EXCLUDED_COLOR,
      ...(f.parts.length > 1 ? { locations: f.parts.map((p) => ({ start: p.start - 1, end: p.end - 1 })) } : {}),
    })),
  }), [input, visible, payload.docTitle, on, classOf, labelOf])

  const toggle = useCallback((index: number) => setOn((s) => { const n = new Set(s); if (n.has(index)) n.delete(index); else n.add(index); return n }), [])
  const byId = useMemo(() => new Map(input.features.map((f) => [f.id, f.index])), [input])
  const onFeatureClick = useCallback((id: string) => { const i = byId.get(id); if (i !== undefined) toggle(i) }, [byId, toggle])

  // the view is there for its look: no dialog on a double-click, no menu on a right-click (capture phase, so the editor never sees them)
  const viewBox = useRef<HTMLDivElement>(null)
  useEffect(() => {
    const el = viewBox.current
    if (!el) return
    const swallow = (e: Event) => { e.preventDefault(); e.stopPropagation() }
    el.addEventListener('dblclick', swallow, true)
    el.addEventListener('contextmenu', swallow, true)
    return () => { el.removeEventListener('dblclick', swallow, true); el.removeEventListener('contextmenu', swallow, true) }
  }, [])


  const save = async () => {
    const stem = payload.docTitle.replace(/^.*[\\/]/, '').replace(/\.[A-Za-z0-9]+$/, '')
    const file = engine === 'boxes'
      ? (ok ? { bytes: ok.bytes, outName: ok.outName } : null)
      : ogOk ? {
        bytes: ogdrawPptx(ogOk.drawings, {
          title, fileName: payload.docTitle,
          notes: [engine === 'ogdraw-circular'
            ? `Circular map of ${payload.docTitle}, drawn as OGDRAW 1.1.1 draws it (OrganellarGenomeDRAW, Lohse and Drechsel, MPI of Molecular Plant Physiology).`
            : `Linear map of ${payload.docTitle} (${formatNumber(input.length)} bp) in the OGDRAW look. Every box is exactly as wide as its bases; where annotations overlap, the larger one is a frame and the smaller lie on it.`],
        }),
        outName: `${stem}_${engine}.pptx`,
      } : null
    if (!file) return
    const bridge = nativeSave()
    if (bridge?.writeFileBytes) {
      // every outcome goes to the message bar, a failed write included (savePptxNatively.ts): the write rejects when the file is open in
      // PowerPoint, and uncaught that left the "Saved" of the save before on screen
      const writeBytes = bridge.writeFileBytes.bind(bridge)
      await savePptxNatively({ saveDialog: (name, exts) => bridge.saveDialog(name, exts), writeFileBytes: writeBytes }, file.bytes, file.outName, setMessage)
      return
    }
    const blob = new Blob([file.bytes as BlobPart], { type: 'application/vnd.openxmlformats-officedocument.presentationml.presentation' })
    const a = document.createElement('a')
    a.href = URL.createObjectURL(blob); a.download = file.outName
    document.body.appendChild(a); a.click(); a.remove()
    setTimeout(() => URL.revokeObjectURL(a.href), 15000)
  }

  // the list: filtered, sorted; the order is taken when sort, filter or choice of colour changes, NOT while a name is typed
  const labelRef = useRef(labelOf); labelRef.current = labelOf
  const shown = useMemo(() => {
    const label = labelRef.current
    const q = filter.trim().toLowerCase()
    const list = visible.filter((f) => !q || `${label(f)} ${f.type} ${f.label}`.toLowerCase().includes(q))
    const at = (f: MapFeature) => f.source?.start ?? f.start // across the origin: where it starts, not base 1
    const byPos = (a: MapFeature, b: MapFeature) => at(a) - at(b) || b.length - a.length || a.index - b.index
    const cmp: Record<SortKey, (a: MapFeature, b: MapFeature) => number> = {
      position: byPos,
      name: (a, b) => label(a).localeCompare(label(b), 'en', { numeric: true, sensitivity: 'base' }),
      type: (a, b) => a.type.localeCompare(b.type, 'en', { sensitivity: 'base' }),
      colour: (a, b) => CLASS_LABELS[classOf(a)].localeCompare(CLASS_LABELS[classOf(b)]),
      shape: (a, b) => SHAPE_LABELS[shapeOf(a)].localeCompare(SHAPE_LABELS[shapeOf(b)]),
    }
    return list.sort((a, b) => sort.dir * cmp[sort.key](a, b) || byPos(a, b))
  }, [visible, filter, sort, classOf, shapeOf])
  const allShownOn = shown.length > 0 && shown.every((f) => on.has(f.index))
  const why = useMemo(() => {
    const m = new Map<number, string>()
    for (const h of ok?.notDrawn ?? []) if (h.reason !== 'not selected') m.set(h.f.index, h.reason)
    return m
  }, [ok])

  // the two borders are dragged; the split is remembered
  const mainRef = useRef<HTMLDivElement>(null)
  const rightRef = useRef<HTMLDivElement>(null)
  const drag = useDragGesture()
  const startDrag = (e: React.MouseEvent, which: 'left' | 'top') => {
    const box = (which === 'left' ? mainRef.current : rightRef.current)?.getBoundingClientRect()
    if (!box) return
    const from = split[which]
    let latest = split
    drag(e, {
      onMove: (dx, dy) => {
        const v = which === 'left' ? Math.min(0.8, Math.max(0.2, from + dx / box.width)) : Math.min(0.85, Math.max(0.15, from + dy / box.height))
        latest = { ...latest, [which]: v }
        setSplit(latest)
      },
      onEnd: () => { try { localStorage.setItem(SPLIT_KEY, JSON.stringify(latest)) } catch { /* private window */ } window.dispatchEvent(new Event('resize')) },
    })
  }

  const SortTh = ({ k, children }: { k: SortKey; children: ReactNode }) => (
    <th className="lmap-sortable" aria-sort={sort.key === k ? (sort.dir > 0 ? 'ascending' : 'descending') : 'none'}
      onClick={() => setSort(sort.key === k ? { key: k, dir: sort.dir > 0 ? -1 : 1 } : { key: k, dir: 1 })}>
      {children}<span className="lmap-sort-mark">{sort.key === k ? (sort.dir > 0 ? ' \u25B2' : ' \u25BC') : ''}</span>
    </th>
  )

  const L = input.length
  return (
    <div style={toolRoot} className="lmap-root">
      <div className="lmap-bar">
        <WipBadge module="tool:linear-map" />
        <label className="lmap-field">Title <input className="bp3-input" value={title} onChange={(e) => setTitle(e.target.value)} size={30} /></label>
        <span className="lmap-field">
          {region
            ? `Selection ${formatNumber(region.start)}-${formatNumber(region.end)} (${formatNumber(L)} of ${formatNumber(region.total)} bp)`
            : `Whole sequence (${formatNumber(L)} bp)`}
        </span>
        <div className="bp3-button-group bp3-small" role="radiogroup" aria-label="Drawing">
          {DRAWINGS.map((d) => {
            const blocked = d.key === 'ogdraw-circular' ? circularBlocked : null
            return (
              <button key={d.key} type="button" role="radio" aria-checked={engine === d.key} disabled={!!blocked} title={blocked ?? undefined}
                className={segmentButtonClass(engine === d.key)} onClick={() => setDrawing(d.key)}>
                {d.label}
              </button>
            )
          })}
        </div>
        {/* R61: the one next step is the save; blue only while it can act (a grey blue read as "press me" with nothing to save). */}
        <button type="button" className={canSave ? 'bp3-button bp3-intent-primary bp3-icon-export' : 'bp3-button bp3-icon-export'} onClick={save} disabled={!canSave}>Save PowerPoint</button>
        {message && <span className="lmap-message">{message}</span>}
        {engine === 'boxes' && 'error' in res && <span className="lmap-message">{res.error}</span>}
        {og && 'error' in og && <span className="lmap-message">{og.error}</span>}
      </div>
      <div className="lmap-main" ref={mainRef}>
        <div className="lmap-view" ref={viewBox} style={{ width: `${split.left * 100}%` }}>
          <EmbeddedSequenceView viewName={viewName} sequenceData={sequenceData as unknown as Record<string, unknown>} enzymeNames={[]}
            height="fill" onFeatureClick={onFeatureClick} releaseOnUnmount />
        </div>
        <div className="lmap-divider lmap-divider--col" onMouseDown={(e) => startDrag(e, 'left')} />
        <div className="lmap-right" ref={rightRef}>
          <div className="lmap-list" style={{ height: `${split.top * 100}%` }}>
            <div className="lmap-list-head">
              <input className="bp3-input lmap-search" placeholder="Filter annotations" value={filter} onChange={(e) => setFilter(e.target.value)} />
              <label className="lmap-check"><input type="checkbox" checked={showPrimers} onChange={(e) => setShowPrimers(e.target.checked)} /> Show primers ({primerCount})</label>
              <span>{visible.filter((f) => on.has(f.index)).length} of {visible.length} chosen</span>
            </div>
            <div className="lmap-table-wrap">
              <table className="lmap-table">
                <thead>
                  <tr>
                    <th><input type="checkbox" aria-label="All listed" checked={allShownOn}
                      onChange={() => setOn((s) => { const n = new Set(s); for (const f of shown) { if (allShownOn) n.delete(f.index); else n.add(f.index) } return n })} /></th>
                    <SortTh k="name">Name on the slide</SortTh><SortTh k="type">Type</SortTh><SortTh k="position">Position</SortTh>
                    <SortTh k="colour">Colour</SortTh>{engine === 'boxes' && <SortTh k="shape">Shape</SortTh>}
                  </tr>
                </thead>
                <tbody>
                  {shown.map((f) => (
                    <tr key={f.index} className={on.has(f.index) ? 'is-on' : ''}>
                      <td><input type="checkbox" aria-label={`Draw ${labelOf(f)}`} checked={on.has(f.index)} onChange={() => toggle(f.index)} /></td>
                      <td>
                        <input className="bp3-input lmap-name" value={labels[f.index] ?? f.label} onChange={(e) => setLabels((l) => ({ ...l, [f.index]: e.target.value }))} />
                        {on.has(f.index) && why.has(f.index) && <div className="lmap-why">Not drawn: {why.get(f.index)}</div>}
                      </td>
                      <td className="lmap-dim">{f.type}</td>
                      <td className="lmap-dim lmap-num">
                        {formatNumber(f.source?.start ?? f.start)}-{formatNumber(f.source?.end ?? f.end)} ({formatNumber(f.length)} bp{f.source?.partial ? ' in the selection' : ''})
                      </td>
                      <td>
                        <select value={classOf(f)} onChange={(e) => setKlass((k) => ({ ...k, [f.index]: e.target.value }))}>
                          {Object.keys(CLASS_LABELS).map((c) => <option key={c} value={c}>{CLASS_LABELS[c]}</option>)}
                        </select>
                        <span className="lmap-swatch" style={{ background: '#' + MAP_CLASSES[classOf(f)][0] }} />
                      </td>
                      {engine === 'boxes' && <td>
                        <select aria-label={`Shape of ${labelOf(f)}`} value={shapeOf(f)} onChange={(e) => setShapes((m) => ({ ...m, [f.index]: e.target.value }))}>
                          {Object.keys(SHAPE_LABELS).map((k) => <option key={k} value={k}>{SHAPE_LABELS[k]}</option>)}
                        </select>
                      </td>}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
          <div className="lmap-divider lmap-divider--row" onMouseDown={(e) => startDrag(e, 'top')} />
          <div className="lmap-preview">
            {engine === 'boxes'
              ? (ok ? <SlidePreview res={ok} title={title} /> : null)
              : ogOk ? <img className="lmap-slide lmap-ogdraw" alt={`${engine === 'ogdraw-circular' ? 'Circular' : 'Linear'} OGDRAW map`}
                src={`data:image/svg+xml;charset=utf-8,${encodeURIComponent(ogOk.svg)}`} /> : null}
          </div>
        </div>
      </div>
    </div>
  )
}

/** The slide, drawn from the generator's own layout (inches), so the preview and the file cannot disagree on where a box stands. */
function SlidePreview({ res, title }: { res: MapResult; title: string }) {
  const lay = res.layout, W = SLIDE_W_IN, H = lay.slideH, x0 = lay.x0E / 914400, mw = lay.mapE / 914400
  const pt = (p: number) => p / 72
  const txt = (lines: string[], cx: number, top: number, size: number, color: string, bold?: boolean) => lines.map((t, i) => (
    <text key={i} x={cx} y={top + (i + 0.8) * size * 1.2} fontSize={size} fill={color} fontWeight={bold ? 700 : 400} textAnchor="middle" fontFamily="Arial, Helvetica, sans-serif">{t}</text>
  ))
  const fs = pt(lay.pt)
  return (
    <svg className="lmap-slide" viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="xMidYMid meet">
      <rect x="0" y="0" width={W} height={H} fill="#fff" />
      {lay.hasTitle && txt([title], W / 2, lay.TITLE_TOP + 0.05, pt(24), '#1a1a1a', true)}
      <line x1={x0 - 0.4} x2={x0 + mw + 0.4} y1={lay.cy} y2={lay.cy} stroke="#1a1a1a" strokeWidth={pt(3)} />
      {lay.boxes.map((b, i) => {
        const sw = Math.max(pt(0.25), Math.min(pt(1), (b.r - b.l) / 2))
        const inLines = b.mode === 'in' ? wrapLines(b.f.label, b.tr - b.tl - 0.08, lay.pt) : []
        const outline = outlineOf(b)
        return (
          <g key={i}>
            {outline.ellipse
              ? <ellipse className="lmap-box" data-shape={b.shape} cx={(b.l + b.r) / 2} cy={(b.top + b.bottom) / 2} rx={Math.max(b.r - b.l, 0.001) / 2} ry={(b.bottom - b.top) / 2} fill={'#' + b.fill} stroke="#1a1a1a" strokeWidth={sw} />
              : outline.points
              ? <polygon className="lmap-box" data-shape={b.shape} points={outline.points.map((p) => p.join(',')).join(' ')} fill={'#' + b.fill} stroke="#1a1a1a" strokeWidth={sw} strokeLinejoin="miter" />
              : <rect className="lmap-box" data-shape={b.shape} x={b.l} y={b.top} width={Math.max(b.r - b.l, 0.001)} height={b.bottom - b.top} rx={outline.rx || 0} fill={'#' + b.fill} stroke="#1a1a1a" strokeWidth={sw} />}
            {b.mode === 'in' && txt(inLines, (b.tl + b.tr) / 2, lay.cy - (inLines.length * fs * 1.2) / 2, fs, '#' + b.textColor)}
            {b.mode === 'out' && b.outLines && (
              <>
                <line x1={b.cx} y1={b.side! < 0 ? b.top + b.edgeDy : b.bottom - b.edgeDy} x2={b.ax} y2={b.side! < 0 ? b.lb : b.lt} stroke="#1a1a1a" strokeWidth={sw} />
                {txt(b.outLines, (b.ll! + b.lr!) / 2, b.side! < 0 ? b.lb! - b.outLines.length * fs * 1.2 - 0.03 : b.lt! + 0.01, fs, '#1a1a1a')}
              </>
            )}
          </g>
        )
      })}
      <line x1={x0} x2={x0 + mw} y1={lay.scaleY} y2={lay.scaleY} stroke="#1a1a1a" strokeWidth={pt(3)} />
      <circle cx={x0} cy={lay.scaleY} r={0.06} fill="#1a1a1a" />
      <circle cx={x0 + mw} cy={lay.scaleY} r={0.06} fill="#1a1a1a" />
      {txt([`${res.L} bp`], x0 + mw / 2, lay.scaleTextTop + 0.02, pt(18), '#1a1a1a')}
    </svg>
  )
}
