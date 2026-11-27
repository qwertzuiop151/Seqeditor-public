// issue #36 — parse an oligo table (.xlsx or .csv) into {name, sequence} rows. Only the
// "Oligo Name" and "Sequence 5'-3'" columns matter (per the author); every other column
// is dead weight. Columns are located by their HEADER TEXT, not a fixed position, so the
// sheet layout / tab name ("own plasmids", "Sheet1", …) does not matter.
//
// .xlsx is a ZIP of XML — we unzip with fflate (already a dep) and read sharedStrings +
// the first worksheet that carries both headers. Row/column parsing targets the common
// Excel shape (shared strings, `r` cell refs); inline strings are handled too.
import { unzipSync, strFromU8 } from 'fflate'
import type { Oligo } from './oligoMatch'
import { cleanBases } from '../util/dna'

export interface OligoTableParse {
  oligos: Oligo[]
  /** Rows that had a name/sequence header match but were dropped (blank or non-DNA). */
  skipped: number
  /** Sheet the oligos came from (xlsx only), for the confirm dialog. */
  sheetName?: string
  /**
   * The names of the rows that DO carry a sequence cell the reader does not take as an oligo (modified bases such as "cgtc...-riboG-riboG", fewer than ten bases). They are
   * matched nowhere, but each is a filled row of the list: its number is taken (tools/cloning/oligoNumbering.ts; found 12.11.2026, the oJF list holds oJF1500 this way and
   * "Number oligos" offered oJF1500 as the next free name).
   */
  unreadNames?: string[]
  /** Whether the "Oligo Name" and "Sequence" header columns were found at all: a list with the header and no oligo yet is a list,
   *  a file without them is not (Add table words the two cases differently, a project rule). */
  columnsFound?: boolean
}

const NAME_RE = /oligo\s*name|primer\s*name|^name$/i
const SEQ_RE = /sequence/i

// A data row's sequence cell must look like DNA — this drops the header, the "please fill
// in…" instruction row, and any prose. >=10 bases and >=80% ACGT among the LETTERS that remain after
// the cleaning the matcher applies (cleanBases: notation such as 5'-…-3', digits, dashes and spaces go).
// Counted on the raw cell, the six characters of 5'- and -3' pushed a decorated 20-mer under 80 % and
// it was skipped, while the matcher would have found it (whole-app review, packet 3).
function looksLikeDna(s: string): boolean {
  const letters = cleanBases(s)
  if (letters.length < 10) return false
  const bases = (letters.match(/[ACGT]/g) || []).length
  return bases / letters.length >= 0.8
}

/**
 * Where the oligos are in a grid: the first row (of the first 25) with BOTH a name-column and a sequence-column header, and those two columns. ONE definition for the reader
 * below and for the writer that puts oligos into the same cells (io/oligoTableWrite.ts), so the two cannot disagree about which column is which.
 */
export function oligoColumns(rows: string[][]): { headerRow: number; nameCol: number; seqCol: number } | null {
  for (let r = 0; r < Math.min(rows.length, 25); r++) {
    const row = rows[r]
    let nc = -1
    let sc = -1
    for (let c = 0; c < row.length; c++) {
      const cell = (row[c] ?? '').trim()
      if (nc === -1 && NAME_RE.test(cell)) nc = c
      if (sc === -1 && SEQ_RE.test(cell)) sc = c
    }
    if (nc !== -1 && sc !== -1) return { headerRow: r, nameCol: nc, seqCol: sc }
  }
  return null
}

/**
 * Pure grid → oligos. Finds the header row (first row with BOTH a name-column and a
 * sequence-column header), then reads those two columns from the rows below, keeping only
 * rows whose sequence cell looks like DNA. Exported for direct unit testing.
 */
export function rowsToOligos(rows: string[][]): { oligos: Oligo[]; skipped: number; unreadNames: string[]; columnsFound: boolean } {
  const cols = oligoColumns(rows)
  if (!cols) return { oligos: [], skipped: 0, unreadNames: [], columnsFound: false }
  const { headerRow, nameCol, seqCol } = cols

  const oligos: Oligo[] = []
  const unreadNames: string[] = []
  let skipped = 0
  for (let r = headerRow + 1; r < rows.length; r++) {
    const row = rows[r]
    const seq = (row[seqCol] ?? '').trim()
    const name = (row[nameCol] ?? '').trim()
    if (!seq && !name) continue // fully blank row — not a skip, just spacing
    if (!name || !looksLikeDna(seq)) {
      skipped++
      if (name && seq) unreadNames.push(name)
      continue
    }
    oligos.push({ name, sequence: seq })
  }
  return { oligos, skipped, unreadNames, columnsFound: true }
}

