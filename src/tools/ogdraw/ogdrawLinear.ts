// The linear OGDRAW map: GeneMap::Linear (OGDRAW 1.1.1) new + setZoomRange + createMap, ported line by line into the drawing model
// (ogdrawModel.ts). The map and its legend are two pages, as Linear writes them (map.ps and map_legend.ps).
//
// Kept from 1.1.1: the class table is Plastome's (GeneMap::Plastome::new picks it; Linear's own @drawable_features is never used), there
// is no "other genes" step, introns are drawn as framed white boxes, the last feature of the list never takes part in label placement
// (`$d < $#list`), a zoomed map keeps the WHOLE sequence's length for its scale bar, and the legend lists every class with a drawflag.
// Deviations: defect a (see ogdrawReadContents.ts; 1.1.1's linear code already behaves) and defect b: a join across the origin of a
// circular sequence is drawn as its parts, each labelled (1.1.1 drew one box from its last part back over the whole map to its first);
// defect c (the skipped element, see ogdrawReadContents.ts).
// Plasmid mode (`drawAllChosen`, off by default): every chosen annotation is drawn, classes as on the circular map (ogdrawCircular.ts);
// its legend page lists only the classes and types the map shows, and the second centre line is the DEFINITION, not the LOCUS name.
import { classesFor, guessOrganelle, makeClassifier, tidyUpName, type Classifiable, type ColourByName, type OgdrawClass, type Organelle } from './ogdrawClasses'
import { centreName, legendEntries } from './ogdrawCircular'
import { PsCanvas, usFormatNumber, type OgdrawDrawing } from './ogdrawModel'
import { bpSeqFromRecord, MAX_GENE_SIZE, readContents, truncWithFeatures, type BpSeq } from './ogdrawReadContents'
import { plasmidModeRecord, type OgdrawRecord } from './ogdrawRecord'

const PS_Y_SIZE = 600
const CHAR_HEIGHT = 8
const DIRECT_LABEL_POS = PS_Y_SIZE * 0.5 + 35
const DIRECT_LABEL_POS_SHIFT = PS_Y_SIZE * 0.5 + 80
const COMP_LABEL_POS = PS_Y_SIZE * 0.5 - 35 - CHAR_HEIGHT
const COMP_LABEL_POS_SHIFT = PS_Y_SIZE * 0.5 - 80
const STRING_WIDTH_SCALING = 0.9

/** ToolBox %charwidths (Helvetica at 12 pt, "TODO add more special characters"); an unknown character counts 0. */
const CHAR_WIDTHS: Record<string, number> = {
  a: 6.627, b: 6.627, c: 6.025, d: 6.627, e: 6.627, f: 3.313, g: 6.627, h: 6.627, i: 2.711, j: 2.711, k: 6.025, l: 2.711, m: 9.941,
  n: 6.627, o: 6.627, p: 6.627, q: 6.627, r: 3.916, s: 6.025, t: 3.313, u: 6.627, v: 6.025, w: 8.736, x: 6.025, y: 6.025, z: 6.025,
  A: 8.133, B: 8.133, C: 8.736, D: 8.736, E: 8.133, F: 7.23, G: 9.338, H: 8.736, I: 3.313, J: 6.025, K: 8.133, L: 6.627, M: 9.941,
  N: 8.736, O: 9.338, P: 8.133, Q: 9.338, R: 8.736, S: 8.133, T: 7.23, U: 8.736, V: 8.133, W: 11.447, X: 8.133, Y: 8.133, Z: 7.23,
  ' ': 3.313, '.': 3.313, ',': 3.313, '-': 3.916, _: 6.627, '(': 3.916, ')': 3.916, '1': 6.627, '2': 6.627, '3': 6.627, '4': 6.627,
  '5': 6.627, '6': 6.627, '7': 6.627, '8': 6.627, '9': 6.627, '0': 6.627, '!': 3.313, "'": 3.313, '/': 3.916, '\\': 3.916, '&': 6.627,
}

/** ToolBox::string_width_of. */
export function stringWidthOf(s: string, scaling: number): number {
  let w = 0
  for (const ch of s) w += (CHAR_WIDTHS[ch] ?? 0) * scaling
  return w
}

