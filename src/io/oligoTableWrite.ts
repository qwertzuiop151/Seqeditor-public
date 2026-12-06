// Put oligos INTO an .xlsx oligo table, in the cells the reader reads them from (io/oligoTable.ts: same column finder, same sheet list). 03.11.2026: pressing "Add to
// oligo tables" in Custom cloning has to write into the Excel file itself (automatically).
//
// The lab list RESERVES its numbers: oDC200 to oDC220 stand in the sheet with name and owner and an EMPTY sequence. So an oligo is put on the row that already carries its name
// (the empty sequence cell is filled); only an oligo whose name is not in the sheet goes below the last used row. Nothing that is there is ever overwritten: a sequence that is
// already there is reported as such, a row that holds ANOTHER sequence under the same name is left as it is and reported.
//
// The file is patched, not rewritten: the sheet's XML gets the new cells (as inline strings, which Excel reads like any other text and turns into shared strings when it
// saves), every other part of the package (styles, widths, panes, formulas, other sheets) is carried over byte for byte. Pure, so it is tested without a file or a window.
import { unzipSync, zipSync, strFromU8, strToU8 } from 'fflate'
import type { Oligo } from './oligoMatch'
import { pickOligoSheet, xlsxSheets, type GridSheet } from './oligoTable'
import { cleanBases } from '../util/dna'

export interface OligoPatchReport {
  /** An existing row with this name had an empty sequence cell: filled. */
  filled: Array<{ name: string; row: number }>
  /** The name was not in the sheet: a row below the last used one. */
  appended: Array<{ name: string; row: number }>
  /** Name and sequence were in the sheet already. */
  already: string[]
  /** The sheet has this name with ANOTHER sequence: left as it is. `byFormula`: the sequence cell of that row holds a formula (whose result may be empty text). */
  conflicts: Array<{ name: string; row: number; byFormula?: true }>
  sheet: string
  /** Column letters the oligos went into. */
  nameColumn: string
  seqColumn: string
}

export type XlsxPatch = ({ ok: true; bytes: Uint8Array } & OligoPatchReport) | { ok: false; error: string }

// the bases of a cell as the reader takes them (5'-...-3', digits, dashes and spaces go, U is T): a cell that holds the same bases under the same name is the same oligo, not a conflict
const norm = cleanBases

export function columnLetter(index0: number): string {
  let n = index0 + 1
  let s = ''
  while (n > 0) {
    const r = (n - 1) % 26
    s = String.fromCharCode(65 + r) + s
    n = Math.floor((n - 1) / 26)
  }
  return s
}

function columnIndex(letters: string): number {
  let n = 0
  for (const ch of letters) n = n * 26 + (ch.charCodeAt(0) - 64)
  return n - 1
}

export const escapeXml = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')

// Characters outside the XML 1.0 Char production (XML 1.0, 2.2), plus the carriage return, which every XML parser turns into a line feed (2.11).
const NOT_XML_CHAR = /[^\t\n\u0020-\uD7FF\uE000-\uFFFD\u{10000}-\u{10FFFF}]/gu
/**
 * Cell text as the XML of a spreadsheet cell holds it (ECMA-376 Part 1, 22.9.2.19 ST_Xstring): a character XML cannot carry is written as _xHHHH_, and a literal "_xHHHH_" in
 * the text escapes its underscore as _x005F_, so the reader (io/oligoTable.ts decodeXmlEntities) gives back exactly the text that was written. Review 06.12.2026: a name with a
 * vertical tab (a line break pasted from a slide title) went in raw, and the sheet was no longer well-formed XML for any other program.
 */
export const xstringXml = (s: string) =>
  escapeXml(s.replace(/_(?=x[0-9A-Fa-f]{4}_)/g, '_x005F_').replace(NOT_XML_CHAR, (ch) => `_x${ch.charCodeAt(0).toString(16).toUpperCase().padStart(4, '0')}_`))
const textCell = (ref: string, text: string, keep = '') => `<c r="${ref}"${keep} t="inlineStr"><is><t>${xstringXml(text)}</t></is></c>`

/** The cells of one worksheet's XML that hold a formula (an `<f>` element, a shared formula's reference included), as references like "B4". */
export function formulaCellsOf(sheetXml: string): Set<string> {
  const out = new Set<string>()
  for (const m of sheetXml.matchAll(/<c\s+r="([A-Z]+\d+)"[^>]*?(?:\/>|>([\s\S]*?)<\/c>)/g)) if (m[2] && /<f[\s>/]/.test(m[2])) out.add(m[1])
  return out
}

