// The pipetting sheet of a digestion-ligation as a NEW spreadsheet (.xlsx), written from scratch with fflate: the settings, one row per plasmid (stock, length, amount, mass, volume, volume to pipette),
// the enzyme mix, the water and optionally the incubation program. The numbers that follow from others are LIVE FORMULAS (mass = amount x length x 660e-6, volume = mass / stock, volume to pipette =
// the volume rounded to the step and not below the minimum, water = what is left of the total), so changing a stock or an amount in the sheet recalculates it; the value each formula gives for the numbers
// of the window is stored with it, so that a viewer that does not calculate (a preview) shows them. Pure: the bytes are the result; saving them is the caller's (io/saveTextAs, savePptxNatively.ts is the model).
// The arithmetic is cloning/digestionLigationVolumes.ts; nothing here decides a number: the formulas state it again for the sheet, and dev/golden-gate/digestion-ligation-workbook-gate-against-spreadsheet-engines.mjs
// recalculates the sheet with LibreOffice and with Excel and requires the numbers of the app.
import { zipSync, strToU8 } from 'fflate'
import { columnLetter, escapeXml } from '../../io/oligoTableWrite'
import { NG_PER_FMOL_PER_BP, type DigestionLigation, type ReactionSettings } from './digestionLigationVolumes'

/** One step of the incubation program: a temperature held for a time, `cycles` times in a row (a cycle of two steps is two steps with the same count). */
export interface ProgramStep {
  label: string
  celsius: number
  minutes: number
  cycles: number
}

export interface WorkbookInput {
  /** What the sheet is for, e.g. the name of the product. */
  title: string
  calc: DigestionLigation
  settings: ReactionSettings
  program?: readonly ProgramStep[]
  /** Store the value of every formula with it (the default). The gates leave them out to make a spreadsheet engine calculate the sheet. */
  cachedValues?: boolean
}

export const WORKBOOK_SHEET_NAME = 'Digestion-ligation'

// ---- styles (the index of a style is its position in cellXfs) --------------------------------------------------------------
const S = { plain: 0, title: 1, header: 2, boxNum: 3, boxText: 4, num1: 5, int: 6, bold1: 7, boxNum1: 8, note: 9 } as const

