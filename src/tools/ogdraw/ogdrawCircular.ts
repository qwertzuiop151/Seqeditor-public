// The circular OGDRAW map: GeneMap::Plastome (OGDRAW 1.1.1) createMap with everything it calls, ported line by line into the drawing
// model (ogdrawModel.ts). Perl sub names are kept as function names so each step can be read against the original.
//
// Deviations from 1.1.1 (everything else is meant to be identical, checked against the original Perl in dev/ogdraw/):
// - defect a (MIN_SPLIT_SIZE drops long spliced genes): see ogdrawReadContents.ts;
// - defect b (a feature across the origin is labelled half a turn away, next to a different block): its label angle is the middle of its
//   own arc (crossing 0 degrees), and it gets the black frame every other block of its width gets (1.1.1 measured its width as negative);
// - defect c (the skipped element; Z00044's rps12 intron as a 294 degree white arc): see ogdrawReadContents.ts;
// - restriction sites (addRestrictionSites) are not ported: OGDRAW's drawing path (drawgenemap) never adds them.
// Additions, both off by default so the strict map stays 1.1.1: plasmid mode (`drawAllChosen`, see CircularOptions) and the two grey
// direction arrows of OGDRAW 1.2/1.3.1 (`directionArrows`, drawDirectionArrows).
import { classesFor, drawableClass, guessOrganelle, isDefaultDrawable, makeClassifier, tidyUpName, type Classifiable, type ColourByName, type OgdrawClass, type Organelle } from './ogdrawClasses'
import { PsCanvas, perlNumEq, usFormatNumber, type OgdrawDrawing, type Rgb } from './ogdrawModel'
import { bpSeqFromRecord, MAX_GENE_SIZE, readContents } from './ogdrawReadContents'
import { plasmidModeRecord, type OgdrawRecord } from './ogdrawRecord'

const MAX_LABEL_LENGTH = 16
const MIN_INNER = 1.4
const MIN_OUTER = 1.1
const MIN_OPT_OUTER = 1.2
const MIN_OPT_INNER = 1.8
const MAX_OPT_RUNS = 3
const LABEL_SHIFT = 3.9
const MIN_FRAMED_FEATURE_WIDTH = 0.3
const CENTER_X = 600
const CENTER_Y = 600
const PS_X_SIZE = 1200
const PS_Y_SIZE = 1200
const OPERON_WIDTH = 7.5
const PI = 3.1415926535897932384626433832795

const MAIN_RADIUS = 387.5
const OPT_OUTER_RADIUS = MAIN_RADIUS + 67.5
const OPT_INNER_RADIUS = MAIN_RADIUS - 67.5
const INSIDE_FEATURE_RADIUS = MAIN_RADIUS - 12.15
const OUTSIDE_FEATURE_RADIUS = MAIN_RADIUS + 12.15
const INSIDE_LABEL_RADIUS = MAIN_RADIUS - 27.5
const OUTSIDE_LABEL_RADIUS = MAIN_RADIUS + 27.5

const rad = (deg: number): number => (deg / 360) * 2 * PI

export interface CircularOptions {
  /** Draw the GC content graph (Plastome->new gc_cont => 1). Off in drawgenemap. */
  gcGraph?: boolean
  /** Inverted repeat borders (setIRA/setIRB), 1-based: IRA start/end, IRB start/end. Drawn only when all four are given and non-zero. */
  ir?: { iraStart: number; iraEnd: number; irbStart: number; irbEnd: number }
  /** createMap full_legend: list every class, not only the ones found. */
  fullLegend?: boolean
  /** setTidy(1) (drawgenemap --tidy). */
  tidy?: boolean
  /** Deviation switches, for measuring against the original; all on by default. */
  fixLongSplicedGenes?: boolean
  fixOriginLabel?: boolean
  fixSkippedElement?: boolean
  /**
   * Plasmid mode ("draw all chosen", 24.11.2026): every chosen annotation is drawn. Genes OGDRAW knows keep its class, colour and
   * legend row; every other annotation is coloured by its feature type with one legend row per type (ogdrawClasses TYPE_CLASSES); the
   * legend lists only what the map shows; the centre names the construct (`title`) where the record names no organism.
   */
  drawAllChosen?: boolean
  /** The annotations to draw (OgdrawFeature.index, i.e. MapFeature.index); omitted = all. Only with drawAllChosen. */
  chosen?: readonly number[]
  /** The construct's name for the centre in plasmid mode (default: the record's LOCUS name). */
  title?: string
  /** The two grey arrows of OGDRAW 1.2/1.3.1 at 12 o'clock: outside genes read counterclockwise, inside genes clockwise. */
  directionArrows?: boolean
  /** Plasmid mode: the colour class chosen per annotation in the Linear map window, by OGDRAW's name of the annotation. */
  colourByName?: ColourByName
}