// CT_Workbook is a sequence (ECMA-376 Part 1, 18.2.27): calcPr comes after definedNames and before these elements.
const AFTER_CALC_PR = ['oleSize', 'customWorkbookViews', 'pivotCaches', 'smartTagPr', 'smartTagTypes', 'webPublishing', 'fileRecoveryPr', 'webPublishObjects', 'extLst']
/**
 * The workbook part with calcPr fullCalcOnLoad="1" (ECMA-376 Part 1, 18.2.2): every spreadsheet program recalculates the formulas when it opens the file. The writer patches
 * cells and leaves the cached results of the formulas that depend on them as they were; without this flag a program that trusts cached values shows the old ones (review
 * 06.12.2026: a LEN column showed 0 beside a written sequence). Every other attribute of calcPr stays.
 */
export function withRecalculationOnLoad(workbookXml: string): string {
  const calc = /<((?:\w+:)?)calcPr\b([^>]*?)(\/?)>/.exec(workbookXml)
  if (calc) {
    if (/\sfullCalcOnLoad="(?:1|true)"/.test(calc[2])) return workbookXml
    const attrs = calc[2].replace(/\sfullCalcOnLoad="[^"]*"/, '')
    return `${workbookXml.slice(0, calc.index)}<${calc[1]}calcPr${attrs} fullCalcOnLoad="1"${calc[3]}>${workbookXml.slice(calc.index + calc[0].length)}`
  }
  const prefix = /<((?:\w+:)?)workbook\b/.exec(workbookXml)?.[1] ?? ''
  const before = AFTER_CALC_PR.map((name) => new RegExp(`<${prefix}${name}[\\s/>]`).exec(workbookXml)?.index).filter((i): i is number => i !== undefined)
  const at = before.length ? Math.min(...before) : workbookXml.lastIndexOf(`</${prefix}workbook>`)
  if (at < 0) return workbookXml
  return `${workbookXml.slice(0, at)}<${prefix}calcPr fullCalcOnLoad="1"/>${workbookXml.slice(at)}`
}

interface RowSeg {
  r: number
  xml: string
}

/**
 * Set the text of one cell inside the XML of one row; every attribute of an existing cell except its type stays (its style above all). A cell that has NO style of its own
 * (none, or the default 0) takes `style`, the style of the cell above in the same column: the reserved rows of the lab list have no sequence cell at all, and a cell made
 * without a style is Calibri 11 in a column that is Arial 10 (03.11.2026: "arial 10pt").
 */
function withCell(rowXml: string, col: number, ref: string, text: string, style?: string): string {
  const open = /^<row\b([^>]*?)(\/?)>/.exec(rowXml)!
  // `spans` is only a hint to the reader, and a cell outside it would make it wrong: leave it out of a row that gets a cell.
  const attrs = open[1].replace(/\sspans="[^"]*"/, '')
  const inner = open[2] === '/' ? '' : rowXml.slice(open[0].length, rowXml.length - '</row>'.length)
  const cells = [...inner.matchAll(/<c\s+r="([A-Z]+)\d+"[^>]*?(?:\/>|>[\s\S]*?<\/c>)/g)]
  const same = cells.find((m) => m[1] === columnLetter(col))
  let nextInner: string
  if (same) {
    let keep = (/^<c\s+r="[A-Z]+\d+"([^>]*?)\/?>/.exec(same[0])?.[1] ?? '').replace(/\st="[^"]*"/, '')
    const own = /\ss="(\d+)"/.exec(keep)?.[1]
    if (style && (own === undefined || own === '0')) keep = `${keep.replace(/\ss="\d+"/, '')} s="${style}"`
    nextInner = inner.slice(0, same.index!) + textCell(ref, text, keep) + inner.slice(same.index! + same[0].length)
  } else {
    const after = cells.find((m) => columnIndex(m[1]) > col)
    const at = after ? after.index! : inner.length
    nextInner = inner.slice(0, at) + textCell(ref, text, style ? ` s="${style}"` : '') + inner.slice(at)
  }
  return `<row${attrs}>${nextInner}</row>`
}

/**
 * One cell the plan sets: sheet row `row` (1-based), column `col` (A = 0), to `text`. `expect` is what the cell holds when the plan is made (always empty: a cell with a value is
 * never written over); `like` is the row of the cell whose look a new cell takes (the last cell with a value above it in the same column), if any.
 */
export interface CellWrite {
  row: number
  col: number
  text: string
  expect: string
  like?: number
}
/** A cell that must still hold `text` when the plan is carried out (the name beside a sequence that fills a reserved row). */
export interface CellGuard {
  row: number
  col: number
  text: string
}
/** A sheet as the plan reads it: the text of its cells and, where the source can tell, the cells that hold a formula ("B4"). */
export interface PlanSheet extends GridSheet {
  formulaCells?: ReadonlySet<string>
}
export type OligoWritePlan = ({ ok: true; writes: CellWrite[]; guards: CellGuard[] } & OligoPatchReport) | { ok: false; error: string }