/** GeneMap::Plastome::BoundingBox. */
export class BoundingBox {
  x: number
  y: number
  width: number
  height: number
  constructor(x: number, y: number, width: number, height: number) { this.x = x; this.y = y; this.width = width; this.height = height }
  collidesWith(o: BoundingBox): boolean {
    const left1 = this.x, left2 = o.x, right1 = this.x + this.width, right2 = o.x + o.width
    const top1 = this.y, top2 = o.y, bottom1 = this.y + this.height, bottom2 = o.y + o.height
    if (bottom1 < top2) return false
    if (top1 > bottom2) return false
    if (right1 < left2) return false
    if (left1 > right2) return false
    return true
  }
  swapDimensions(): void { const w = this.width; this.width = this.height; this.height = w }
}

/** One entry of the linear feature list (Linear::_read_contents); start/extent in points from the left margin. */
export interface LinFeature {
  name: string
  start: number
  extent: number
  type: string
  strand: number
  ID: number
  rotated: boolean
  labelBox: BoundingBox
}

export interface LinearOptions {
  /** drawgenemap --fixedsize: page width in points (default 1200). */
  xSize?: number
  /** drawgenemap --zoomregion start..end (1-based). */
  zoom?: { start: number; end: number }
  /** createMap full_legend. */
  fullLegend?: boolean
  /** setTidy(1). */
  tidy?: boolean
  /** Deviation switches for measuring against the original (defects b and c); on by default. */
  fixOriginJoins?: boolean
  fixSkippedElement?: boolean
  /** Plasmid mode, as CircularOptions.drawAllChosen. */
  drawAllChosen?: boolean
  /** The annotations to draw (MapFeature.index); omitted = all. Only with drawAllChosen. */
  chosen?: readonly number[]
  /** The construct's name for the centre in plasmid mode (default: the record's LOCUS name). */
  title?: string
  /** Plasmid mode, as CircularOptions.colourByName. */
  colourByName?: ColourByName
}

export interface LinearResult {
  drawing: OgdrawDrawing
  legend: OgdrawDrawing
  organelle: Organelle
  featureList: LinFeature[]
}

/** Linear::_read_contents on a (possibly truncated) sequence object, positions scaled to xSize - 20 points. */
function readLinearFeatureList(seq: BpSeq, xSize: number, o: { fixOrigin: boolean; fixSkip: boolean; keepAll: boolean }): LinFeature[] {
  const { kept } = readContents(seq, 'linear', { splitAcrossOrigin: o.fixOrigin, checkEveryElement: o.fixSkip, keepAll: o.keepAll })
  const list = kept.map((k, counter): LinFeature => {
    const featStart = (k.start / seq.length) * (xSize - 20)
    const featExtent = (k.end / seq.length) * (xSize - 20)
    const w = stringWidthOf(k.name, STRING_WIDTH_SCALING)
    return {
      name: k.name, start: featStart, extent: featExtent, type: k.type, strand: k.strand, ID: counter, rotated: false,
      labelBox: new BoundingBox((featStart + featExtent) / 2 + 12.5 - w / 2, k.strand === 1 ? DIRECT_LABEL_POS : COMP_LABEL_POS, w, CHAR_HEIGHT),
    }
  })
  return list.sort((a, b) => a.start - b.start)
}

/** Linear::_screen_for_overlaps: turn a label upright when it hits its neighbour (a second hit turns the neighbour too). */
export function screenForOverlaps(fs: LinFeature[]): void {
  const turn = (f: LinFeature) => {
    f.labelBox.swapDimensions()
    f.rotated = true
    f.labelBox.x = (f.start + f.extent) / 2 - CHAR_HEIGHT * 0.5 + 10
    if (f.strand === -1) f.labelBox.y = f.labelBox.y + CHAR_HEIGHT - stringWidthOf(f.name, STRING_WIDTH_SCALING)
  }
  for (let i = 0; i < fs.length - 1; i++) {
    if (fs[i].labelBox.collidesWith(fs[i + 1].labelBox)) {
      if (!fs[i].rotated) turn(fs[i])
      if (fs[i].labelBox.collidesWith(fs[i + 1].labelBox)) turn(fs[i + 1])
    }
  }
}