/** One entry of OGDRAW's feature list (Plastome::_read_contents). */
export interface CircFeature {
  name: string
  start: number
  extent: number
  type: string
  strand: number
  labelAngle: number
  optimizedAngle: number | undefined
  ID: number
}

interface Label { name: string; angle: number; ID: number; is_optimized?: boolean }
interface Cluster { start: number; end: number; startID?: number; endID?: number }

export interface CircularResult {
  drawing: OgdrawDrawing
  organelle: Organelle
  /** labelsOK: false when a name is 16 characters or longer ("Some labels are too long!"). */
  labelsOk: boolean
  featureList: CircFeature[]
}

/** Plastome::_read_contents: the feature list in degrees, sorted by label angle, descending. */
export function readCircularFeatureList(record: OgdrawRecord, opts: Pick<CircularOptions, 'fixLongSplicedGenes' | 'fixOriginLabel' | 'fixSkippedElement' | 'drawAllChosen'> = {}): CircFeature[] {
  const seq = bpSeqFromRecord(record)
  const { kept } = readContents(seq, 'circular', {
    sameSpanRemoval: opts.fixLongSplicedGenes === false, checkEveryElement: opts.fixSkippedElement !== false, keepAll: !!opts.drawAllChosen,
  })
  const list: CircFeature[] = kept.map((k, counter) => {
    const featStart = (k.start / record.length) * 360
    const featExtent = (k.end / record.length) * 360
    let labelAngle = (featStart + featExtent) / 2
    // defect b: across the origin the middle of the arc lies on the other side of 0 degrees
    if (opts.fixOriginLabel !== false && featStart > featExtent) {
      labelAngle = (featStart + featExtent + 360) / 2
      if (labelAngle >= 360) labelAngle -= 360
    }
    return { name: k.name, start: featStart, extent: featExtent, type: k.type, strand: k.strand, labelAngle, optimizedAngle: undefined, ID: counter }
  })
  return list.sort((a, b) => b.labelAngle - a.labelAngle)
}

/** Everything a map needs besides the feature list. */
interface MapState {
  record: OgdrawRecord
  organelle: Organelle
  classes: readonly OgdrawClass[]
  featureList: CircFeature[]
  tidy: boolean
  /** Plasmid mode: the class of every annotation (makeClassifier); absent = OGDRAW's classes only. */
  classify?: (f: Classifiable) => OgdrawClass | null
  /** Plasmid mode: the type rows found, for the legend. */
  typeRows?: Map<string, OgdrawClass>
  /** Plasmid mode: the construct's name for the centre. */
  title?: string
}

const drawable = (s: MapState, f: Classifiable) => (s.classify ? s.classify(f) : drawableClass(s.classes, f))

/** Plastome::_preprocess_feature_list: a gene of no class becomes 'other' ("other genes"), unless an rRNA name or at a drawn angle. */
export function preprocessFeatureList(s: MapState): void {
  const seen: number[] = []
  // OGDRAW's own classes decide "other genes", also in plasmid mode
  for (const f of s.featureList) if (drawableClass(s.classes, f)) seen.push(f.labelAngle)
  for (const f of s.featureList) {
    if (!isDefaultDrawable(s.organelle, s.classes.length, f) && f.type === 'gene' && !/(^rrn.*)|(^rn.*)/i.test(f.name) && !seen.some((a) => perlNumEq(a, f.labelAngle))) {
      f.type = 'other'
    }
  }
}