/**
 * WHERE the oligos go, decided once, for a file and for a workbook the running Excel has open alike (review 20.11.2026: the PowerShell that writes into the open workbook had
 * these rules in a copy of its own). The sheet is the one the reader reads (pickOligoSheet), so what is written is where the next read looks. `sheetName`, when given, is the
 * sheet the list was read from a moment ago; a list that is not on it any more is not written. Pure.
 */
export function planOligoWrite(sheets: readonly PlanSheet[], oligos: readonly Oligo[], sheetName?: string): OligoWritePlan {
  const pick = pickOligoSheet(sheets)
  if (!pick) return { ok: false, error: `No “Oligo Name” and “Sequence” columns found${sheetName ? ` on sheet ${sheetName}` : ''}.` }
  if (sheetName && pick.sheet.name !== sheetName) return { ok: false, error: `The table is not on sheet ${sheetName} any more (found on ${pick.sheet.name}).` }
  const { cols } = pick
  const rows = pick.sheet.rows
  const cell = (i: number, c: number) => (rows[i]?.[c] ?? '').trim()
  // A cell that holds a formula is not empty, whatever its result (review 06.12.2026: a Sequence column computed from a raw column gives "" on reserved rows, and the
  // writer replaced those formulas with the oligo). Its row counts as used, and a reserved name whose sequence cell is a formula is not filled.
  const formula = (i: number, c: number) => pick.sheet.formulaCells?.has(`${columnLetter(c)}${i + 1}`) ?? false

  // What the sheet holds, by name: its rows in order, with the sequence each carries.
  const byName = new Map<string, Array<{ row: number; seq: string; used: boolean; byFormula: boolean }>>()
  let lastUsed = cols.headerRow + 1
  // the grid ends with the last row that holds a value, so formula rows whose result is "" behind it are reached through their references
  let end = rows.length
  for (const ref of pick.sheet.formulaCells ?? []) end = Math.max(end, Number(/\d+$/.exec(ref)![0]))
  for (let i = cols.headerRow + 1; i < end; i++) {
    const name = cell(i, cols.nameCol)
    const seq = cell(i, cols.seqCol)
    if (name || seq || formula(i, cols.nameCol) || formula(i, cols.seqCol)) lastUsed = i + 1
    if (!name) continue
    const list = byName.get(name) ?? []
    list.push({ row: i + 1, seq, used: false, byFormula: formula(i, cols.seqCol) })
    byName.set(name, list)
  }
  // the look of a new cell: the last cell with a value in the same column, below the header
  const likeRow = (c: number): number | undefined => {
    for (let i = rows.length - 1; i > cols.headerRow; i--) if (cell(i, c)) return i + 1
    return undefined
  }
  const nameLike = likeRow(cols.nameCol)
  const seqLike = likeRow(cols.seqCol)

  const report: OligoPatchReport = { filled: [], appended: [], already: [], conflicts: [], sheet: pick.sheet.name, nameColumn: columnLetter(cols.nameCol), seqColumn: columnLetter(cols.seqCol) }
  const writes: CellWrite[] = []
  const guards: CellGuard[] = []
  let nextRow = lastUsed + 1
  const seen = new Set<string>()
  for (const o of oligos) {
    const name = o.name.trim()
    const seq = o.sequence.trim()
    const key = `${name}\u0000${norm(seq)}`
    if (!name || !seq || seen.has(key)) continue
    seen.add(key)
    const there = byName.get(name)
    if (!there) {
      writes.push({ row: nextRow, col: cols.nameCol, text: name, expect: cell(nextRow - 1, cols.nameCol), like: nameLike })
      writes.push({ row: nextRow, col: cols.seqCol, text: seq, expect: cell(nextRow - 1, cols.seqCol), like: seqLike })
      report.appended.push({ name, row: nextRow })
      // the sheet now has this name: a second oligo of the same call under it with ANOTHER sequence is a conflict like any other, not a second row of that name
      byName.set(name, [{ row: nextRow, seq, used: true, byFormula: false }])
      nextRow++
      continue
    }
    if (there.some((e) => norm(e.seq) === norm(seq))) {
      report.already.push(name)
      continue
    }
    const empty = there.find((e) => !e.seq && !e.used && !e.byFormula)
    if (empty) {
      empty.used = true
      empty.seq = seq
      writes.push({ row: empty.row, col: cols.seqCol, text: seq, expect: '', like: seqLike })
      guards.push({ row: empty.row, col: cols.nameCol, text: name })
      report.filled.push({ name, row: empty.row })
    } else {
      const held = there.find((e) => !e.seq && !e.used && e.byFormula)
      report.conflicts.push(held ? { name, row: held.row, byFormula: true } : { name, row: there[0].row })
    }
  }
  return { ok: true, writes, guards, ...report }
}

