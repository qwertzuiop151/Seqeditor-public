// The typed surface of the "Linear map" module: turns the annotations of an open sequence window into what the slide generator
// (linearMapCore.ts, ported from the standalone tool) reads, and exposes the few calls the window needs.
//
// Rules (2026-11-19 unless dated): every box exactly as wide as its bases; the user picks the annotations one by one;
// where two chosen ones overlap, the smaller lies on top of the bigger and is drawn shorter so the bigger stays visible as a frame
// (choice "C"); by default the usual element types are chosen but nothing that lies inside a flank (2026-10-26).
import { LinearMapCore } from './linearMapCore'

/** One annotation as the generator reads it (1-based inclusive coordinates, like the GenBank file). */
export interface MapFeature {
  index: number
  /** The annotation's id in the open window, so a click on the map finds it again. */
  id: string
  type: string
  label: string
  parts: { start: number; end: number; strand: number }[]
  start: number
  end: number
  length: number
  strand: number
  qualifiers: Record<string, string[]>
  /** A primer (PCR_primer, primer_bind, or anything from the primer bucket): left out of the module unless primers are shown. */
  isPrimer?: boolean
  /** In a slice of a construct (sliceMapInput): where the annotation lies in the construct, and whether the slice cut it. */
  source?: { start: number; end: number; partial: boolean }
}

export interface MapInput {
  length: number
  sequence: string
  features: MapFeature[]
  warnings: string[]
}

/** The colour classes of the slide (fill, text), colour-blind safe (Okabe-Ito). */
export const MAP_CLASSES = LinearMapCore.CLASSES as unknown as Record<string, [string, string]>
export const CLASS_LABELS: Record<string, string> = {
  flank: 'Flank', cds: 'CDS', promoter: 'Promoter', terminator: 'Terminator', utr: 'UTR', rna_element: 'RNA', origin: 'Origin', other: 'Other',
}

/** The shapes a box can take on the slide, keyed by PowerPoint's preset name (arrow, block arrow, chevron point in the annotation's direction). */
export const SHAPE_LABELS: Record<string, string> = {
  rect: 'Rectangle', flowChartAlternateProcess: 'Slightly rounded', roundRect: 'Rounded rectangle', homePlate: 'Arrow',
  rightArrow: 'Block arrow', chevron: 'Chevron', ellipse: 'Oval', octagon: 'Octagon',
}

interface OveAnnotation {
  id?: string
  name?: string
  type?: string
  start: number
  end: number
  forward?: boolean
  strand?: number
  locations?: { start: number; end: number }[]
  notes?: Record<string, unknown>
}
interface OveSequenceData {
  sequence?: string
  circular?: boolean
  features?: Record<string, OveAnnotation> | OveAnnotation[]
  primers?: Record<string, OveAnnotation> | OveAnnotation[]
}

/** The annotation types that are primers (2026-11-23: both are left out of the linear map by default). */
const PRIMER_TYPE = /^(PCR_primer|primer_bind|primer)$/i

/**
 * The annotations the window works with (2026-11-23: primers hidden by default, with a tick box to take them
 * back in): without `showPrimers` every primer is left out of the list, the sequence view and the slide.
 */
export const visibleFeatures = (input: MapInput, showPrimers: boolean): MapFeature[] =>
  showPrimers ? input.features : input.features.filter((f) => !f.isPrimer)

const listOf = (bucket: OveSequenceData['features']): OveAnnotation[] => (!bucket ? [] : Array.isArray(bucket) ? bucket : Object.values(bucket))

/**
 * The open window's annotations in the generator's shape. Both buckets are read (a primer can live in either, issue #92). A range that
 * runs over the origin of a circular construct (start after end) becomes two parts; a joined feature keeps its parts.
 */