/** Plastome::_identify_clusters: runs of labels closer than `factor` degrees per label. */
export function identifyClusters(factor: number, labels: Label[]): { clusters: Cluster[]; found: boolean } {
  const clusters: Cluster[] = []
  let found = false
  const end = labels.length - 1
  for (let startIndex = 0; startIndex <= labels.length - 1; startIndex++) {
    for (let endIndex = end; endIndex >= startIndex; endIndex--) {
      const rangeSum = labels[startIndex].angle - labels[endIndex].angle
      const required = (endIndex - startIndex) * factor
      if (rangeSum < required) {
        found = true
        const offset = endIndex - startIndex
        clusters.push({ start: startIndex, startID: labels[startIndex].ID, end: startIndex + offset, endID: labels[startIndex + offset].ID })
        startIndex = endIndex
        break
      }
    }
  }
  return { clusters, found }
}

const inRange = (x: number, a: number, b: number): boolean => Number.isInteger(x) && x >= a && x <= b

/** Plastome::_combine_overlapping (the indices of the copy drift after the first merge, as in the Perl). */
export function combineOverlapping(clusters: Cluster[]): Cluster[] {
  const comb = [...clusters]
  for (let d = 0; d < clusters.length - 1; d++) {
    if (inRange(clusters[d + 1].start, clusters[d].start, clusters[d].end) || inRange(clusters[d + 1].end, clusters[d].start, clusters[d].end)) {
      const merged: Cluster = { start: clusters[d].start, end: clusters[d + 1].end, startID: clusters[d + 1].endID }
      comb.splice(d, 2)
      comb.unshift(merged)
    }
  }
  return comb
}

/** Plastome::_recalculate_angles: spread each cluster evenly around its centre; drop labels that never clustered from the list. */
export function recalculateAngles(featureList: CircFeature[], clusters: Cluster[], minimal: number, labels: Label[]): void {
  for (const cluster of clusters) {
    const range: { ID: number; angle: number }[] = []
    for (let c = cluster.start; c <= cluster.end; c++) {
      for (const f of featureList) {
        if (f.ID === labels[c].ID) range.unshift({ ID: f.ID, angle: f.optimizedAngle || f.labelAngle })
      }
    }
    const center = (range[range.length - 1].angle + range[0].angle) / 2
    const count = range.length - 1
    const newStart = center - (count * minimal) / 2
    for (let c = 0; c <= count; ++c) {
      for (const f of featureList) if (f.ID === range[c].ID) f.optimizedAngle = newStart + c * minimal
      for (const l of labels) {
        if (l.ID === range[c].ID) { l.angle = newStart + c * minimal; l.is_optimized = true }
      }
    }
  }
  let e = 0
  while (e < labels.length) {
    if (!labels[e].is_optimized) labels.splice(e, 1)
    ++e
  }
}

/** Plastome::_clean_up_labels: collect the outside (+) and inside (-) labels and pull clusters apart. */
export function cleanUpLabels(s: MapState): void {
  const local = [...s.featureList]
  const outside: Label[] = []
  const inside: Label[] = []
  for (const e of local) {
    if (e.type === 'intron') continue
    if (e.strand === 1 && drawable(s, e)) { outside.push({ name: e.name, angle: e.labelAngle, ID: e.ID }); break }
  }
  for (const e of local) {
    if (e.type === 'intron') continue
    if (e.strand === -1 && drawable(s, e)) { inside.push({ name: e.name, angle: e.labelAngle, ID: e.ID }); break }
  }
  for (let c = 1; c <= local.length - 1; c++) {
    const f = local[c]
    if (f.type === 'intron' || f.type === '_operon_') continue
    if (outside.length >= 1 && f.strand === 1 && !perlNumEq(outside[outside.length - 1].angle, f.labelAngle)) {
      if (drawable(s, f)) outside.push({ name: f.name, angle: f.labelAngle, ID: f.ID })
    }
    if (inside.length >= 1 && f.strand === -1 && !perlNumEq(inside[inside.length - 1].angle, f.labelAngle)) {
      if (drawable(s, f)) inside.push({ name: f.name, angle: f.labelAngle, ID: f.ID })
    }
  }
  // the Perl's flag comes from the INSIDE call only (the outside result is overwritten), and after the first round it jumps back to
  // the exit test with the OPT factors (goto BYPASS)
  let outer = identifyClusters(MIN_OUTER, outside)
  let inner = identifyClusters(MIN_INNER, inside)
  let counter = 0
  for (;;) {
    if (!inner.found || counter === MAX_OPT_RUNS) break
    const combOut = combineOverlapping(outer.clusters)
    const combIn = combineOverlapping(inner.clusters)
    recalculateAngles(s.featureList, combOut, MIN_OPT_OUTER, outside)
    recalculateAngles(s.featureList, combIn, MIN_OPT_INNER, inside)
    outer = identifyClusters(MIN_OPT_OUTER, outside)
    inner = identifyClusters(MIN_OPT_INNER, inside)
    counter++
  }
}