// ---- CSV / TSV --------------------------------------------------------------

function parseDelimited(text: string): string[][] {
  const firstLine = text.slice(0, text.indexOf('\n') === -1 ? text.length : text.indexOf('\n'))
  const delim = firstLine.includes('\t') ? '\t' : firstLine.split(';').length > firstLine.split(',').length ? ';' : ','
  const rows: string[][] = []
  let field = ''
  let row: string[] = []
  let inQuotes = false
  for (let i = 0; i < text.length; i++) {
    const ch = text[i]
    if (inQuotes) {
      if (ch === '"') {
        if (text[i + 1] === '"') {
          field += '"'
          i++
        } else inQuotes = false
      } else field += ch
    } else if (ch === '"') inQuotes = true
    else if (ch === delim) {
      row.push(field)
      field = ''
    } else if (ch === '\n') {
      row.push(field)
      rows.push(row)
      row = []
      field = ''
    } else if (ch !== '\r') field += ch
  }
  if (field !== '' || row.length) {
    row.push(field)
    rows.push(row)
  }
  return rows
}

// ---- XLSX -------------------------------------------------------------------

function colIndex(ref: string): number {
  const m = /^([A-Z]+)/.exec(ref)
  if (!m) return 0
  let n = 0
  for (const ch of m[1]) n = n * 26 + (ch.charCodeAt(0) - 64)
  return n - 1
}

// The text of a cell as Excel holds it. Two steps every XML reader takes and the regex reader did not (found 20.11.2026, when the reader on Excel's own cells was compared with
// the reader on the file: the instruction cell of the lab list came back with "\r\n" from the file and "\n" from Excel): a line break written as CR LF or CR in the XML is
// ONE "\n" (XML 1.0, 2.11; a CR written as &#13; stays), and Excel's own escape for characters XML cannot carry, _xHHHH_, is that character (ECMA-376 ST_Xstring).
export function decodeXmlEntities(s: string): string {
  return s
    .replace(/\r\n?/g, '\n')
    .replace(/_x([0-9A-Fa-f]{4})_/g, (_, h) => String.fromCharCode(parseInt(h, 16)))
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&#(\d+);/g, (_, d) => String.fromCodePoint(Number(d)))
    .replace(/&#x([0-9A-Fa-f]+);/g, (_, h) => String.fromCodePoint(parseInt(h, 16)))
    .replace(/&amp;/g, '&')
}

export function sharedStrings(xml: string): string[] {
  return (xml.match(/<si>[\s\S]*?<\/si>/g) || []).map((si) =>
    decodeXmlEntities((si.match(/<t[^>]*>([\s\S]*?)<\/t>/g) || []).map((t) => t.replace(/<[^>]+>/g, '')).join('')),
  )
}

// One worksheet's XML → a dense string[][] grid. `rowNumbers[i]` is the sheet's own row number (the `r` of the i-th <row>): the grid is dense, the sheet is not.
export function sheetGridWithRows(xml: string, shared: string[]): { rows: string[][]; rowNumbers: number[] } {
  const rows: string[][] = []
  const rowNumbers: number[] = []
  // A row WITHOUT cells is written self-closed (`<row r="1560" ht="15.75" customHeight="1"/>`: a row that only has a height or a style), and it is tried FIRST, for the reason
  // given at the cells below: `<row[^>]*>` took it as the OPENING tag of a row and swallowed the row after it, so the cells of row 1561 came back under row number 1560
  // (found 12.11.2026 on the oJF list, which has one such row). The reader never noticed, it does not use the numbers; the WRITER does (io/oligoTableWrite.ts puts a sequence
  // on the row a name stands on, and appends below the last used row), and would have written one row too high.
  for (const rowXml of xml.match(/<row\b[^>]*?(?:\/>|>[\s\S]*?<\/row>)/g) || []) {
    rowNumbers.push(Number(/^<row[^>]*?\sr="(\d+)"/.exec(rowXml)?.[1] ?? rowNumbers.length + 1))
    const row: string[] = []
    // The self-closing cell is tried FIRST: `[^>]*` includes the `/`, so `<c r="D4" s="5"/>` used to match as the OPENING tag of a cell and swallow everything up to the next
    // `</c>`, i.e. the following cell of the row (found 03.11.2026 on the lab list: an empty styled sequence cell took the owner's name as its value).
    for (const cm of rowXml.matchAll(/<c\s+r="([A-Z]+\d+)"([^>]*?)\/>|<c\s+r="([A-Z]+\d+)"([^>]*)>([\s\S]*?)<\/c>/g)) {
      const ref = cm[1] ?? cm[3]
      const attrs = cm[2] ?? cm[4] ?? ''
      const inner = cm[5] ?? ''
      const c = colIndex(ref)
      const t = /t="([^"]+)"/.exec(attrs)?.[1]
      let val = ''
      if (t === 's') {
        const v = /<v>([\s\S]*?)<\/v>/.exec(inner)?.[1]
        if (v != null) val = shared[Number(v)] ?? ''
      } else if (t === 'inlineStr') {
        val = decodeXmlEntities((inner.match(/<t[^>]*>([\s\S]*?)<\/t>/g) || []).map((x) => x.replace(/<[^>]+>/g, '')).join(''))
      } else {
        const v = /<v>([\s\S]*?)<\/v>/.exec(inner)?.[1]
        if (v != null) val = decodeXmlEntities(v)
      }
      while (row.length < c) row.push('')
      row[c] = val
    }
    rows.push(row)
  }
  return { rows, rowNumbers }
}