const STYLES_XML = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">
<numFmts count="1"><numFmt numFmtId="164" formatCode="0.0"/></numFmts>
<fonts count="4"><font><sz val="11"/><name val="Calibri"/></font><font><b/><sz val="11"/><name val="Calibri"/></font><font><b/><sz val="14"/><name val="Calibri"/></font><font><i/><sz val="10"/><name val="Calibri"/></font></fonts>
<fills count="3"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill><fill><patternFill patternType="solid"><fgColor rgb="FFF2F2F2"/><bgColor indexed="64"/></patternFill></fill></fills>
<borders count="3"><border><left/><right/><top/><bottom/><diagonal/></border><border><left style="thin"><color auto="1"/></left><right style="thin"><color auto="1"/></right><top style="thin"><color auto="1"/></top><bottom style="thin"><color auto="1"/></bottom><diagonal/></border><border><left/><right/><top/><bottom style="thin"><color auto="1"/></bottom><diagonal/></border></borders>
<cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>
<cellXfs count="10">
<xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/>
<xf numFmtId="0" fontId="2" fillId="0" borderId="0" xfId="0" applyFont="1"/>
<xf numFmtId="0" fontId="1" fillId="0" borderId="2" xfId="0" applyFont="1" applyBorder="1"><alignment wrapText="1" vertical="center"/></xf>
<xf numFmtId="0" fontId="0" fillId="2" borderId="1" xfId="0" applyFill="1" applyBorder="1"/>
<xf numFmtId="0" fontId="0" fillId="2" borderId="1" xfId="0" applyFill="1" applyBorder="1"/>
<xf numFmtId="164" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1"/>
<xf numFmtId="1" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1"/>
<xf numFmtId="164" fontId="1" fillId="0" borderId="0" xfId="0" applyNumberFormat="1" applyFont="1"/>
<xf numFmtId="164" fontId="0" fillId="2" borderId="1" xfId="0" applyNumberFormat="1" applyFill="1" applyBorder="1"/>
<xf numFmtId="0" fontId="3" fillId="0" borderId="0" xfId="0" applyFont="1"/>
</cellXfs>
<cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles>
</styleSheet>`

// ---- cells -----------------------------------------------------------------------------------------------------------------
type Cell = { ref: string; style: number } & ({ blank: true } | { text: string } | { num: number } | { formula: string; cached: number | string | null })

const textCell = (ref: string, text: string, style: number = S.plain): Cell => ({ ref, style, text })
const blankCell = (ref: string, style: number): Cell => ({ ref, style, blank: true })
const numCell = (ref: string, num: number, style: number): Cell => ({ ref, style, num })
const formulaCell = (ref: string, formula: string, cached: number | string | null, style: number): Cell => ({ ref, style, formula, cached })

/** A number as the file writes it: the shortest text that reads back as the same number, never an exponent without a sign. */
const numText = (n: number): string => (Number.isFinite(n) ? String(Number(n.toPrecision(15))) : '0')

/** The mass of one fmol per base pair as the formulas write it (the one constant of the calculation, not typed again). */
export const WORKBOOK_MASS_FACTOR_TEXT = numText(NG_PER_FMOL_PER_BP)

const numberOr0 = (x: number): number => Number(x.toFixed(6))

function cellXml(c: Cell, withCached: boolean): string {
  const s = c.style ? ` s="${c.style}"` : ''
  if ('blank' in c) return `<c r="${c.ref}"${s}/>`
  if ('text' in c) return `<c r="${c.ref}"${s} t="inlineStr"><is><t xml:space="preserve">${escapeXml(c.text)}</t></is></c>`
  if ('num' in c) return `<c r="${c.ref}"${s}><v>${numText(c.num)}</v></c>`
  const f = `<f>${escapeXml(c.formula)}</f>`
  if (!withCached || c.cached === null) return `<c r="${c.ref}"${s}>${f}</c>`
  if (typeof c.cached === 'string') return `<c r="${c.ref}"${s} t="str">${f}<v>${escapeXml(c.cached)}</v></c>`
  return `<c r="${c.ref}"${s}>${f}<v>${numText(c.cached)}</v></c>`
}

const COLUMN_WIDTHS = [44, 12, 14, 12, 14, 12, 12, 14]

/** The cells of the sheet, row by row. Column A: labels, B..H: values; the table starts at the row `HEADER_ROW`. */
export function workbookCells(input: WorkbookInput): { cells: Cell[]; lastRow: number } {
  const { calc, settings: s } = input
  const cells: Cell[] = []
  const put = (c: Cell) => void cells.push(c)
  put(textCell('A1', input.title, S.title))
  put(textCell('A2', 'Boxed cells are inputs, every other number is calculated from them.', S.note))

  // the settings: label, value, unit; their cells are the ones the formulas below point at
  const rows: [string, number, string][] = [
    ['Total volume', s.totalUl, 'µL'],
    ['Backbone, amount', s.backboneFmol, 'fmol'],
    ['Insert, amount of each', s.insertFmol, 'fmol'],
    ['Volumes rounded to a multiple of', s.stepUl, 'µL'],
    ['Smallest volume pipetted', s.minUl, 'µL'],
    ['T4 DNA ligase buffer, final concentration', s.bufferFinalX, 'X'],
    ['T4 DNA ligase buffer, stock', s.bufferStockX, 'X'],
    ['T4 DNA ligase, in the reaction', s.ligaseCeuPerReaction, 'CEU'],
    ['T4 DNA ligase, stock', s.ligaseStockWeissPerUl, 'Weiss U/µL'],
    ['Cohesive end units per Weiss unit', s.ceuPerWeissUnit, 'CEU'],
    [`${s.enzyme.name}, in the reaction`, s.enzyme.unitsPerReaction, 'U'],
    [`${s.enzyme.name}, stock`, s.enzyme.stockUnitsPerUl, 'U/µL'],
  ]
  if (s.enzyme.activator) rows.push([`${s.enzyme.activator.name}, in the reaction`, s.enzyme.activator.ul, 'µL'])
  const R0 = 4 // first settings row
  const at = { total: `$B$${R0}`, bb: `$B$${R0 + 1}`, ins: `$B$${R0 + 2}`, step: `$B$${R0 + 3}`, min: `$B$${R0 + 4}`, bufFinal: `$B$${R0 + 5}`, bufStock: `$B$${R0 + 6}`, ceu: `$B$${R0 + 7}`, weissStock: `$B$${R0 + 8}`, ceuPerWeiss: `$B$${R0 + 9}`, units: `$B$${R0 + 10}`, enzStock: `$B$${R0 + 11}`, act: `$B$${R0 + 12}` }
  rows.forEach(([label, value, unit], i) => {
    put(textCell(`A${R0 + i}`, label))
    put(numCell(`B${R0 + i}`, value, S.boxNum))
    put(textCell(`C${R0 + i}`, unit))
  })

  // the table of plasmids
  const header = R0 + rows.length + 1
  ;['Plasmid', 'Role', 'Stock (ng/µL)', 'Length (bp)', 'Amount (fmol)', 'Mass (ng)', 'Volume (µL)', 'Pipette (µL)'].forEach((h, i) => put(textCell(`${columnLetter(i)}${header}`, h, S.header)))
  const first = header + 1
  const n = calc.rows.length
  calc.rows.forEach((r, i) => {
    const row = first + i
    const bb = r.piece.role === 'backbone'
    put(textCell(`A${row}`, r.piece.name))
    put(textCell(`B${row}`, bb ? 'Backbone' : 'Insert'))
    put(numCell(`C${row}`, r.piece.concNgPerUl, S.boxNum1))
    put(numCell(`D${row}`, r.piece.bp, S.boxNum))
    put(formulaCell(`E${row}`, `IF(B${row}="Backbone",${at.bb},${at.ins})`, r.fmol, S.num1))
    put(formulaCell(`F${row}`, `E${row}*D${row}*${WORKBOOK_MASS_FACTOR_TEXT}`, r.ng, S.num1))
    put(formulaCell(`G${row}`, `IF(AND(C${row}>0,D${row}>0),F${row}/C${row},"")`, r.ul ?? '', S.num1))
    put(formulaCell(`H${row}`, `IF(G${row}="","",MAX(${at.min},IF(${at.step}>0,ROUND(G${row}/${at.step},0)*${at.step},G${row})))`, r.pipetteUl ?? '', S.bold1))
  })
  const last = first + n - 1
  const dnaRow = last + 1
  put(textCell(`A${dnaRow}`, 'DNA, all plasmids'))
  put(formulaCell(`H${dnaRow}`, `SUM(H${first}:H${last})`, calc.dnaUl, S.num1))

  // the mix: one line each, the volumes follow the settings
  const mixFirst = dnaRow + 1
  const mixFormulas: Record<string, string> = {
    buffer: `${at.total}*${at.bufFinal}/${at.bufStock}`,
    ligase: `${at.ceu}/(${at.weissStock}*${at.ceuPerWeiss})`,
    enzyme: `${at.units}/${at.enzStock}`,
    activator: `${at.act}`,
  }
  calc.mix.forEach((m, i) => {
    const row = mixFirst + i
    put(textCell(`A${row}`, m.label))
    put(formulaCell(`H${row}`, mixFormulas[m.key], m.ul, S.num1))
  })
  const mixLast = mixFirst + calc.mix.length - 1
  const waterRow = mixLast + 1
  put(textCell(`A${waterRow}`, 'Water'))
  put(formulaCell(`H${waterRow}`, `IF(COUNT(H${first}:H${last})<${n},"",${at.total}-SUM(H${mixFirst}:H${mixLast})-H${dnaRow})`, calc.waterUl ?? '', S.num1))
  const totalRow = waterRow + 1
  put(textCell(`A${totalRow}`, 'Total', S.header))
  for (let c = 1; c < 7; c++) put(blankCell(`${columnLetter(c)}${totalRow}`, S.header))
  put(formulaCell(`H${totalRow}`, `IF(H${waterRow}="","",H${dnaRow}+SUM(H${mixFirst}:H${mixLast})+H${waterRow})`, calc.waterUl === null || calc.dnaUl === null ? '' : numberOr0(calc.dnaUl + calc.mix.reduce((x, m) => x + m.ul, 0) + calc.waterUl), S.bold1))
  let lastRow = totalRow

  if (input.program?.length) {
    const ph = totalRow + 2
    ;['Incubation', 'Temperature (°C)', 'Time (min)', 'Cycles'].forEach((h, i) => put(textCell(`${columnLetter(i)}${ph}`, h, S.header)))
    input.program.forEach((p, i) => {
      const row = ph + 1 + i
      put(textCell(`A${row}`, p.label))
      put(numCell(`B${row}`, p.celsius, S.boxNum))
      put(numCell(`C${row}`, p.minutes, S.boxNum))
      put(numCell(`D${row}`, p.cycles, S.boxNum))
    })
    const pl = ph + input.program.length
    put(textCell(`A${pl + 1}`, 'Total time (min)'))
    put(formulaCell(`C${pl + 1}`, `SUMPRODUCT(C${ph + 1}:C${pl},D${ph + 1}:D${pl})`, input.program.reduce((x, p) => x + p.minutes * p.cycles, 0), S.bold1))
    lastRow = pl + 1
  }
  return { cells, lastRow }
}

function sheetXml(input: WorkbookInput): string {
  const { cells } = workbookCells(input)
  const rowsOf = new Map<number, Cell[]>()
  for (const c of cells) {
    const r = Number(/\d+$/.exec(c.ref)![0])
    rowsOf.set(r, [...(rowsOf.get(r) ?? []), c])
  }
  const colIndex = (ref: string) => /^[A-Z]+/.exec(ref)![0].split('').reduce((a, ch) => a * 26 + ch.charCodeAt(0) - 64, 0)
  const body = [...rowsOf.keys()]
    .sort((a, b) => a - b)
    .map((r) => `<row r="${r}">${rowsOf.get(r)!.sort((a, b) => colIndex(a.ref) - colIndex(b.ref)).map((c) => cellXml(c, input.cachedValues !== false)).join('')}</row>`)
    .join('')
  const cols = COLUMN_WIDTHS.map((w, i) => `<col min="${i + 1}" max="${i + 1}" width="${w}" customWidth="1"/>`).join('')
  return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><cols>${cols}</cols><sheetData>${body}</sheetData></worksheet>`
}

/** The .xlsx file: the parts a spreadsheet program needs and nothing else. */
export function digestionLigationWorkbook(input: WorkbookInput): Uint8Array {
  const parts: Record<string, string> = {
    '[Content_Types].xml': `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/><Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/></Types>`,
    '_rels/.rels': `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>`,
    'xl/workbook.xml': `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets><sheet name="${WORKBOOK_SHEET_NAME}" sheetId="1" r:id="rId1"/></sheets><calcPr calcId="191029" fullCalcOnLoad="1"/></workbook>`,
    'xl/_rels/workbook.xml.rels': `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/><Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/></Relationships>`,
    'xl/styles.xml': STYLES_XML,
    'xl/worksheets/sheet1.xml': sheetXml(input),
  }
  return zipSync(Object.fromEntries(Object.entries(parts).map(([name, text]) => [name, strToU8(text)])))
}