/** Plastome::_calc_shiftSSC: rotate the map so the small single copy region sits at 270 degrees (6 o'clock). */
function calcShiftSSC(length: number, ir: CircularOptions['ir']): number {
  if (!ir || !ir.iraStart || !ir.iraEnd || !ir.irbStart || !ir.irbEnd) return 0
  const iraEnd = (ir.iraEnd / length) * 360
  const irbStart = (ir.irbStart / length) * 360
  return (iraEnd + irbStart) / 2 - 270
}

/** Width of an arc from `start` to `extent` degrees, as drawn (defect b: across 0 degrees it is not negative). */
const arcWidth = (start: number, extent: number, fix: boolean): number => (fix && extent < start ? extent - start + 360 : extent - start)

function drawOutsideFeature(ps: PsCanvas, extent: number, start: number, color: Rgb, type: string, fix: boolean): void {
  if (type === 'intron') {
    ps.setlinewidth(24.8); ps.setcolour(...color); ps.arc(CENTER_X, CENTER_Y, OUTSIDE_FEATURE_RADIUS, start + 0.1, extent - 0.1)
    return
  }
  if (arcWidth(start, extent, fix) > MIN_FRAMED_FEATURE_WIDTH) {
    ps.role = 'feature-frame'
    ps.setlinewidth(25); ps.setcolour('black'); ps.arc(CENTER_X, CENTER_Y, OUTSIDE_FEATURE_RADIUS + 0.6, start, extent)
    ps.role = 'feature'
    ps.setlinewidth(24.8); ps.setcolour(...color); ps.arc(CENTER_X, CENTER_Y, OUTSIDE_FEATURE_RADIUS, start + 0.1, extent - 0.1)
  } else {
    ps.setlinewidth(25); ps.setcolour(...color); ps.arc(CENTER_X, CENTER_Y, OUTSIDE_FEATURE_RADIUS + 0.6, start, extent)
  }
}

function drawInsideFeature(ps: PsCanvas, extent: number, start: number, color: Rgb, type: string, fix: boolean): void {
  if (type === 'intron') {
    ps.setlinewidth(24.8); ps.setcolour(...color); ps.arc(CENTER_X, CENTER_Y, INSIDE_FEATURE_RADIUS, start + 0.1, extent - 0.1)
    return
  }
  if (arcWidth(start, extent, fix) > MIN_FRAMED_FEATURE_WIDTH) {
    ps.role = 'feature-frame'
    ps.setlinewidth(25); ps.setcolour('black'); ps.arc(CENTER_X, CENTER_Y, INSIDE_FEATURE_RADIUS - 0.6, start, extent)
    ps.role = 'feature'
    ps.setlinewidth(24.8); ps.setcolour(...color); ps.arc(CENTER_X, CENTER_Y, INSIDE_FEATURE_RADIUS, start + 0.1, extent - 0.1)
  } else {
    ps.setlinewidth(25); ps.setcolour(...color); ps.arc(CENTER_X, CENTER_Y, INSIDE_FEATURE_RADIUS - 0.6, start, extent)
  }
}