/**
 * ONE sheet as the rules below see it, whatever it was read from (the .xlsx package, or a workbook the running Excel has open): `rows[i]` is the sheet's row i + 1 and
 * `rows[i][c]` its column c (A = 0), as text; empty rows are there as empty rows, and the grid ends with the last row that holds a value. Review 20.11.2026: the rules that say
 * where the oligos are and where new ones go were written twice, once here and once in the PowerShell that talks to Excel, and the two could drift; now Excel only hands over
 * its cells as such a grid and gets told which cells to set.
 */
export interface GridSheet {
  name: string
  rows: string[][]
}

/** A grid as GridSheet wants it, from rows that start at sheet row `top` and column `left` (1-based, Excel's UsedRange): padded in front, trailing empty rows cut. Pure. */
export function gridFrom(values: unknown, top = 1, left = 1): string[][] {
  const raw = Array.isArray(values) ? values : values == null ? [] : [[values]]
  // a list of cells rather than a list of rows (a one-row range can arrive flattened): one row
  const asRows = raw.length && !raw.some((r) => Array.isArray(r)) ? [raw] : raw
  const pad = Array.from({ length: Math.max(0, left - 1) }, () => '')
  const rows: string[][] = Array.from({ length: Math.max(0, top - 1) }, () => [])
  for (const r of asRows) rows.push([...pad, ...(Array.isArray(r) ? r : [r]).map((c) => (c == null ? '' : String(c)))])
  while (rows.length && rows[rows.length - 1].every((c) => !c.trim())) rows.pop()
  return rows
}

/** The sheet of a workbook that holds the oligo list and its two columns: the first, in workbook order, whose header yields at least one oligo, else the first that has the two headers. The reader and the writer of a file and of an open workbook all take the sheet from here. */
export function pickOligoSheet<T extends GridSheet>(sheets: readonly T[]): { sheet: T; cols: NonNullable<ReturnType<typeof oligoColumns>> } | null {
  const withCols = sheets.flatMap((sheet) => {
    const cols = oligoColumns(sheet.rows)
    return cols ? [{ sheet, cols }] : []
  })
  return withCols.find((x) => rowsToOligos(x.sheet.rows).oligos.length > 0) ?? withCols[0] ?? null
}

/** The oligos of a workbook given as grids (pickOligoSheet, rowsToOligos). */
export function oligosOfSheets(sheets: readonly GridSheet[]): OligoTableParse {
  const pick = pickOligoSheet(sheets)
  if (!pick) return { oligos: [], skipped: 0, columnsFound: false }
  const { oligos, skipped, unreadNames, columnsFound } = rowsToOligos(pick.sheet.rows)
  return { oligos, skipped, sheetName: pick.sheet.name, unreadNames, columnsFound }
}

/** One worksheet's XML as a GridSheet's rows (dense by the sheet's row numbers). */
export function denseSheetRows(xml: string, shared: string[]): string[][] {
  const { rows, rowNumbers } = sheetGridWithRows(xml, shared)
  const out: string[][] = []
  rows.forEach((row, i) => {
    const r = rowNumbers[i]
    if (!(r >= 1)) return
    while (out.length < r - 1) out.push([])
    out[r - 1] = row
  })
  while (out.length && out[out.length - 1].every((c) => !(c ?? '').trim())) out.pop()
  return out.map((r) => Array.from(r, (c) => c ?? ''))
}