/** Linear::_relocate_overlapping_labels: spread runs of upright labels CHAR_HEIGHT apart on the shifted label line. */
export function relocateOverlappingLabels(strand: number, complete: LinFeature[]): void {
  const ex = complete.filter((f) => f.rotated)
  const n = ex.length
  for (let i = 0; i <= n - 1; i++) {
    for (let k = -1; Math.abs(k) < n - i; k--) {
      const absK = n + k
      if (ex[absK].labelBox.x - ex[i].labelBox.x <= (absK - i) * CHAR_HEIGHT) {
        const needed = (absK - i) * CHAR_HEIGHT
        const center = ex[i].labelBox.x + (ex[absK].labelBox.x - ex[i].labelBox.x) / 2
        const startX = center - needed / 2
        let e = 0
        for (let d = i; d <= absK; d++) {
          ex[d].labelBox.x = startX + e * CHAR_HEIGHT
          ex[d].labelBox.y = strand === 1 ? DIRECT_LABEL_POS_SHIFT : COMP_LABEL_POS_SHIFT
          e++
        }
        i = absK
        continue
      }
    }
  }
}

/** Linear::_clean_up_labels (skips the list's last entry, as the Perl does). */
function cleanUpLabels(list: LinFeature[], classify: (f: Classifiable) => OgdrawClass | null): void {
  for (const strand of [1, -1]) {
    const fs: LinFeature[] = []
    for (let d = 0; d < list.length - 1; d++) {
      if (list[d].type === 'intron') continue
      if (classify(list[d]) && list[d].strand === strand) fs.push(list[d])
    }
    screenForOverlaps(fs)
    relocateOverlappingLabels(strand, fs)
  }
}

/** Linear::draw_legend: its own page, 300 points wide, every class with a drawflag (all with full_legend). */
function drawLegend(classes: readonly OgdrawClass[], fullLegend: boolean, plasmidRows?: OgdrawClass[]): OgdrawDrawing {
  const legend = plasmidRows ?? [...classes].reverse()
  let ySize = 20
  for (const entry of legend) {
    if (fullLegend || plasmidRows) ySize += 15
    else if (entry.drawflag) ySize += 15
  }
  const ps = new PsCanvas(300, ySize)
  ps.role = 'legend'
  ps.setfont('Helvetica', 10)
  let c = 0
  for (const entry of legend) {
    if (!plasmidRows && !fullLegend && (entry.fullname === '' || !entry.drawflag)) continue
    ps.setcolour('black')
    ps.setlinewidth(2)
    ps.box(10, 10 + c * 15, 20, 20 + c * 15)
    ps.text({}, 25, 11 + c * 15, entry.fullname)
    ps.setcolour(...entry.color)
    ps.box(10.1, 10.1 + c * 15, 19.9, 19.9 + c * 15, true)
    c++
  }
  return ps.drawing()
}