/** Plastome::_write_outside_label / _write_inside_label: radial label, moved to its optimized angle with a kinked leader line. */
function writeLabel(ps: PsCanvas, outsideLabel: boolean, name: string, labelangle: number, radius: number, optLabelangle: number, shiftSSC: number): void {
  ps.setcolour('black')
  ps.setlinewidth(0.25)
  ps.role = 'label'
  const stringX = Math.cos(rad(labelangle)) * radius
  const stringY = Math.sin(rad(labelangle)) * radius
  const shiftX = Math.sin(rad(labelangle)) * LABEL_SHIFT
  const shiftY = Math.cos(rad(labelangle)) * LABEL_SHIFT
  const rightHalf = labelangle <= 90 || labelangle >= 270
  // the left/right alignment: an outside label reads outwards, an inside one inwards
  const alignNear = outsideLabel ? 'left' : 'right'
  const alignFar = outsideLabel ? 'right' : 'left'
  if (optLabelangle !== shiftSSC * -1) {
    const optR = outsideLabel ? OPT_OUTER_RADIUS : OPT_INNER_RADIUS
    const ox = Math.cos(rad(optLabelangle)) * optR
    const oy = Math.sin(rad(optLabelangle)) * optR
    const osx = Math.sin(rad(optLabelangle)) * LABEL_SHIFT
    const osy = Math.cos(rad(optLabelangle)) * LABEL_SHIFT
    if (rightHalf) ps.text({ align: alignNear === 'left' ? undefined : 'right', rotate: optLabelangle }, CENTER_X + ox + osx, CENTER_Y + oy - osy, name)
    else ps.text({ align: alignFar === 'left' ? undefined : 'right', rotate: optLabelangle + 180 }, CENTER_X + ox - osx, CENTER_Y + oy + osy, name)
    const lineR = outsideLabel ? OPT_OUTER_RADIUS - 2 : OPT_INNER_RADIUS + 2
    const kinkR = outsideLabel ? radius + 25 : radius - 25
    ps.role = 'label-line'
    ps.line(CENTER_X + stringX, CENTER_Y + stringY, CENTER_X + Math.cos(rad(labelangle)) * kinkR, CENTER_Y + Math.sin(rad(labelangle)) * kinkR)
    ps.linextend(CENTER_X + Math.cos(rad(optLabelangle)) * lineR, CENTER_Y + Math.sin(rad(optLabelangle)) * lineR)
    return
  }
  if (rightHalf) ps.text({ align: alignNear === 'left' ? undefined : 'right', rotate: labelangle }, CENTER_X + stringX + shiftX, CENTER_Y + stringY - shiftY, name)
  else ps.text({ align: alignFar === 'left' ? undefined : 'right', rotate: labelangle + 180 }, CENTER_X + stringX - shiftX, CENTER_Y + stringY + shiftY, name)
}

/**
 * Plastome::_draw_legend: a box per class, bottom left upwards, in reverse table order; by default only classes found in the map. In
 * plasmid mode the type rows follow above OGDRAW's rows, one per legend text, alphabetically.
 */
export function legendEntries(s: Pick<MapState, 'classes' | 'classify' | 'typeRows'> & { featureList: readonly Classifiable[] }, fullLegend: boolean): OgdrawClass[] {
  const found = new Set<string>()
  for (const f of s.featureList) {
    const c = s.classify ? s.classify(f) : drawableClass(s.classes, f) // _classify_feature
    if (c) found.add(c.fullname)
  }
  const out = [...s.classes].reverse().filter((entry) => fullLegend || (entry.fullname !== '' && entry.drawflag && found.has(entry.fullname)))
  const rows = new Map<string, OgdrawClass>()
  for (const c of s.typeRows?.values() ?? []) if (found.has(c.fullname) && !out.some((o) => o.fullname === c.fullname)) rows.set(c.fullname, c)
  return [...out, ...[...rows.values()].sort((a, b) => a.fullname.localeCompare(b.fullname))]
}

