// The "Slide map (PowerPoint)" window: the active construct's sequence and annotations in the real
// Sequence View (EmbeddedSequenceView, a project rule) on the left, the annotation list over the live
// slide preview on the right. Supports exact physical scaling (cm per kb, persisted across windows)
// and stacking multiple constructs at one shared scale onto a single PowerPoint slide (both OGDRAW
// linear and Boxes to scale), with each construct placed in its own editable PowerPoint group.
// Loaded with React.lazy by linearMapTool.tsx so node tests do not pull OVE's stylesheet into the graph.
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import EmbeddedSequenceView from '../../enzymes/EmbeddedSequenceView'
import { downloadBytes } from '../../io/download'
import { PPTX_MIME } from '../../io/saveBytesNatively'
import { nativeSave } from '../../io/saveTextAs'
import { savePptxNatively } from './savePptxNatively'
import { useDragGesture } from '../../util/useDragGesture'
import { formatNumber } from '../../util/formatNumber'
import { toolRoot } from '../toolWindowStyles'
import WipBadge from '../../ui/WipBadge'
import DecimalInput from '../../ui/DecimalInput'
import { segmentButtonClass } from '../../ui/segmentButton'
import { useOutsideClose } from '../../workspace/useOutsideClose'
import { useConfirm } from '../../workspace/confirmService'
import { useOpenConstructs } from '../../workspace/openConstructsStore'
import { getSlice, type RootState } from '../../ove/selectors'
import { useOveSelector } from '../../ove/useOveSelector'
import { hasSelectionRange } from '../../ove/selectionShape'
import { syncConstructEntry } from './liveConstructSync'
import {
  clippedWarningLabel,
  expandedRegionForClippedFeatures,
  findClippedSelectedFeatures,
} from './expandClippedRegion'
import FolderPlasmidSearch from '../digest/FolderPlasmidSearch'
import type { PlasmidInput } from '../digest/comparator'
import {
  CLASS_LABELS, MAP_CLASSES, SHAPE_LABELS, SLIDE_W_IN, defaultClassOf, defaultSelection, defaultShapeOf, defaultTitle,
  makeLinearMap, makeMultiLinearMapPptx, mapInputFromSequenceData, outlineOf, sliceMapInput, visibleFeatures, wrapLines,
  type MapFeature, type MapInput, type MapResult,
} from './linearMap'
import { curveCircularLabels, drawCircularMap, ogdrawRecordFromMapInput, ogdrawToSvg, type OgdrawDrawing } from '../ogdraw/ogdraw'
import { colourKey } from '../ogdraw/ogdrawClasses'
import { ogdrawPptx, ogdrawPptxMulti, stackDrawings, type OgdrawSlideEntry } from './ogdrawSlide'
import { drawSharedScaleBar, framedMapOfSelection, FRAMED } from './framedLinearMap'
import {
  BOXES_MAX_USABLE_CM, MIN_SCALE_CM_PER_KB, OGDRAW_MAX_USABLE_CM, OGDRAW_PAGE_W, chooseScaleBarBp,
  fitScaleCmPerKb, formatScaleBarLabel, formatScaleCmPerKb, loadStoredScale, mapWidthCm, mapWidthEmu,
  roundNiceScale, saveStoredScale, usableOgdrawPt, type ScaleMode,
} from './linearMapScale'
import './linearMap.css'

export interface OpenConstructRef {
  editorName: string
  title: string
  length: number
}

export interface LinearMapPayload {
  editorName: string
  docTitle: string
  /** The annotations of the window when the module was started (a copy: later edits there do not move the slide); with a selection, ONLY
   *  the selected stretch (sliceMapInput). */
  input: MapInput
  /** Full unsliced construct when `region` is set, so clipped features at selection edges can be expanded in one click (#259). */
  fullInput?: MapInput
  /** Where the stretch lies in the construct (1-based inclusive; start after end = across the origin); null = the whole construct. */
  region: { start: number; end: number; total: number } | null
  /** What the OGDRAW drawing needs beside the annotations (issue #216); absent in a window opened by an older build. */
  ogdraw?: { circular: boolean; definition: string; organism: string | null; locusName: string; originalLocations?: Record<string, string[]> }
  /** Open sequence windows available to add onto the same slide. */
  openConstructs?: OpenConstructRef[]
}