export function mapInputFromSequenceData(sd: OveSequenceData): MapInput {
  const sequence = String(sd.sequence ?? '')
  const n = sequence.length
  const anns = [...listOf(sd.features).map((a) => ({ a, bucket: 'features' })), ...listOf(sd.primers).map((a) => ({ a, bucket: 'primers' }))]
  const features: MapFeature[] = []
  for (const { a, bucket } of anns) {
    if (typeof a?.start !== 'number' || typeof a?.end !== 'number') continue
    const strand = a.strand === -1 || a.forward === false ? -1 : 1
    const ranges = a.locations && a.locations.length ? a.locations : [{ start: a.start, end: a.end }]
    const parts: MapFeature['parts'] = []
    for (const r of ranges) {
      if (r.start <= r.end) parts.push({ start: r.start + 1, end: r.end + 1, strand })
      else if (n) { parts.push({ start: r.start + 1, end: n, strand }, { start: 1, end: r.end + 1, strand }) }
    }
    if (!parts.length) continue
    const qualifiers: Record<string, string[]> = {}
    for (const [k, v] of Object.entries(a.notes ?? {})) qualifiers[k] = (Array.isArray(v) ? v : [v]).map(String)
    const type = String(a.type || (bucket === 'primers' ? 'primer_bind' : 'misc_feature'))
    features.push({
      index: features.length,
      id: String(a.id ?? features.length),
      type,
      label: String(a.name || '').trim() || type,
      parts,
      start: Math.min(...parts.map((p) => p.start)),
      end: Math.max(...parts.map((p) => p.end)),
      length: parts.reduce((s, p) => s + p.end - p.start + 1, 0),
      strand,
      qualifiers,
      isPrimer: bucket === 'primers' || PRIMER_TYPE.test(type),
      // ACROSS THE ORIGIN (whole-app review, tools-misc-electron-main-scripts-20/21): its parts run to the end and on from base 1, so the
      // smallest and largest part ends would read 1..N; the real range (start after end) is kept as its place in the construct, which the
      // list, the notes and the shape names state
      ...(a.start > a.end && n ? { source: { start: a.start + 1, end: a.end + 1, partial: false } } : {}),
    })
  }
  return { length: n, sequence, features, warnings: [] }
}

/**
 * Only the selected stretch of a construct (2026-11-19: only the selection is shown): the bases from `start` to `end`
 * (1-based inclusive; `start` after `end` = a selection across the origin of a circular construct, a project rule) and every annotation that
 * lies in it, in the slice's own coordinates. An annotation that runs past an edge is cut there and says so (`source.partial`); `source` keeps
 * where it lies in the construct.
 */
export function sliceMapInput(input: MapInput, start: number, end: number): MapInput {
  const n = input.length
  const L = start <= end ? end - start + 1 : n - start + 1 + end
  const sequence = start <= end ? input.sequence.slice(start - 1, end) : input.sequence.slice(start - 1) + input.sequence.slice(0, end)
  const features: MapFeature[] = []
  for (const f of input.features) {
    const parts: MapFeature['parts'] = []
    for (const p of f.parts) {
      const len = p.end - p.start + 1
      const o = (p.start - start + n) % n // where the part begins, counted from the slice's first base (0-based)
      for (const from of [o, o - n]) {
        // the part as it stands from the slice's start, and once more one turn earlier (a part that begins before the slice and runs into it)
        const a = Math.max(from, 0), b = Math.min(from + len - 1, L - 1)
        if (a <= b) parts.push({ start: a + 1, end: b + 1, strand: p.strand })
      }
    }
    if (!parts.length) continue
    parts.sort((x, y) => x.start - y.start)
    // the two halves of an annotation across the origin meet again in the slice: one piece, as on the construct
    for (let i = parts.length - 1; i > 0; i--) {
      if (parts[i].start === parts[i - 1].end + 1 && parts[i].strand === parts[i - 1].strand) { parts[i - 1].end = parts[i].end; parts.splice(i, 1) }
    }
    const length = parts.reduce((s, p) => s + p.end - p.start + 1, 0)
    features.push({
      ...f,
      index: features.length,
      parts,
      start: Math.min(...parts.map((p) => p.start)),
      end: Math.max(...parts.map((p) => p.end)),
      length,
      source: { start: f.source?.start ?? f.start, end: f.source?.end ?? f.end, partial: length < f.length },
    })
  }
  return { length: L, sequence, features, warnings: input.warnings }
}

/** The colour class the generator gives a feature by default, or null for a type that is not chosen by default. */
export const defaultClassOf = (f: MapFeature): string | null => LinearMapCore.defaultClassOf(f)
/** The features chosen when nobody chose: the usual element types, nothing inside a flank. */
export const defaultSelection = (input: MapInput): number[] => LinearMapCore.defaultSelection(input)
export const defaultTitle = (name: string): string => LinearMapCore.defaultTitle(name)
/** The shape chosen for the annotation's type (a flank and every type left out: Rectangle). */
export const defaultShapeOf = (f: MapFeature): string => LinearMapCore.defaultShapeOf(f)
export const wrapLines = (text: string, maxWidthIn: number, pt: number): string[] => LinearMapCore.wrapLines(text, maxWidthIn, pt)
export const SLIDE_W_IN: number = LinearMapCore.SLIDE_W_EMU / 914400