/** Every worksheet of an .xlsx package as a GridSheet, in workbook order. */
export function xlsxSheets(files: Record<string, Uint8Array>): Array<GridSheet & { path: string }> {
  const ssFile = files['xl/sharedStrings.xml']
  const shared = ssFile ? sharedStrings(strFromU8(ssFile)) : []
  return xlsxSheetPaths(files).flatMap((s) => (files[s.path] ? [{ name: s.name, path: s.path, rows: denseSheetRows(strFromU8(files[s.path]), shared) }] : []))
}

/** The worksheets of an unzipped .xlsx in reading order: display name and part path. */
export function xlsxSheetPaths(files: Record<string, Uint8Array>): Array<{ name: string; path: string }> {
  // Map sheet display name → worksheet path (via workbook.xml + rels).
  const wbXml = files['xl/workbook.xml'] ? strFromU8(files['xl/workbook.xml']) : ''
  const relsXml = files['xl/_rels/workbook.xml.rels'] ? strFromU8(files['xl/_rels/workbook.xml.rels']) : ''
  // The attributes are read ONE BY ONE, in whatever order the writer of the file put them. Excel writes Id before Target and name before r:id, and a pattern in that order
  // was all there was; openpyxl (so: pandas, and any list made by a script) writes Type, Target, Id, nothing matched, and the list fell through to the fallback below:
  // its sheet was called "xl/worksheets/sheet1.xml" and the sheets came in the order of the package, not of the workbook (found 12.11.2026 by the writer's fuzz gate,
  // whose tables openpyxl makes).
  const attr = (tag: string, name: string) => new RegExp(`\\s${name}="([^"]*)"`).exec(tag)?.[1]
  const relTarget: Record<string, string> = {}
  for (const m of relsXml.matchAll(/<Relationship\b[^>]*>/g)) {
    const id = attr(m[0], 'Id')
    const target = attr(m[0], 'Target')
    if (id && target) relTarget[id] = target
  }
  const sheetPaths: Array<{ name: string; path: string }> = []
  for (const m of wbXml.matchAll(/<sheet\b[^>]*>/g)) {
    const tgt = relTarget[attr(m[0], 'r:id') ?? '']
    const name = attr(m[0], 'name')
    if (tgt && name !== undefined) sheetPaths.push({ name: decodeXmlEntities(name), path: tgt.startsWith('/') ? tgt.slice(1) : `xl/${tgt}` })
  }
  // Fallback: any worksheet part in reading order.
  if (sheetPaths.length === 0) {
    for (const p of Object.keys(files)) if (/^xl\/worksheets\/sheet\d+\.xml$/.test(p)) sheetPaths.push({ name: p, path: p })
  }
  return sheetPaths
}

function parseXlsx(buf: ArrayBuffer): OligoTableParse {
  return oligosOfSheets(xlsxSheets(unzipSync(new Uint8Array(buf))))
}

// ---- Dispatch ---------------------------------------------------------------

export function parseOligoTable(filename: string, data: ArrayBuffer): OligoTableParse {
  if (/\.xlsx$/i.test(filename)) return parseXlsx(data)
  // .csv / .tsv / .txt — decode and parse as delimited text.
  const text = strFromU8(new Uint8Array(data))
  return rowsToOligos(parseDelimited(text))
}

/**
 * Merge several parsed oligo tables into one (multi-file pick). Oligos are concatenated in
 * pick order and DE-DUPLICATED across files by name + sequence (upper-cased, whitespace-
 * stripped) — the same oligo listed in two of the supervisor's sheets is added once. `skipped`
 * sums; `sheetName` joins the per-file sheet names. Pure → unit-testable.
 */
export function mergeOligoTables(parses: OligoTableParse[]): OligoTableParse {
  const oligos: Oligo[] = []
  const seen = new Set<string>()
  let skipped = 0
  const sheets: string[] = []
  for (const p of parses) {
    skipped += p.skipped
    if (p.sheetName) sheets.push(p.sheetName)
    for (const o of p.oligos) {
      // NUL separator: it cannot occur in a name or a sequence, so no pair can forge a collision.
      // Must be the ESCAPE, not a raw byte — a literal NUL makes git treat the file as binary.
      const key =`${o.name.trim().toUpperCase()}\u0000${o.sequence.replace(/\s+/g, '').toUpperCase()}`
      if (seen.has(key)) continue
      seen.add(key)
      oligos.push(o)
    }
  }
  return { oligos, skipped, sheetName: sheets.length ? sheets.join(', ') : undefined }
}