function drawLegend(s: MapState, ps: PsCanvas, fullLegend: boolean): void {
  const legend = legendEntries(s, fullLegend)
  ps.role = 'legend'
  ps.name = undefined
  ps.setfont('Helvetica', 12)
  let c = 0
  for (const entry of legend) {
    ps.setcolour('black')
    ps.setlinewidth(2)
    ps.box(10, 10 + c * 15, 20, 20 + c * 15)
    ps.text({}, 25, 11 + c * 15, entry.fullname)
    ps.setcolour(...entry.color)
    ps.box(10.1, 10.1 + c * 15, 19.9, 19.9 + c * 15, true)
    c++
  }
}

/**
 * The first centre line: the organism as OGDRAW writes it (BioPerl binomial, first '.' and anything from ", " on removed), "unknown
 * organism" without one; in plasmid mode (`construct` given) the construct's name, unchanged, where the record names no organism.
 */
export function centreName(record: Pick<OgdrawRecord, 'organism'>, construct?: string): string {
  if (record.organism === null && construct !== undefined && construct !== '') return construct
  return (record.organism ?? 'unknown organism').replace(/\./, '').replace(/\s\S*,\s.*/, '')
}

/**
 * The two direction arrows of OGDRAW 1.2/1.3.1 ("Show direction of transcription"), which 1.1.1 lacks: grey curved arrows at 12 o'clock,
 * the outer one beyond the outside labels pointing counterclockwise (the reading direction of the genes outside the circle), the inner
 * one inside the inside labels pointing clockwise. Geometry measured on two published 1.2-style maps (PMC4873274 Fig. 1, an unedited
 * OGDRAW 1.2 map, and PMC6393795 Fig. 3), in units of the main radius R, then set in OGDRAW's points (R = 387.5): outer arrow on the
 * radius of the shifted outside labels (1.174 R measured 1.168..1.18 R), tail at 90 degrees, head from 95.4 to 98.4 degrees; inner arrow on
 * the radius of the shifted inside labels (0.826 R, measured 0.822..0.830 R in the unedited map), tail at 90, head from 83.5 to 79.1
 * degrees; shaft 3 pt, head 13.5 pt wide; grey 180 (measured 178..181 in the JPEG, OGDRAW's own GC-bar grey).
 */
export function drawDirectionArrows(ps: PsCanvas): void {
  ps.role = 'strand-arrow'
  ps.name = undefined
  ps.setcolour(180, 180, 180)
  const at = (r: number, deg: number): [number, number] => [CENTER_X + Math.cos(rad(deg)) * r, CENTER_Y + Math.sin(rad(deg)) * r]
  const arrow = (r: number, tail: number, base: number, tip: number) => {
    ps.setlinewidth(3)
    ps.arc(CENTER_X, CENTER_Y, r, Math.min(tail, base), Math.max(tail, base))
    ps.polygon([at(r - 6.75, base), at(r + 6.75, base), at(r, tip)])
  }
  arrow(OPT_OUTER_RADIUS, 90, 95.4, 98.4)
  arrow(OPT_INNER_RADIUS, 90, 83.5, 79.1)
}