export function patchXlsxOligos(data: Uint8Array, oligos: Oligo[], sheetName?: string): XlsxPatch {
  let files: Record<string, Uint8Array>
  try {
    files = unzipSync(data)
  } catch {
    return { ok: false, error: 'The file is not a readable .xlsx package.' }
  }
  const sheets = xlsxSheets(files).map((s) => ({ ...s, formulaCells: formulaCellsOf(strFromU8(files[s.path])) }))
  const plan = planOligoWrite(sheets, oligos, sheetName)
  if (!plan.ok) return plan
  const { writes, guards: _guards, ok: _ok, ...report } = plan
  if (!writes.length) return { ok: true, bytes: data, ...report } // nothing to put in: the file stays exactly as it is
  const sheet = sheets.find((s) => s.name === report.sheet)!
  const xmlIn = strFromU8(files[sheet.path])

  // The sheet's rows as segments, so a row can be changed or inserted in order.
  const dataStart = xmlIn.indexOf('<sheetData')
  const dataOpenEnd = dataStart < 0 ? -1 : xmlIn.indexOf('>', dataStart)
  if (dataStart < 0 || dataOpenEnd < 0) return { ok: false, error: 'The sheet has no data section.' }
  const selfClosed = xmlIn[dataOpenEnd - 1] === '/'
  const dataEnd = selfClosed ? dataOpenEnd + 1 : xmlIn.indexOf('</sheetData>')
  if (dataEnd < 0) return { ok: false, error: 'The sheet data section is not closed.' }
  const head = xmlIn.slice(0, dataStart)
  const tail = xmlIn.slice(selfClosed ? dataEnd : dataEnd + '</sheetData>'.length)
  const body = selfClosed ? '' : xmlIn.slice(dataOpenEnd + 1, dataEnd)
  const segs: RowSeg[] = [...body.matchAll(/<row\b[^>]*?(?:\/>|>[\s\S]*?<\/row>)/g)].map((m) => ({ r: Number(/\sr="(\d+)"/.exec(m[0])?.[1] ?? 0), xml: m[0] }))

  // The style of the cell a new cell looks like (the lab list is Arial 10 down the columns; a cell made without a style would be Calibri 11).
  const styleOf = (row: number | undefined, col: number): string | undefined => {
    if (row === undefined) return undefined
    const seg = segs.find((s) => s.r === row)
    const own = seg && new RegExp(`<c\\s+r="${columnLetter(col)}${row}"[^>]*?\\ss="(\\d+)"`).exec(seg.xml)?.[1]
    return own && own !== '0' ? own : undefined
  }

  for (const w of writes) {
    let seg = segs.find((s) => s.r === w.row)
    if (!seg) {
      seg = { r: w.row, xml: `<row r="${w.row}"/>` }
      const at = segs.findIndex((s) => s.r > w.row)
      segs.splice(at < 0 ? segs.length : at, 0, seg)
    }
    seg.xml = withCell(seg.xml, w.col, `${columnLetter(w.col)}${w.row}`, w.text, styleOf(w.like, w.col))
  }

  let xml = `${head}<sheetData>${segs.map((s) => s.xml).join('')}</sheetData>${tail}`
  // The sheet's stated extent grows with the last row (a cell outside it is read by Excel but the dimension is what other readers trust).
  const lastRow = Math.max(...segs.map((s) => s.r))
  xml = xml.replace(/<dimension\s+ref="([A-Z]+\d+):([A-Z]+)(\d+)"\s*\/>/, (whole, from: string, toCol: string, toRow: string) =>
    lastRow > Number(toRow) ? `<dimension ref="${from}:${toCol}${lastRow}"/>` : whole,
  )
  // every other part of the package goes back as it was, except that a workbook with formulas recalculates them when it is opened (their cached results may now be stale)
  files[sheet.path] = strToU8(xml)
  if (files['xl/workbook.xml'] && sheets.some((s) => s.formulaCells.size)) files['xl/workbook.xml'] = strToU8(withRecalculationOnLoad(strFromU8(files['xl/workbook.xml'])))
  return { ok: true, bytes: zipSync(files, { level: 6 }), ...report }
}

/** A short statement of where the oligos went, for the message: "C205:D208" style, or the single rows. */
export function describePatch(r: OligoPatchReport): string {
  const rows = [...r.filled, ...r.appended].map((x) => x.row).sort((a, b) => a - b)
  if (!rows.length) return ''
  const lo = rows[0]
  const hi = rows[rows.length - 1]
  return lo === hi ? `row ${lo}` : `rows ${lo} to ${hi}`
}
