// SeqBuilder `.sbd` open — client-side, no backend.
//
// `.sbd` is the one open path anyToJson can't read (proprietary binary). It is
// now decoded entirely in the browser by parseSbdBinary (a TypeScript port of
// the former Python/Biopython backend), returning OVE sequenceData fed straight
// to updateEditor — no server, no GenBank round-trip. See sbdBinary.ts.
//
// Fail loud, never silent: parseSbdBinary throws (with SeqBuilder-export
// guidance) when it can recover no sequence or no annotations, so the caller can
// toast it — it must NEVER hand back a bare sequence.
import { parseSbdBinary } from './sbdBinary'
import type { SbdSeqData } from './sbdBinary'

export async function openSbd(file: File): Promise<SbdSeqData> {
  const buffer = await file.arrayBuffer()
  const sequenceData = parseSbdBinary(buffer, file.name)
  // COLOURS: THE APP PALETTE WINS (2026-09-27, reversing the 2026-07-13 decision). The
  // file's own type colours used to be adopted here (`sbdColors.applySbdTypeColors`); on pDC128 that
  // turned CDS near-white (#e8fafd) and repeat_region bright yellow on the dark background, and a
  // construct looked different depending on which program had last saved it. Now nothing is taken
  // from the file and `applyAppearanceScheme` (parseSequenceFile) colours every construct alike.
  // The save path is unaffected: its baseline is read AFTER that stamping, so no colour change is
  // seen, and the seed writer takes its per-type palette from the seed, not from here.
  addStandardHeader(sequenceData)
  // KEEP THE FILE'S OWN BYTES (issue #126, step 1). A `.sbd` is saved by PATCHING the file it came
  // from — most of the format is undecoded and has to travel through untouched — so a document with
  // no template cannot be written back at all, and this is where the template was being discarded.
  // Same idea as `originalText` for GenBank (preserveSourceText.ts), and the same reason: a format
  // is preserved by keeping it, not by re-deriving it.
  ;(sequenceData as SbdSeqData & { originalBytes?: Uint8Array }).originalBytes = new Uint8Array(buffer)
  return sequenceData
}

/**
 * The header fields of the GenBank text a `.sbd` carries (`headerText`, the `UVTX` section): the
 * DEFINITION, ACCESSION and VERSION as values, and every other header line (KEYWORDS, SOURCE,
 * ORGANISM, REFERENCE with its sub-lines, COMMENT) verbatim, in the file's order. The LOCUS line is
 * left out: it states the name, length and date of the file SeqBuilder once imported, and a
 * GenBank file written now states its own.
 *
 * Exported for its test.
 */
export function headerFieldsOf(headerText: string): { definition?: string; accession?: string; version?: string; extraLines: string[] } {
  const out: { definition?: string; accession?: string; version?: string; extraLines: string[] } = { extraLines: [] }
  // A keyword starts in column 1; the lines below it that begin with a space belong to it.
  const entries: string[][] = []
  for (const line of headerText.split(/\r?\n/)) {
    if (!line.trim()) continue
    if (/^[A-Z]/.test(line) || entries.length === 0) entries.push([line])
    else entries[entries.length - 1].push(line)
  }
  const valueOf = (lines: string[]): string => lines.map((l, i) => (i === 0 ? l.slice(12) : l).trim()).filter(Boolean).join(' ')
  for (const lines of entries) {
    const keyword = /^[A-Z]+/.exec(lines[0])?.[0] ?? ''
    if (keyword === 'LOCUS' || keyword === 'FEATURES' || keyword === 'ORIGIN' || keyword === 'BASE') continue
    if (keyword === 'DEFINITION') out.definition = valueOf(lines)
    else if (keyword === 'ACCESSION') out.accession = valueOf(lines)
    else if (keyword === 'VERSION') out.version = valueOf(lines)
    else out.extraLines.push(...lines)
  }
  return out
}

/**
 * The GenBank header fields a `.sbd` does not carry.
 *
 * Measured against SnapGene's export of the same file (pDC071f): its header is 397 characters and
 * ours was 80 — we jumped straight from LOCUS to FEATURES, leaving out DEFINITION, ACCESSION,
 * VERSION, KEYWORDS and SOURCE/ORGANISM. INSDC expects them, and a reader that insists on them
 * would reject what we wrote.
 *
 * Only the placeholders are filled in, exactly as SnapGene and SeqBuilder fill them for a construct
 * with no database entry: a dot for the accession and version, "synthetic DNA construct" as the
 * source. Nothing here is invented ABOUT the sequence — the fields say "unknown" in the form the
 * format expects, which is what SnapGene writes too. The GenBank round trip is unaffected: a
 * document opened FROM GenBank keeps its own header verbatim (preserveSourceText.ts) and never
 * reaches this path.
 */
function addStandardHeader(sd: SbdSeqData): void {
  const s = sd as SbdSeqData & {
    definition?: string
    accession?: string
    version?: string
    extraLines?: string[]
  }
  // What the file's own header states comes first (2026-11-22): the DEFINITION, the references and
  // the comments of 426 of 572 corpus files were dropped here and replaced by the placeholders.
  if (sd.headerText) {
    const own = headerFieldsOf(sd.headerText)
    if (own.definition && !s.definition) s.definition = own.definition
    if (own.accession && !s.accession) s.accession = own.accession
    if (own.version && !s.version) s.version = own.version
    if (own.extraLines.length && !s.extraLines) s.extraLines = own.extraLines
  }
  if (!s.definition) s.definition = sd.circular ? 'synthetic circular DNA' : 'synthetic DNA'
  if (!s.accession) s.accession = '.'
  if (!s.version) s.version = '.'
  // KEYWORDS and SOURCE/ORGANISM have no field of their own in the serializer; `extraLines` is its
  // documented hook for header lines it does not model. The column positions match the format
  // (KEYWORDS and SOURCE start their value at column 13, ORGANISM is indented by two).
  if (!s.extraLines) {
    s.extraLines = ['KEYWORDS    .', 'SOURCE      synthetic DNA construct', '  ORGANISM  synthetic DNA construct']
  }
}