/** An annotation as `stackOverlaps` takes it: its parts in the drawn stretch, its position in the list, its colour class (a flank lies lowest). */
export interface Stackable { index: number; klass: string; parts: { start: number; end: number }[] }
/** One drawn annotation after `stackOverlaps`: `pieces` = its parts clipped to the stretch (1-based inclusive), `z` = draw order (0 lowest). */
export interface Stacked<F extends Stackable> { f: F; pieces: [number, number][]; len: number; z: number; depth: number; onTopOf: F | null }
/**
 * Where annotations lie on each other, by rule C of 2026-11-19 (the one rule for the "Boxes to scale" map and for the framed OGDRAW
 * map): a flank lowest, then the longest first; every later one lies on an earlier one it overlaps. `rs`..`re` is the stretch drawn.
 */
export const stackOverlaps = <F extends Stackable>(selected: F[], rs: number, re: number): { drawn: Stacked<F>[]; hidden: { f: F; reason: string }[] } =>
  // the generator is plain JS: the fields z, depth and onTopOf are added after its first push, which its inferred type does not show
  LinearMapCore.stackOverlaps(selected, rs, re) as unknown as { drawn: Stacked<F>[]; hidden: { f: F; reason: string }[] }

export interface MapOptions {
  fileName: string
  title: string
  /** 1-based inclusive; omitted = the whole sequence. */
  region?: [number, number]
  /**
   * For a map of a SELECTION (the input is a slice, sliceMapInput): where the stretch lies in the construct, 1-based inclusive, start after
   * end = across the origin. The slide notes then name the stretch by these numbers; the features state their own construct range through
   * `source`. Without it the notes of a selection read "bases 1..1800" for bases 2301..4100 (whole-app review 22.11.2026).
   */
  constructRange?: { start: number; end: number }
  selected: number[]
  classOverrides: Record<number, string>
  labelOverrides: Record<number, string>
  /** A key of SHAPE_LABELS per feature index; a feature without one is a rectangle. */
  shapeOverrides?: Record<number, string>
  /** Physical scale on the PowerPoint slide (cm per kb). */
  scaleCmPerKb?: number
  /** Compact vertical padding (used when stacking multiple constructs on one slide). */
  compact?: boolean
  /** Draw the dot-ended length line under the map (default true; set false when stacked with a shared scale bar). */
  showLengthLine?: boolean
  /** Left-align the construct title above the backbone (used on multi-construct slides). */
  alignTitleLeft?: boolean
}

/** One box of the slide as the window's preview draws it (inches). */
export interface LayoutBox {
  f: MapFeature
  l: number; r: number; top: number; bottom: number
  fl: number; fr: number; cx: number
  /** Where the name inside the box can stand: the free stretch within the shape's text area. */
  tl: number; tr: number
  /** The height text has inside the shape (inches), and how far the outline's top edge lies inside the box where an outside name's line leaves it. */
  th: number; edgeDy: number
  shape: string
  /** Arrow or chevron of a reverse annotation: drawn pointing left. */
  flip: boolean
  fill: string; textColor: string
  mode: 'in' | 'out' | 'none'
  side?: number
  ll?: number; lr?: number; lt?: number; lb?: number; ax?: number
  outLines?: string[]
}
export interface MapResult {
  bytes: Uint8Array
  outName: string
  log: string[]
  L: number
  layout: {
    boxes: LayoutBox[]; cy: number; slideH: number; pageW?: number; x0E: number; mapE: number; hasTitle: boolean
    alignTitleLeft?: boolean; showLengthLine?: boolean
    TITLE_TOP: number; TITLE_H?: number; scaleY: number; scaleTextTop: number; scaleTextH?: number; pt: number
  }
  drawn: { f: MapFeature; coveredBy: MapFeature | null }[]
  notDrawn: { f: MapFeature; reason: string }[]
}

/** A box's outline as the preview draws it (inches): a polygon, or a rectangle with corner radius `rx`. Same geometry as the file. */
export const outlineOf = (b: LayoutBox): { points?: [number, number][]; rx?: number; ellipse?: boolean } => LinearMapCore.outlineOf(b)

/** The slide for the current choice: the PowerPoint bytes, the layout for the preview, and the notes. */
export function makeLinearMap(input: MapInput, o: MapOptions): MapResult {
  return LinearMapCore.makeFromParsed(input, o) as unknown as MapResult
}

/** Stack multiple Boxes-to-scale construct layouts on ONE PowerPoint slide, each in its own group, with one shared scale bar. */
export function makeMultiLinearMapPptx(
  entries: readonly { layout: MapResult['layout']; fileName: string; title: string; L: number }[],
  sharedBar: { barEmu: number; label: string } | null,
  ctx: { title: string; fileName: string; now?: Date },
  notes: string[],
): Uint8Array {
  return LinearMapCore.buildMultiPptx(entries, sharedBar, ctx, notes) as unknown as Uint8Array
}