/** Plastome::_create_graph. */
function createGraph(s: MapState, shiftSSC: number, fullLegend: boolean, fixOrigin: boolean, arrows: boolean): PsCanvas {
  const ps = new PsCanvas(PS_X_SIZE, PS_Y_SIZE)
  ps.setfont('Helvetica', 10)
  const mapname = centreName(s.record, s.classify ? (s.title ?? s.record.locusName) : undefined)
  const seen: number[] = []
  for (const ff of s.featureList) {
    if (seen.some((a) => perlNumEq(a, ff.labelAngle))) continue
    let featName = ff.name
    if (s.tidy) {
      const featSize = Math.abs((ff.extent - ff.start) * (s.record.length / 360))
      if (featSize > MAX_GENE_SIZE) continue
      featName = tidyUpName(featName)
    }
    const cls = drawable(s, ff)
    if (cls) {
      if (ff.type === '_operon_') continue
      ps.name = ff.name
      ps.role = 'feature'
      const opt = (ff.optimizedAngle ?? 0) - shiftSSC
      if (ff.strand === 1) {
        drawOutsideFeature(ps, ff.extent - shiftSSC, ff.start - shiftSSC, cls.color, ff.type, fixOrigin)
        if (ff.type !== 'intron') writeLabel(ps, true, featName, ff.labelAngle - shiftSSC, OUTSIDE_LABEL_RADIUS, opt, shiftSSC)
      } else {
        drawInsideFeature(ps, ff.extent - shiftSSC, ff.start - shiftSSC, cls.color, ff.type, fixOrigin)
        if (ff.type !== 'intron') writeLabel(ps, false, featName, ff.labelAngle - shiftSSC, INSIDE_LABEL_RADIUS, opt, shiftSSC)
      }
      seen.push(ff.labelAngle)
    }
  }
  ps.name = undefined
  ps.role = 'main-circle'
  ps.setcolour('black')
  ps.setlinewidth(3)
  ps.circle(CENTER_X, CENTER_Y, MAIN_RADIUS)
  if (arrows) drawDirectionArrows(ps)
  for (const ff of s.featureList) {
    if (drawable(s, ff) && ff.type === '_operon_') {
      ps.setlinewidth(OPERON_WIDTH); ps.setcolour('red'); ps.arc(CENTER_X, CENTER_Y, MAIN_RADIUS, ff.start - shiftSSC, ff.extent - shiftSSC)
    }
  }
  ps.role = 'title'
  ps.setcolour('black')
  ps.setfont('Helvetica-BoldOblique', 24)
  ps.text({ align: 'center' }, CENTER_X, 635, mapname)
  ps.setfont('Helvetica', 24)
  // a record without DEFINITION has no desc in BioPerl; PostScript::Simple refuses the undefined text and draws nothing
  if (s.organelle !== 'unknown') ps.text({ align: 'center' }, CENTER_X, 595, `${s.organelle} genome`)
  // plasmid mode: the DEFINITION only when it says more than the construct's name above it
  // (plasmid mode: and only when it holds a word; a DEFINITION of '.' alone drew a lone dot)
  else if (s.record.definition !== '' && !(s.classify && (s.record.definition === mapname || !/[A-Za-z0-9]/.test(s.record.definition)))) ps.text({ align: 'center' }, CENTER_X, 595, s.record.definition)
  ps.setfont('Helvetica', 22)
  ps.text({ align: 'center' }, CENTER_X, 555, `${usFormatNumber(s.record.length)} bp`)
  drawLegend(s, ps, fullLegend)
  return ps
}

/** Plastome::_calcGC: per cent G+C of a window (0 for an empty one). */
function calcGC(seq: string): number {
  if (!seq.length) return 0
  let n = 0
  for (const ch of seq) if (ch === 'g' || ch === 'c' || ch === 'G' || ch === 'C') n++
  return (n / seq.length) * 100
}

/** Plastome::_draw_GC_graph: a grey ring and 3600 bars of G+C content, one per window of length/3600 bases. */
function drawGcGraph(ps: PsCanvas, seq: string, shiftSSC: number): void {
  const windowSize = seq.length / 3600
  ps.role = 'gc'
  ps.name = undefined
  ps.setlinewidth(50)
  ps.setcolour(220, 220, 220)
  ps.circle(CENTER_X, CENTER_Y, 225)
  for (let c = 0; c <= 3599; c++) {
    // Perl substr truncates a fractional offset and length
    const from = Math.trunc(c * windowSize)
    const value = calcGC(seq.substr(from, Math.trunc(windowSize)))
    const angle = (c + windowSize / 2) / 10 - shiftSSC
    ps.setcolour(180, 180, 180)
    ps.setlinewidth(1)
    const a = (angle * 2 * PI) / 360
    ps.line(CENTER_X + Math.cos(a) * (250 - value / 2), CENTER_Y + Math.sin(a) * (250 - value / 2), CENTER_X + Math.cos(a) * 250, CENTER_Y + Math.sin(a) * 250)
  }
}