interface ConstructEntry {
  id: string
  /** OVE editorName of the open construct window this entry came from (undefined for folder-loaded files). */
  sourceEditorName?: string
  docTitle: string
  input: MapInput
  fullInput?: MapInput
  region: { start: number; end: number; total: number } | null
  ogdraw?: LinearMapPayload['ogdraw']
  title: string
  on: Set<number>
  labels: Record<number, string>
  klass: Record<number, string>
  shapes: Record<number, string>
  showPrimers: boolean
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
const STACK_GAP_PT = 14
const STACK_GAP_IN = 0.22
type SortKey = 'position' | 'name' | 'type' | 'colour' | 'shape'

function readSplit(): { left: number; top: number } {
  try {
    const v = JSON.parse(localStorage.getItem(SPLIT_KEY) || '{}')
    return { left: v.left >= 0.2 && v.left <= 0.8 ? v.left : 0.55, top: v.top >= 0.15 && v.top <= 0.85 ? v.top : 0.55 }
  } catch { return { left: 0.55, top: 0.55 } }
}

let nextEntryNum = 1
function makeEntry(
  docTitle: string,
  input: MapInput,
  region: { start: number; end: number; total: number } | null,
  ogdraw?: LinearMapPayload['ogdraw'],
  sourceEditorName?: string,
  fullInput?: MapInput,
): ConstructEntry {
  return {
    id: `c${nextEntryNum++}`,
    sourceEditorName,
    docTitle,
    input,
    fullInput,
    region,
    ogdraw,
    title: defaultTitle(docTitle),
    on: new Set(defaultSelection(input)),
    labels: {},
    klass: {},
    shapes: {},
    showPrimers: false,
  }
}

const entryClassOf = (e: ConstructEntry, f: MapFeature) => e.klass[f.index] || defaultClassOf(f) || 'other'
const entryLabelOf = (e: ConstructEntry, f: MapFeature) => (e.labels[f.index] ?? '').trim() || f.label
const entryShapeOf = (e: ConstructEntry, f: MapFeature) => e.shapes[f.index] || defaultShapeOf(f)

export default function LinearMapView({ payload }: { payload: LinearMapPayload }) {
  const confirm = useConfirm()
  const [entries, setEntries] = useState<ConstructEntry[]>(() => [
    makeEntry(payload.docTitle, payload.input, payload.region, payload.ogdraw, payload.editorName, payload.fullInput),
  ])
  const [activeId, setActiveId] = useState<string>(() => entries[0].id)
  const active = useMemo(() => entries.find((e) => e.id === activeId) ?? entries[0], [entries, activeId])
  const multi = entries.length > 1

  // Follow live feature/primer/sequence edits in every open source construct window
  // (closing a source window leaves its last snapshot intact).
  const sourceNames = useMemo(() => entries.map((e) => e.sourceEditorName), [entries])
  const liveSources = useOveSelector(
    (root: RootState) => sourceNames.map((name) => {
      const sd = name ? (root.VectorEditor?.[name]?.sequenceData as Parameters<typeof mapInputFromSequenceData>[0] | undefined) : undefined
      return sd ? { sd, features: sd.features, primers: sd.primers, sequence: sd.sequence } : null
    }),
    (a, b) => a.length === b.length && a.every((x, i) => {
      const y = b[i]
      if (x === y) return true
      if (!x || !y) return false
      return x.sd === y.sd && x.features === y.features && x.primers === y.primers && x.sequence === y.sequence
    }),
  )
  useEffect(() => {
    setEntries((prev) => {
      let changed = false
      const next = prev.map((entry, i) => {
        const live = liveSources[i]?.sd
        if (!live) return entry
        const synced = syncConstructEntry(entry, live)
        if (synced !== entry) changed = true
        return synced
      })
      return changed ? next : prev
    })
  }, [liveSources])

  const updateActive = useCallback((fn: (e: ConstructEntry) => ConstructEntry) => {
    setEntries((list) => list.map((e) => (e.id === active.id ? fn(e) : e)))
  }, [active.id])

  const [filter, setFilter] = useState('')
  const [sort, setSort] = useState<{ key: SortKey; dir: 1 | -1 }>({ key: 'position', dir: 1 })
  const [split, setSplit] = useState(readSplit)
  const [message, setMessage] = useState('')
  const [drawing, setDrawingState] = useState<Drawing>(readDrawing)
  const setDrawing = (d: Drawing) => { setDrawingState(d); try { localStorage.setItem(DRAWING_KEY, d) } catch { /* private window */ } }

  // Scale mode (Fit slide vs Fixed scale in cm/kb), persisted across sessions and windows.
  const [storedScale, setStoredScale] = useState(loadStoredScale)
  const scaleMode: ScaleMode = storedScale.mode

  const circularBlocked = multi
    ? 'Circular mode supports one construct; remove extra constructs to switch to circular.'
    : active.region
    ? 'A selected region is drawn as a linear map.'
    : null
  const engine: Drawing = drawing === 'ogdraw-circular' && circularBlocked ? 'ogdraw-linear' : drawing
  const isLinear = engine !== 'ogdraw-circular'
  const maxUsableCm = engine === 'boxes' ? BOXES_MAX_USABLE_CM : OGDRAW_MAX_USABLE_CM
  const maxLengthBp = useMemo(() => Math.max(1, ...entries.map((e) => e.input.length)), [entries])
  const fittedScale = useMemo(() => fitScaleCmPerKb(maxLengthBp, maxUsableCm), [maxLengthBp, maxUsableCm])
  const effectiveScale = scaleMode === 'fixed' && storedScale.cmPerKb != null ? storedScale.cmPerKb : fittedScale
  const maxWidthCm = mapWidthCm(maxLengthBp, effectiveScale)
  const activeWidthCm = mapWidthCm(active.input.length, effectiveScale)
  const exceedsSlide = isLinear && maxWidthCm > maxUsableCm + 0.05

  const setScaleMode = (mode: ScaleMode) => {
    const next = {
      mode,
      cmPerKb: mode === 'fixed' ? (storedScale.cmPerKb ?? roundNiceScale(fittedScale)) : storedScale.cmPerKb,
    }
    setStoredScale(next)
    saveStoredScale(next)
  }
  const setFixedScale = (cmPerKb: number) => {
    const next = { mode: 'fixed' as const, cmPerKb }
    setStoredScale(next)
    saveStoredScale(next)
  }

  // Add-construct popover (portal onto document.body so .lmap-root overflow never clips it).
  const [addOpen, setAddOpen] = useState(false)
  const addBtnRef = useRef<HTMLButtonElement>(null)
  const addPopRef = useRef<HTMLDivElement>(null)
  const [addPos, setAddPos] = useState<{ left: number; top: number }>({ left: 12, top: 48 })
  useOutsideClose(addPopRef, addOpen, () => setAddOpen(false))

  const toggleAddPopover = () => {
    if (!addOpen && addBtnRef.current) {
      const r = addBtnRef.current.getBoundingClientRect()
      setAddPos({ left: Math.max(8, Math.min(window.innerWidth - 356, r.left)), top: r.bottom + 4 })
    }
    setAddOpen((v) => !v)
  }

  const addEntry = (entry: ConstructEntry) => {
    setEntries((list) => [...list, entry])
    setActiveId(entry.id)
    setAddOpen(false)
    setMessage('')
  }

  const addFromOpenWindow = (ref: OpenConstructRef, useSelection: boolean) => {
    const slice = getSlice(ref.editorName)
    const sd = slice?.sequenceData as Parameters<typeof mapInputFromSequenceData>[0] | undefined
    if (!sd?.sequence) {
      window.toastr?.warning(`Could not read sequence from ${ref.title}.`, 'Slide map')
      return
    }
    const full = mapInputFromSequenceData(sd)
    if (!full.length) return
    let input = full
    let region: ConstructEntry['region'] = null
    if (useSelection && hasSelectionRange(slice?.selectionLayer)) {
      const sel = slice!.selectionLayer!
      if (sel.start <= sel.end || sd.circular) {
        region = { start: sel.start + 1, end: sel.end + 1, total: full.length }
        input = sliceMapInput(full, region.start, region.end)
      }
    }
    addEntry(makeEntry(ref.title, input, region, undefined, ref.editorName, region ? full : undefined))
  }

  const addFromFolder = (p: PlasmidInput) => {
    const sd = (p.sequenceData ?? { sequence: p.sequence, circular: p.circular }) as Parameters<typeof mapInputFromSequenceData>[0]
    const input = mapInputFromSequenceData(sd)
    if (!input.length) {
      window.toastr?.warning(`${p.title} contains no sequence.`, 'Slide map')
      return
    }
    addEntry(makeEntry(p.title, input, null))
  }

  const moveConstruct = (idx: number, delta: -1 | 1) => {
    const to = idx + delta
    if (to < 0 || to >= entries.length) return
    setEntries((list) => {
      const next = [...list]
      const [moved] = next.splice(idx, 1)
      next.splice(to, 0, moved)
      return next
    })
  }

  const removeConstruct = async (entry: ConstructEntry) => {
    if (entries.length <= 1) return
    const ok = await confirm({
      title: 'Remove construct from slide',
      message: `Remove "${entry.title}" from this slide map?`,
      confirmLabel: 'Remove',
      danger: true,
    })
    if (!ok) return
    setEntries((list) => {
      const next = list.filter((e) => e.id !== entry.id)
      if (activeId === entry.id && next.length > 0) setActiveId(next[0].id)
      return next
    })
  }

  // Active construct helpers
  const visible = useMemo(() => visibleFeatures(active.input, active.showPrimers), [active.input, active.showPrimers])
  const primerCount = useMemo(() => active.input.features.filter((f) => f.isPrimer).length, [active.input])
  const classOf = useCallback((f: MapFeature) => entryClassOf(active, f), [active])
  const labelOf = useCallback((f: MapFeature) => entryLabelOf(active, f), [active])
  const shapeOf = useCallback((f: MapFeature) => entryShapeOf(active, f), [active])

  // Issue #259: detect checked features truncated at a selection boundary and allow one-click expansion.
  const activeFullInput = useMemo(() => {
    if (!active.region) return null
    if (active.sourceEditorName) {
      const sd = getSlice(active.sourceEditorName)?.sequenceData as Parameters<typeof mapInputFromSequenceData>[0] | undefined
      if (sd?.sequence) return mapInputFromSequenceData(sd)
    }
    return active.fullInput ?? null
  }, [active.region, active.sourceEditorName, active.fullInput, active.input])

  const clippedSelected = useMemo(
    () => (active.region ? findClippedSelectedFeatures(visible, active.on, activeFullInput, labelOf) : []),
    [active.region, visible, active.on, activeFullInput, labelOf],
  )

  const expandClippedFeatures = useCallback(() => {
    if (!active.region || !activeFullInput || clippedSelected.length === 0) return
    const nextRegion = expandedRegionForClippedFeatures(
      activeFullInput,
      active.region,
      new Set(clippedSelected.map((c) => c.id)),
    )
    const nextInput = nextRegion ? sliceMapInput(activeFullInput, nextRegion.start, nextRegion.end) : activeFullInput
    updateActive((prev) => {
      const prevById = new Map(prev.input.features.map((f) => [f.id, f]))
      const nextOn = new Set<number>()
      const nextLabels: Record<number, string> = {}
      const nextKlass: Record<number, string> = {}
      const nextShapes: Record<number, string> = {}
      for (const nf of nextInput.features) {
        const old = prevById.get(nf.id)
        if (!old) continue
        if (prev.on.has(old.index)) nextOn.add(nf.index)
        if (prev.labels[old.index] !== undefined) nextLabels[nf.index] = prev.labels[old.index]
        if (prev.klass[old.index] !== undefined) nextKlass[nf.index] = prev.klass[old.index]
        if (prev.shapes[old.index] !== undefined) nextShapes[nf.index] = prev.shapes[old.index]
      }
      return {
        ...prev,
        input: nextInput,
        region: nextRegion,
        fullInput: nextRegion ? activeFullInput : undefined,
        on: nextOn,
        labels: nextLabels,
        klass: nextKlass,
        shapes: nextShapes,
      }
    })
  }, [active.region, activeFullInput, clippedSelected, updateActive])

  // Compute Boxes-to-scale results for all constructs at the shared scale.
  const boxesResults: { entries: { entry: ConstructEntry; res: MapResult }[]; activeRes: MapResult | null; error: string | null } = useMemo(() => {
    if (engine !== 'boxes') return { entries: [], activeRes: null, error: null }
    try {
      const out: { entry: ConstructEntry; res: MapResult }[] = []
      let activeRes: MapResult | null = null
      for (const e of entries) {
        const vis = visibleFeatures(e.input, e.showPrimers)
        const classOverrides: Record<number, string> = {}
        const shapeOverrides: Record<number, string> = {}
        for (const f of e.input.features) {
          classOverrides[f.index] = entryClassOf(e, f)
          shapeOverrides[f.index] = entryShapeOf(e, f)
        }
        const selected = vis.filter((f) => e.on.has(f.index)).map((f) => f.index)
        const displayTitle = multi
          ? `${e.title.trim() || defaultTitle(e.docTitle)} (${formatNumber(e.input.length)} bp)`
          : e.title
        const res = makeLinearMap(e.input, {
          fileName: e.docTitle,
          title: displayTitle,
          selected,
          classOverrides,
          labelOverrides: e.labels,
          shapeOverrides,
          constructRange: e.region ?? undefined,
          scaleCmPerKb: effectiveScale,
          compact: multi,
          showLengthLine: !multi,
          alignTitleLeft: multi,
        })
        out.push({ entry: e, res })
        if (e.id === active.id) activeRes = res
      }
      return { entries: out, activeRes, error: null }
    } catch (err) {
      return { entries: [], activeRes: null, error: err instanceof Error ? err.message : String(err) }
    }
  }, [engine, entries, active.id, effectiveScale, multi])

  // Compute OGDRAW linear drawings for all constructs at the shared cm/kb scale.
  const ogLinear: { slideEntries: OgdrawSlideEntry[]; svg: string; barBp: number | null } | { error: string } | null = useMemo(() => {
    if (engine !== 'ogdraw-linear') return null
    try {
      const maxUsablePt = usableOgdrawPt(maxLengthBp, effectiveScale)
      const pageWidth = Math.max(OGDRAW_PAGE_W, maxUsablePt + 2 * FRAMED.MARGIN)
      const slideEntries: OgdrawSlideEntry[] = []
      for (const e of entries) {
        const vis = visibleFeatures(e.input, e.showPrimers)
        const chosen = vis.filter((f) => e.on.has(f.index))
        const displayTitle = multi
          ? `${e.title.trim() || defaultTitle(e.docTitle)} (${formatNumber(e.input.length)} bp)`
          : e.title
        const fr = framedMapOfSelection(e.input, {
          selected: chosen,
          classOf: (f) => entryClassOf(e, f),
          labelOf: (f) => entryLabelOf(e, f),
          title: displayTitle,
          scaleCmPerKb: effectiveScale,
          pageWidth,
          alignTitleLeft: multi,
          showLengthLine: !multi,
        })
        slideEntries.push({ name: `OGDRAW map: ${e.title.trim() || e.docTitle}`, drawing: fr.drawing })
      }
      let barBp: number | null = null
      if (multi) {
        barBp = chooseScaleBarBp(maxLengthBp)
        slideEntries.push({
          name: `Scale bar (${formatScaleBarLabel(barBp)})`,
          drawing: drawSharedScaleBar({ barBp, scaleCmPerKb: effectiveScale, pageWidth }),
        })
      }
      const stacked = stackDrawings(slideEntries.map((x) => x.drawing), multi ? STACK_GAP_PT : 0)
      return { slideEntries, svg: ogdrawToSvg(stacked), barBp }
    } catch (err) {
      return { error: err instanceof Error ? err.message : String(err) }
    }
  }, [engine, entries, maxLengthBp, effectiveScale, multi])

  // Compute OGDRAW circular drawing (single construct only).
  const ogCircular: { drawings: OgdrawDrawing[]; svg: string } | { error: string } | null = useMemo(() => {
    if (engine !== 'ogdraw-circular') return null
    try {
      const colourByName: Record<string, { color: [number, number, number]; text: string }> = {}
      const chosen = visible.filter((f) => active.on.has(f.index)).map((f) => {
        const name = labelOf(f)
        const hex = MAP_CLASSES[classOf(f)][0]
        colourByName[colourKey(f.type, name)] = {
          color: [0, 2, 4].map((i) => parseInt(hex.slice(i, i + 2), 16)) as [number, number, number],
          text: CLASS_LABELS[classOf(f)],
        }
        return { ...f, label: name, qualifiers: { ...f.qualifiers, gene: [name] } }
      })
      const h = active.ogdraw ?? { circular: !active.region, definition: '', organism: null, locusName: active.docTitle }
      const record = ogdrawRecordFromMapInput(
        { ...active.input, features: chosen },
        { circular: h.circular, definition: h.definition, organism: h.organism, locusName: h.locusName },
        h.originalLocations,
      )
      const name = active.docTitle.replace(/^.*[\\/]/, '').replace(/\.[A-Za-z0-9]+$/, '')
      const drawings = [curveCircularLabels(drawCircularMap(record, { drawAllChosen: true, directionArrows: true, title: name, colourByName }).drawing)]
      return { drawings, svg: ogdrawToSvg(stackDrawings(drawings)) }
    } catch (err) {
      return { error: err instanceof Error ? err.message : String(err) }
    }
  }, [engine, visible, active, labelOf, classOf])

  const boxesOk = engine === 'boxes' && !boxesResults.error && boxesResults.entries.length > 0
  const ogLinOk = ogLinear && 'slideEntries' in ogLinear ? ogLinear : null
  const ogCircOk = ogCircular && 'drawings' in ogCircular ? ogCircular : null
  const canSave = engine === 'boxes' ? boxesOk : engine === 'ogdraw-linear' ? !!ogLinOk : !!ogCircOk

  // Embedded sequence view for the currently active construct.
  const viewName = `${payload.editorName}-lmap`
  const sequenceData = useMemo(() => ({
    name: active.docTitle,
    sequence: active.input.sequence,
    circular: false,
    features: visible.map((f) => ({
      id: f.id,
      name: labelOf(f),
      type: f.type,
      start: f.start - 1,
      end: f.end - 1,
      forward: f.strand !== -1,
      color: active.on.has(f.index) ? '#' + MAP_CLASSES[classOf(f)][0] : EXCLUDED_COLOR,
      ...(f.parts.length > 1 ? { locations: f.parts.map((p) => ({ start: p.start - 1, end: p.end - 1 })) } : {}),
    })),
  }), [active.docTitle, active.input.sequence, active.on, visible, classOf, labelOf])

  const toggle = useCallback((index: number) => {
    updateActive((e) => {
      const n = new Set(e.on)
      if (n.has(index)) n.delete(index)
      else n.add(index)
      return { ...e, on: n }
    })
  }, [updateActive])
  const byId = useMemo(() => new Map(active.input.features.map((f) => [f.id, f.index])), [active.input.features])
  const onFeatureClick = useCallback((id: string) => { const i = byId.get(id); if (i !== undefined) toggle(i) }, [byId, toggle])

  // Sequence view is for visual picking only (no double-click dialog, no right-click menu).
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
    const stem = entries[0].docTitle.replace(/^.*[\\/]/, '').replace(/\.[A-Za-z0-9]+$/, '')
    const scaleNote = `Scale: ${formatScaleCmPerKb(effectiveScale)} cm per kb (${entries.map((e) => `${e.title}: ${formatNumber(e.input.length)} bp`).join('; ')}).`
    let file: { bytes: Uint8Array; outName: string } | null = null
    if (engine === 'boxes' && boxesOk) {
      if (!multi) {
        const single = boxesResults.entries[0].res
        file = { bytes: single.bytes, outName: single.outName }
      } else {
        const barBp = chooseScaleBarBp(maxLengthBp)
        const barLabel = formatScaleBarLabel(barBp)
        const bytes = makeMultiLinearMapPptx(
          boxesResults.entries.map((x) => ({
            layout: x.res.layout,
            fileName: x.entry.docTitle,
            title: `${x.entry.title.trim() || defaultTitle(x.entry.docTitle)} (${formatNumber(x.entry.input.length)} bp)`,
            L: x.res.L,
          })),
          { barEmu: mapWidthEmu(barBp, effectiveScale), label: barLabel },
          { title: `${stem} (${entries.length} constructs)`, fileName: entries[0].docTitle },
          [scaleNote, ...boxesResults.entries.flatMap((x) => ['', `--- ${x.entry.docTitle} ---`, ...x.res.log])],
        )
        file = { bytes, outName: `${stem}_multi_linear-map.pptx` }
      }
    } else if (engine === 'ogdraw-linear' && ogLinOk) {
      const notes = [
        multi
          ? `Multi-construct linear map (${entries.length} constructs) in the OGDRAW look. Every construct is drawn to the same physical scale in its own PowerPoint group.`
          : `Linear map of ${entries[0].docTitle} (${formatNumber(entries[0].input.length)} bp) in the OGDRAW look. Every box is exactly as wide as its bases; where annotations overlap, the larger one is a frame and the smaller lie on it.`,
        scaleNote,
      ]
      const bytes = ogdrawPptxMulti(
        ogLinOk.slideEntries,
        { title: multi ? `${stem} (${entries.length} constructs)` : active.title, fileName: entries[0].docTitle, notes },
        { fixedScalePageW: OGDRAW_PAGE_W, gapPt: multi ? STACK_GAP_PT : 0 },
      )
      file = { bytes, outName: multi ? `${stem}_multi_ogdraw-linear.pptx` : `${stem}_ogdraw-linear.pptx` }
    } else if (engine === 'ogdraw-circular' && ogCircOk) {
      file = {
        bytes: ogdrawPptx(ogCircOk.drawings, {
          title: active.title,
          fileName: active.docTitle,
          notes: [`Circular map of ${active.docTitle}, drawn as OGDRAW 1.1.1 draws it (OrganellarGenomeDRAW, Lohse and Drechsel, MPI of Molecular Plant Physiology).`],
        }),
        outName: `${stem}_ogdraw-circular.pptx`,
      }
    }
    if (!file) return
    const bridge = nativeSave()
    if (bridge?.writeFileBytes) {
      const writeBytes = bridge.writeFileBytes.bind(bridge)
      await savePptxNatively({ saveDialog: (name, exts) => bridge.saveDialog(name, exts), writeFileBytes: writeBytes }, file.bytes, file.outName, setMessage)
      return
    }
    downloadBytes(file.bytes, file.outName, PPTX_MIME)
  }