/** GeneMap::Linear->new (+ setZoomRange) + createMap. */
export function drawLinearMap(record: OgdrawRecord, opts: LinearOptions = {}): LinearResult {
  const xSize = opts.xSize ?? 1200
  const drawableSize = xSize - 20
  const fixOrigin = opts.fixOriginJoins !== false
  const organelle = guessOrganelle(record.definition)
  const classes = classesFor(organelle)
  const plasmid = !!opts.drawAllChosen
  const { classify, typeRows } = makeClassifier(classes, plasmid, opts.colourByName)
  const ro = { fixOrigin, fixSkip: opts.fixSkippedElement !== false, keepAll: plasmid }
  const seq = bpSeqFromRecord(plasmid ? plasmidModeRecord(record, opts.chosen) : record)
  let list = readLinearFeatureList(seq, xSize, ro)
  if (opts.zoom) list = readLinearFeatureList(truncWithFeatures(seq, opts.zoom.start, opts.zoom.end), xSize, ro)

  cleanUpLabels(list, classify)
  list.sort((a, b) => b.extent - a.extent)

  // Linear::_create_graph
  const ps = new PsCanvas(xSize, PS_Y_SIZE)
  ps.setfont('Helvetica', 10)
  for (const f of list) {
    let featName = f.name
    if (opts.tidy) {
      const featSize = Math.abs((f.extent - f.start) * (record.length / drawableSize))
      if (featSize > MAX_GENE_SIZE) continue
      featName = tidyUpName(featName)
    }
    const cls = classify(f)
    if (!cls) continue
    if (f.type === '_operon_') continue
    ps.name = f.name
    const up = f.strand === 1
    // _draw_direct_feature / _draw_complementary_feature
    ps.role = 'feature-frame'
    ps.setcolour('black')
    ps.box(f.start + 10, PS_Y_SIZE * 0.5, f.extent + 10, PS_Y_SIZE * 0.5 + (up ? 25 : -25), true)
    ps.role = 'feature'
    ps.setcolour(...cls.color)
    ps.box(f.start + 10.25, PS_Y_SIZE * 0.5, f.extent + 9.75, PS_Y_SIZE * 0.5 + (up ? 24.75 : -24.75), true)
    if (f.type === 'intron') continue
    // _write_direct_label / _write_complementary_label
    const labelPosition = f.rotated ? f.labelBox.x + CHAR_HEIGHT : f.labelBox.x
    const y = f.labelBox.y
    ps.role = 'label'
    ps.setcolour('black')
    ps.setlinewidth(0.25)
    const xOld = (f.start + f.extent) * 0.5 + 10
    if (up) {
      ps.text({ align: 'left', rotate: f.rotated ? 90 : 0 }, labelPosition, y, featName)
      if (y === DIRECT_LABEL_POS_SHIFT) {
        ps.role = 'label-line'
        ps.line(xOld, DIRECT_LABEL_POS, xOld, DIRECT_LABEL_POS + 30)
        ps.linextend(labelPosition - CHAR_HEIGHT * 0.5, y - CHAR_HEIGHT * 0.5)
      }
    } else {
      ps.text({ align: y === COMP_LABEL_POS_SHIFT ? 'right' : 'left', rotate: f.rotated ? 90 : 0 }, labelPosition, y, featName)
      if (y === COMP_LABEL_POS_SHIFT) {
        ps.role = 'label-line'
        ps.line(xOld, COMP_LABEL_POS + CHAR_HEIGHT, xOld, COMP_LABEL_POS - 30 + CHAR_HEIGHT)
        ps.linextend(labelPosition - CHAR_HEIGHT * 0.5, y + CHAR_HEIGHT * 0.5)
      }
    }
  }
  ps.name = undefined
  ps.role = 'strand'
  ps.setlinewidth(5)
  ps.setcolour('black')
  ps.line(10, PS_Y_SIZE * 0.5, xSize - 10, PS_Y_SIZE * 0.5)
  const mapname = centreName(record, plasmid ? (opts.title ?? record.locusName) : undefined)
  ps.role = 'title'
  ps.setcolour('black')
  ps.setfont('Helvetica-BoldOblique', 24)
  ps.text({ align: 'center' }, xSize * 0.5, PS_Y_SIZE * 0.9, mapname)
  ps.setfont('Helvetica', 24)
  if (organelle !== 'unknown') ps.text({ align: 'center' }, xSize * 0.5, PS_Y_SIZE * 0.85, `${organelle} genome`)
  else if (!plasmid) ps.text({ align: 'center' }, xSize * 0.5, PS_Y_SIZE * 0.85, record.locusName)
  // plasmid mode: the DEFINITION only when it says more than the construct's name above it
  else if (/[A-Za-z0-9]/.test(record.definition) && record.definition !== mapname) ps.text({ align: 'center' }, xSize * 0.5, PS_Y_SIZE * 0.85, record.definition)
  ps.setfont('Helvetica', 22)
  const seqlength = opts.zoom ? `${usFormatNumber(opts.zoom.start)} - ${usFormatNumber(opts.zoom.end)}` : usFormatNumber(record.length)
  ps.text({ align: 'center' }, xSize * 0.5, PS_Y_SIZE * 0.8, `${seqlength} bp`)
  // the scale bar measures against the WHOLE sequence, also on a zoomed map (1.1.1)
  let scale = 10
  let scaletext: string | undefined
  if (record.length >= 1000) { scale = 100; scaletext = '100bp' }
  if (record.length >= 10000) { scale = 1000; scaletext = '1kb' }
  if (record.length >= 100000) { scale = 10000; scaletext = '10kb' }
  const x = scale / record.length
  ps.role = 'scale'
  ps.setlinewidth(3)
  ps.line(10, 10, x * drawableSize + 10, 10)
  ps.setfont('Helvetica', 10)
  // below 1000 bp the Perl passes an undefined text, which PostScript::Simple refuses (it writes an error, draws nothing)
  if (scaletext !== undefined) ps.text({ align: 'center' }, x * drawableSize * 0.5 + 10, 15, scaletext)
  const rows = plasmid ? legendEntries({ classes, featureList: list, classify, typeRows }, !!opts.fullLegend) : undefined
  return { drawing: ps.drawing(), legend: drawLegend(classes, !!opts.fullLegend, rows), organelle, featureList: list }
}