/** Plastome::_draw_IR: thick arcs over both repeats, an inner circle with ticks at the borders, and the region names IRA, IRB, SSC, LSC. */
function drawIR(ps: PsCanvas, shift: number, length: number, ir: NonNullable<CircularOptions['ir']>): void {
  const iraS = (ir.iraStart / length) * 360 - shift
  const iraE = (ir.iraEnd / length) * 360 - shift
  const irbS = (ir.irbStart / length) * 360 - shift
  const irbE = (ir.irbEnd / length) * 360 - shift
  ps.role = 'ir'
  ps.name = undefined
  ps.setcolour('black')
  ps.setlinewidth(6)
  ps.arc(CENTER_X, CENTER_Y, MAIN_RADIUS, iraS, iraE)
  ps.arc(CENTER_X, CENTER_Y, MAIN_RADIUS, irbS, irbE)
  ps.setlinewidth(3)
  ps.circle(CENTER_X, CENTER_Y, 250)
  for (const a of [iraS, iraE, irbS, irbE]) {
    const r = rad(a)
    ps.line(CENTER_X + Math.cos(r) * 240, CENTER_Y + Math.sin(r) * 240, CENTER_X + Math.cos(r) * 260, CENTER_Y + Math.sin(r) * 260)
  }
  ps.setlinewidth(12)
  ps.setcolour('white')
  ps.arc(CENTER_X, CENTER_Y, 250, (iraS + iraE) / 2 - 3, (iraS + iraE) / 2 + 3)
  ps.arc(CENTER_X, CENTER_Y, 250, (irbS + irbE) / 2 - 3, (irbS + irbE) / 2 + 3)
  ps.arc(CENTER_X, CENTER_Y, 250, (iraE + irbS) / 2 - 3, (iraE + irbS) / 2 + 3)
  ps.arc(CENTER_X, CENTER_Y, 250, (irbE + iraS) / 2 - 3 + 180, (irbE + iraS) / 2 + 3 + 180)
  ps.setlinewidth(6)
  ps.setcolour('black')
  ps.circletext({}, CENTER_X, CENTER_Y, 254, (iraS + iraE) / 2, 'IRA')
  ps.circletext({}, CENTER_X, CENTER_Y, 254, (irbS + irbE) / 2, 'IRB')
  ps.circletext({}, CENTER_X, CENTER_Y, 254, (iraE + irbS) / 2, 'SSC')
  ps.circletext({ align: 'outside' }, CENTER_X, CENTER_Y, 246, (irbE + iraS) / 2 + 180, 'LSC')
}

/** GeneMap::Plastome->new + createMap: the circular map of a record. */
export function drawCircularMap(record: OgdrawRecord, opts: CircularOptions = {}): CircularResult {
  const organelle = guessOrganelle(record.definition)
  const fixOrigin = opts.fixOriginLabel !== false
  const plasmid = !!opts.drawAllChosen
  const drawn = plasmid ? plasmidModeRecord(record, opts.chosen) : record
  const classes = classesFor(organelle)
  const s: MapState = {
    record: drawn, organelle, classes, featureList: readCircularFeatureList(drawn, opts), tidy: !!opts.tidy,
    ...(plasmid ? { ...makeClassifier(classes, true, opts.colourByName), title: opts.title } : {}),
  }
  // Plastome::new: an IR border that is not a whole number within the sequence switches all four off
  let ir = opts.ir
  if (ir && [ir.iraStart, ir.iraEnd, ir.irbStart, ir.irbEnd].some((v) => !Number.isInteger(v) || v > record.length || v < 0)) ir = undefined
  const shiftSSC = calcShiftSSC(record.length, ir)
  preprocessFeatureList(s)
  cleanUpLabels(s)
  const labelsOk = !s.featureList.some((f) => f.name.length >= MAX_LABEL_LENGTH)
  s.featureList.sort((a, b) => b.extent - a.extent)
  const ps = createGraph(s, shiftSSC, !!opts.fullLegend, fixOrigin, !!opts.directionArrows)
  if (opts.gcGraph) drawGcGraph(ps, record.sequence, shiftSSC)
  if (ir && ir.iraStart && ir.irbStart && ir.iraEnd && ir.irbEnd) drawIR(ps, shiftSSC, record.length, ir)
  return { drawing: ps.drawing(), organelle, labelsOk, featureList: s.featureList }
}