  // Filtered and sorted annotation table for the active construct.
  const labelRef = useRef(labelOf); labelRef.current = labelOf
  const shown = useMemo(() => {
    const label = labelRef.current
    const q = filter.trim().toLowerCase()
    const list = visible.filter((f) => !q || `${label(f)} ${f.type} ${f.label}`.toLowerCase().includes(q))
    const at = (f: MapFeature) => f.source?.start ?? f.start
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

  const allShownOn = shown.length > 0 && shown.every((f) => active.on.has(f.index))
  const why = useMemo(() => {
    const m = new Map<number, string>()
    for (const h of boxesResults.activeRes?.notDrawn ?? []) if (h.reason !== 'not selected') m.set(h.f.index, h.reason)
    return m
  }, [boxesResults.activeRes])

  // Resizable splitters, persisted in localStorage.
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

  const L = active.input.length
  const addBlocked = !isLinear ? 'Switch to OGDRAW linear or Boxes to scale to place multiple constructs on one slide.' : null
  const liveOpen = useOpenConstructs()
  const openConstructs: OpenConstructRef[] = useMemo(() => {
    if (liveOpen.length > 0) {
      return liveOpen.map((oc) => {
        const slice = getSlice(oc.editorName)
        const len = (slice?.sequenceData as { sequence?: string } | undefined)?.sequence?.length ?? 0
        return { editorName: oc.editorName, title: oc.title, length: len }
      })
    }
    return payload.openConstructs ?? []
  }, [liveOpen, payload.openConstructs, addOpen])

  return (
    <div style={toolRoot} className="lmap-root">
      <div className="lmap-bar">
        <WipBadge module="tool:linear-map" />
        <label className="lmap-field">
          Title
          <input
            className="bp3-input"
            value={active.title}
            onChange={(e) => { const v = e.target.value; updateActive((x) => ({ ...x, title: v })) }}
            size={24}
          />
        </label>
        <span className="lmap-field">
          {active.region
            ? `Selection ${formatNumber(active.region.start)}-${formatNumber(active.region.end)} (${formatNumber(L)} of ${formatNumber(active.region.total)} bp)`
            : `Whole sequence (${formatNumber(L)} bp)`}
        </span>
        {clippedSelected.length > 0 && (
          <span className="lmap-clipped-warn" data-clipped-features>
            <span className="bp3-icon bp3-icon-warning-sign" aria-hidden="true" />
            <span>{clippedWarningLabel(clippedSelected)}</span>
            {activeFullInput && (
              <button
                type="button"
                className="bp3-button bp3-small"
                title="Expand the selected stretch so clipped features are drawn at full length"
                onClick={expandClippedFeatures}
              >
                Include full features
              </button>
            )}
          </span>
        )}
        <div className="bp3-button-group bp3-small" role="radiogroup" aria-label="Drawing" data-tour="slide-style">
          {DRAWINGS.map((d) => {
            const blocked = d.key === 'ogdraw-circular' ? circularBlocked : null
            return (
              <button
                key={d.key}
                type="button"
                role="radio"
                aria-checked={engine === d.key}
                disabled={!!blocked}
                title={blocked ?? undefined}
                className={segmentButtonClass(engine === d.key)}
                onClick={() => setDrawing(d.key)}
              >
                {d.label}
              </button>
            )
          })}
        </div>

        {isLinear && (
          <div className="lmap-scale" aria-label="Physical scale">
            <div className="bp3-button-group bp3-small" role="radiogroup" aria-label="Scale mode">
              <button
                type="button"
                role="radio"
                aria-checked={scaleMode === 'fit'}
                className={segmentButtonClass(scaleMode === 'fit')}
                title="Fit the longest construct to the usable PowerPoint slide width"
                onClick={() => setScaleMode('fit')}
              >
                Fit slide
              </button>
              <button
                type="button"
                role="radio"
                aria-checked={scaleMode === 'fixed'}
                className={segmentButtonClass(scaleMode === 'fixed')}
                title="Use an exact physical scale (cm per kb), remembered across windows"
                onClick={() => setScaleMode('fixed')}
              >
                Fixed scale
              </button>
            </div>
            {scaleMode === 'fixed' && (
              <label className="lmap-field" title="Physical width on the PowerPoint slide per 1,000 bp">
                <DecimalInput
                  className="bp3-input bp3-small lmap-scale-input"
                  aria-label="Scale in cm per kb"
                  value={storedScale.cmPerKb ?? roundNiceScale(fittedScale)}
                  min={MIN_SCALE_CM_PER_KB}
                  onCommit={setFixedScale}
                />
                <span>cm/kb</span>
              </label>
            )}
            <span className="lmap-scale-readout">
              {scaleMode === 'fit' ? `${formatScaleCmPerKb(effectiveScale)} cm/kb · ` : ''}
              {multi ? `max ${maxWidthCm.toFixed(1)} cm` : `${activeWidthCm.toFixed(1)} cm`}
            </span>
            {exceedsSlide && (
              <span className="lmap-scale-warn" title={`Usable 16:9 slide width is ${maxUsableCm.toFixed(1)} cm. Reduce cm/kb or switch to Fit slide.`}>
                Exceeds {maxUsableCm.toFixed(1)} cm slide width
              </span>
            )}
          </div>
        )}

        <div className="lmap-add-wrap">
          <button
            ref={addBtnRef}
            type="button"
            className="bp3-button bp3-small bp3-icon-plus"
            disabled={!!addBlocked}
            title={addBlocked ?? 'Add another construct onto this same slide at the shared cm/kb scale'}
            aria-expanded={addOpen}
            onClick={toggleAddPopover}
          >
            Add construct
          </button>
        </div>

        {/* R61: the one next step is the save; blue only while it can act. */}
        <button
          type="button"
          className={canSave ? 'bp3-button bp3-intent-primary bp3-icon-export' : 'bp3-button bp3-icon-export'}
          data-tour="slide-save"
          onClick={save}
          disabled={!canSave}
          title={!canSave ? 'Fix the map error before saving PowerPoint.' : undefined}
        >
          Save PowerPoint
        </button>
        {message && <span className="lmap-message">{message}</span>}
        {engine === 'boxes' && boxesResults.error && <span className="lmap-message">{boxesResults.error}</span>}
        {engine === 'ogdraw-linear' && ogLinear && 'error' in ogLinear && <span className="lmap-message">{ogLinear.error}</span>}
        {engine === 'ogdraw-circular' && ogCircular && 'error' in ogCircular && <span className="lmap-message">{ogCircular.error}</span>}
      </div>

      {addOpen && createPortal(
        <div
          ref={addPopRef}
          className="lmap-add-popover bp3-dark"
          style={{ left: addPos.left, top: addPos.top }}
          role="dialog"
          aria-label="Add construct to slide"
        >
          {openConstructs.length > 0 && (
            <div className="lmap-add-section">
              <div className="lmap-add-heading">Open constructs</div>
              {openConstructs.map((ref) => {
                const slice = getSlice(ref.editorName)
                const sel = hasSelectionRange(slice?.selectionLayer) ? slice!.selectionLayer! : null
                const liveLen = (slice?.sequenceData as { sequence?: string } | undefined)?.sequence?.length ?? ref.length
                return (
                  <div key={ref.editorName} className="lmap-add-row">
                    <span className="lmap-add-row-name" title={ref.title}>{ref.title}</span>
                    <span className="lmap-add-row-len">{formatNumber(liveLen)} bp</span>
                    <button
                      type="button"
                      className="bp3-button bp3-small"
                      onClick={() => addFromOpenWindow(ref, false)}
                    >
                      Add
                    </button>
                    {sel && (
                      <button
                        type="button"
                        className="bp3-button bp3-small"
                        title={`Add current selection ${formatNumber(sel.start + 1)}-${formatNumber(sel.end + 1)}`}
                        onClick={() => addFromOpenWindow(ref, true)}
                      >
                        Selection
                      </button>
                    )}
                  </div>
                )
              })}
            </div>
          )}
          <div className="lmap-add-section">
            <div className="lmap-add-heading">From plasmid folder</div>
            <FolderPlasmidSearch onAdd={addFromFolder} />
          </div>
        </div>,
        document.body,
      )}

      {multi && (
        <div className="lmap-constructs" role="tablist" aria-label="Constructs on this slide">
          {entries.map((entry, i) => {
            const isActive = entry.id === active.id
            const canLeft = i > 0
            const canRight = i < entries.length - 1
            return (
              <div key={entry.id} className={`lmap-construct-tab${isActive ? ' is-active' : ''}`}>
                <button
                  type="button"
                  role="tab"
                  aria-selected={isActive}
                  className="lmap-construct-tab-btn"
                  onClick={() => setActiveId(entry.id)}
                >
                  <span>{entry.title.trim() || entry.docTitle}</span>
                  <span className="lmap-add-row-len">{formatNumber(entry.input.length)} bp</span>
                </button>
                <button
                  type="button"
                  className="bp3-button bp3-small bp3-icon-chevron-left"
                  disabled={!canLeft}
                  title={canLeft ? 'Move earlier on slide' : 'Already first on slide'}
                  aria-label={`Move ${entry.title} earlier`}
                  onClick={() => moveConstruct(i, -1)}
                />
                <button
                  type="button"
                  className="bp3-button bp3-small bp3-icon-chevron-right"
                  disabled={!canRight}
                  title={canRight ? 'Move later on slide' : 'Already last on slide'}
                  aria-label={`Move ${entry.title} later`}
                  onClick={() => moveConstruct(i, 1)}
                />
                <button
                  type="button"
                  className="bp3-button bp3-small bp3-icon-small-cross"
                  title={`Remove ${entry.title} from slide`}
                  aria-label={`Remove ${entry.title}`}
                  onClick={() => { void removeConstruct(entry) }}
                />
              </div>
            )
          })}
        </div>
      )}

      <div className="lmap-main" ref={mainRef}>
        <div className="lmap-view" ref={viewBox} style={{ width: `${split.left * 100}%` }}>
          <EmbeddedSequenceView
            key={active.id}
            viewName={viewName}
            sequenceData={sequenceData as unknown as Record<string, unknown>}
            enzymeNames={[]}
            height="fill"
            onFeatureClick={onFeatureClick}
            releaseOnUnmount
          />
        </div>
        <div className="lmap-divider lmap-divider--col" onMouseDown={(e) => startDrag(e, 'left')} />
        <div className="lmap-right" ref={rightRef}>
          <div className="lmap-list" data-tour="slide-features" style={{ height: `${split.top * 100}%` }}>
            <div className="lmap-list-head">
              <input className="bp3-input lmap-search" placeholder="Filter annotations" value={filter} onChange={(e) => setFilter(e.target.value)} />
              <label className="lmap-check">
                <input
                  type="checkbox"
                  checked={active.showPrimers}
                  onChange={(e) => { const v = e.target.checked; updateActive((x) => ({ ...x, showPrimers: v })) }}
                />{' '}
                Show primers ({primerCount})
              </label>
              <span>{visible.filter((f) => active.on.has(f.index)).length} of {visible.length} chosen</span>
            </div>
            <div className="lmap-table-wrap">
              <table className="lmap-table">
                <thead>
                  <tr>
                    <th>
                      <input
                        type="checkbox"
                        aria-label="All listed"
                        checked={allShownOn}
                        onChange={() => updateActive((e) => {
                          const n = new Set(e.on)
                          for (const f of shown) { if (allShownOn) n.delete(f.index); else n.add(f.index) }
                          return { ...e, on: n }
                        })}
                      />
                    </th>
                    <SortTh k="name">Name on the slide</SortTh><SortTh k="type">Type</SortTh><SortTh k="position">Position</SortTh>
                    <SortTh k="colour">Colour</SortTh>{engine === 'boxes' && <SortTh k="shape">Shape</SortTh>}
                  </tr>
                </thead>
                <tbody>
                  {shown.map((f) => (
                    <tr key={f.index} className={active.on.has(f.index) ? 'is-on' : ''}>
                      <td><input type="checkbox" aria-label={`Draw ${labelOf(f)}`} checked={active.on.has(f.index)} onChange={() => toggle(f.index)} /></td>
                      <td>
                        <input
                          className="bp3-input lmap-name"
                          value={active.labels[f.index] ?? f.label}
                          onChange={(e) => { const v = e.target.value; updateActive((x) => ({ ...x, labels: { ...x.labels, [f.index]: v } })) }}
                        />
                        {active.on.has(f.index) && why.has(f.index) && <div className="lmap-why">Not drawn: {why.get(f.index)}</div>}
                      </td>
                      <td className="lmap-dim">{f.type}</td>
                      <td className="lmap-dim lmap-num">
                        {formatNumber(f.source?.start ?? f.start)}-{formatNumber(f.source?.end ?? f.end)} ({formatNumber(f.length)} bp{f.source?.partial ? ' in the selection' : ''})
                      </td>
                      <td>
                        <select
                          value={classOf(f)}
                          onChange={(e) => { const v = e.target.value; updateActive((x) => ({ ...x, klass: { ...x.klass, [f.index]: v } })) }}
                        >
                          {Object.keys(CLASS_LABELS).map((c) => <option key={c} value={c}>{CLASS_LABELS[c]}</option>)}
                        </select>
                        <span className="lmap-swatch" style={{ background: '#' + MAP_CLASSES[classOf(f)][0] }} />
                      </td>
                      {engine === 'boxes' && (
                        <td>
                          <select
                            aria-label={`Shape of ${labelOf(f)}`}
                            value={shapeOf(f)}
                            onChange={(e) => { const v = e.target.value; updateActive((x) => ({ ...x, shapes: { ...x.shapes, [f.index]: v } })) }}
                          >
                            {Object.keys(SHAPE_LABELS).map((k) => <option key={k} value={k}>{SHAPE_LABELS[k]}</option>)}
                          </select>
                        </td>
                      )}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
          <div className="lmap-divider lmap-divider--row" onMouseDown={(e) => startDrag(e, 'top')} />
          <div className="lmap-preview" data-tour="slide-preview">
            {engine === 'boxes' && boxesOk && (
              multi
                ? <MultiBoxesPreview
                    items={boxesResults.entries.map((x) => ({
                      res: x.res,
                      title: `${x.entry.title.trim() || defaultTitle(x.entry.docTitle)} (${formatNumber(x.entry.input.length)} bp)`,
                    }))}
                    barBp={chooseScaleBarBp(maxLengthBp)}
                    scaleCmPerKb={effectiveScale}
                  />
                : <SlidePreview res={boxesResults.entries[0].res} title={entries[0].title} />
            )}
            {engine === 'ogdraw-linear' && ogLinOk && (
              <img
                className="lmap-slide lmap-ogdraw"
                alt="Linear OGDRAW map"
                src={`data:image/svg+xml;charset=utf-8,${encodeURIComponent(ogLinOk.svg)}`}
              />
            )}
            {engine === 'ogdraw-circular' && ogCircOk && (
              <img
                className="lmap-slide lmap-ogdraw"
                alt="Circular OGDRAW map"
                src={`data:image/svg+xml;charset=utf-8,${encodeURIComponent(ogCircOk.svg)}`}
              />
            )}
          </div>
        </div>
      </div>
    </div>
  )
}

/** One construct layer inside the Boxes-to-scale SVG preview (shared by single and multi-construct previews). */
function BoxesLayer({ res, title, yOff = 0 }: { res: MapResult; title: string; yOff?: number }) {
  const lay = res.layout
  const W = lay.pageW ?? SLIDE_W_IN
  const x0 = lay.x0E / 914400
  const mw = lay.mapE / 914400
  const pt = (p: number) => p / 72
  const txt = (lines: string[], x: number, top: number, size: number, color: string, bold?: boolean, align: 'middle' | 'start' = 'middle') => lines.map((t, i) => (
    <text key={i} x={x} y={top + (i + 0.8) * size * 1.2} fontSize={size} fill={color} fontWeight={bold ? 700 : 400} textAnchor={align} fontFamily="Arial, Helvetica, sans-serif">{t}</text>
  ))
  const fs = pt(lay.pt)
  const titleX = lay.alignTitleLeft ? x0 : Math.max(0.45, Math.min(W - 0.45, x0 + mw / 2))
  return (
    <g transform={yOff ? `translate(0, ${yOff})` : undefined}>
      {lay.hasTitle && txt([title], titleX, lay.TITLE_TOP + 0.05, pt(lay.alignTitleLeft || (lay.TITLE_H ?? 1) <= 0.45 ? 18 : 24), '#1a1a1a', true, lay.alignTitleLeft ? 'start' : 'middle')}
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
      {lay.showLengthLine !== false && (
        <>
          <line x1={x0} x2={x0 + mw} y1={lay.scaleY} y2={lay.scaleY} stroke="#1a1a1a" strokeWidth={pt(3)} />
          <circle cx={x0} cy={lay.scaleY} r={0.06} fill="#1a1a1a" />
          <circle cx={x0 + mw} cy={lay.scaleY} r={0.06} fill="#1a1a1a" />
          {txt([`${res.L} bp`], x0 + mw / 2, lay.scaleTextTop + 0.02, pt((lay.scaleTextH ?? 1) <= 0.4 ? 14 : 18), '#1a1a1a')}
        </>
      )}
    </g>
  )
}

/** Single-construct slide preview drawn from the generator's own layout (inches). */
function SlidePreview({ res, title }: { res: MapResult; title: string }) {
  const lay = res.layout
  const W = lay.pageW ?? SLIDE_W_IN
  const H = lay.slideH
  return (
    <svg className="lmap-slide" viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="xMidYMid meet">
      <rect x="0" y="0" width={W} height={H} fill="#fff" />
      <BoxesLayer res={res} title={title} />
    </svg>
  )
}

/** Multi-construct slide preview (Boxes to scale): all constructs stacked at one shared cm/kb scale + shared scale bar. */
function MultiBoxesPreview({ items, barBp, scaleCmPerKb }: { items: { res: MapResult; title: string }[]; barBp: number; scaleCmPerKb: number }) {
  const W = Math.max(SLIDE_W_IN, ...items.map((x) => x.res.layout.pageW ?? SLIDE_W_IN))
  let y = 0.25
  const offsets: number[] = []
  for (const it of items) {
    offsets.push(y)
    y += it.res.layout.slideH + STACK_GAP_IN
  }
  const x0 = 0.85
  const barIn = mapWidthEmu(barBp, scaleCmPerKb) / 914400
  const barY = y + 0.15
  const H = Math.max(7.5, y + 1.0)
  const pt = (p: number) => p / 72
  return (
    <svg className="lmap-slide" viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="xMidYMid meet">
      <rect x="0" y="0" width={W} height={H} fill="#fff" />
      {items.map((it, i) => <BoxesLayer key={i} res={it.res} title={it.title} yOff={offsets[i]} />)}
      <line x1={x0} x2={x0 + barIn} y1={barY} y2={barY} stroke="#1a1a1a" strokeWidth={pt(3)} />
      <circle cx={x0} cy={barY} r={0.06} fill="#1a1a1a" />
      <circle cx={x0 + barIn} cy={barY} r={0.06} fill="#1a1a1a" />
      <text x={x0 + barIn / 2} y={barY + 0.34} fontSize={pt(18)} fill="#1a1a1a" textAnchor="middle" fontFamily="Arial, Helvetica, sans-serif">
        {formatScaleBarLabel(barBp)}
      </text>
    </svg>
  )
}
