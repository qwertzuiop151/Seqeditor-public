// Writing oligos into an .xlsx list (io/oligoTableWrite.ts), three properties of the written package (review level C, 06.12.2026):
//   1. a cell that holds a formula is not an empty cell, even when its cached result is empty text: it is never overwritten, and a new row goes below it;
//   2. when cells are written into a workbook that holds formulas, the workbook asks every spreadsheet program to recalculate on load (calcPr fullCalcOnLoad, ECMA-376
//      Part 1, 18.2.2), so no formula that depends on a written cell keeps its old cached value;
//   3. the sheet XML holds only characters of the XML 1.0 Char production (XML 1.0, 2.2); any other character goes in as the spreadsheet escape _xHHHH_ (ECMA-376 Part 1,
//      22.9.2.19 ST_Xstring), and a literal "_xHHHH_" in a name escapes its underscore as _x005F_.
// The packages are written by hand as raw SpreadsheetML; every expectation below is taken from those specifications or counted by hand from the input, never from the writer.
import { describe, expect, it } from 'vitest'
import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate'
import { parseOligoTable } from './oligoTable'
import { patchXlsxOligos } from './oligoTableWrite'

const NS = 'xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"'
const SEQ_A = 'ACGTACGTACGTACGTACGT'
const SEQ_B = 'GATTACAGATTACAGATTACA'
const SEQ_C = 'CCGGAATTCCGGAATTCCGG'

const text = (ref: string, t: string) => `<c r="${ref}" t="inlineStr"><is><t>${t}</t></is></c>`
const row = (r: number, ...cells: string[]) => `<row r="${r}">${cells.join('')}</row>`

function pkg(sheets: Array<{ name: string; rows: string }>, calcPr = '<calcPr calcId="191029"/>', definedNames = ''): Uint8Array {
  const files: Record<string, Uint8Array> = {
    '[Content_Types].xml': strToU8('<?xml version="1.0"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="xml" ContentType="application/xml"/></Types>'),
    'xl/workbook.xml': strToU8(
      `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><workbook ${NS}><sheets>${sheets.map((s, i) => `<sheet name="${s.name}" sheetId="${i + 1}" r:id="rId${i + 1}"/>`).join('')}</sheets>${definedNames}${calcPr}</workbook>`,
    ),
    'xl/_rels/workbook.xml.rels': strToU8(
      `<?xml version="1.0"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${sheets.map((_, i) => `<Relationship Id="rId${i + 1}" Type="x" Target="worksheets/sheet${i + 1}.xml"/>`).join('')}</Relationships>`,
    ),
  }
  sheets.forEach((s, i) => (files[`xl/worksheets/sheet${i + 1}.xml`] = strToU8(`<?xml version="1.0" encoding="UTF-8" standalone="yes"?><worksheet ${NS}><sheetData>${s.rows}</sheetData></worksheet>`)))
  return zipSync(files)
}
const part = (bytes: Uint8Array, name: string) => strFromU8(unzipSync(bytes)[name])
/** Whether the cell `ref` of the sheet XML carries a formula element. */
const hasFormula = (xml: string, ref: string) => new RegExp(`<c r="${ref}"[^>]*>(?:(?!</c>).)*<f[ >/]`).test(xml)

describe('a cell that holds a formula is not an empty cell', () => {
  // Sequence column B computed from a raw column C and filled down past the last name. Row 2 an oligo; row 3 the reserved name oA002 (raw empty, so the formula gives "");
  // rows 4 and 5 have no name and a formula that gives "". This is the shape a spreadsheet program stores: t="str", the formula, an empty cached value.
  const f = (r: number, cached: string) => `<c r="B${r}" t="str"><f>UPPER(C${r})</f><v>${cached}</v></c>`
  const sheet = row(1, text('A1', 'Oligo Name'), text('B1', 'Sequence'), text('C1', 'raw')) +
    row(2, text('A2', 'oA001'), f(2, SEQ_A), text('C2', SEQ_A.toLowerCase())) +
    row(3, text('A3', 'oA002'), f(3, '')) +
    row(4, f(4, '')) +
    row(5, f(5, ''))
  const wb = pkg([{ name: 'oligos', rows: sheet }])

  it('keeps every formula of the Sequence column, reports the reserved name as not filled and puts the new name below the last formula row', () => {
    const r = patchXlsxOligos(wb, [{ name: 'oA002', sequence: SEQ_B }, { name: 'oA009', sequence: SEQ_C }])
    if (!r.ok) throw new Error(r.error)
    const xml = part(r.bytes, 'xl/worksheets/sheet1.xml')
    for (const ref of ['B2', 'B3', 'B4', 'B5']) expect(hasFormula(xml, ref), ref).toBe(true)
    expect(r.filled).toEqual([])
    expect(r.conflicts).toEqual([{ name: 'oA002', row: 3, byFormula: true }])
    // rows 2 to 5 hold a cell in the Sequence column: the first free row is 6
    expect(r.appended).toEqual([{ name: 'oA009', row: 6 }])
    expect(xml).toContain(`<row r="6">${text('A6', 'oA009')}${text('B6', SEQ_C)}</row>`)
    expect(xml).not.toContain(SEQ_B)
  })

  it('a formula in the Name column whose result is empty also holds its row', () => {
    const named = row(1, text('A1', 'Oligo Name'), text('B1', 'Sequence')) +
      row(2, text('A2', 'oX1'), text('B2', SEQ_A)) +
      row(3, '<c r="A3" t="str"><f>IF(B3="","","oX"&amp;ROW()-1)</f><v></v></c>')
    const r = patchXlsxOligos(pkg([{ name: 'oligos', rows: named }]), [{ name: 'oX9', sequence: SEQ_C }])
    if (!r.ok) throw new Error(r.error)
    expect(hasFormula(part(r.bytes, 'xl/worksheets/sheet1.xml'), 'A3')).toBe(true)
    expect(r.appended).toEqual([{ name: 'oX9', row: 4 }])
  })

  it('control: the same list with truly empty cells where the formulas gave "" is filled on the reserved row and appended at row 4', () => {
    const plain = row(1, text('A1', 'Oligo Name'), text('B1', 'Sequence'), text('C1', 'raw')) + row(2, text('A2', 'oA001'), text('B2', SEQ_A)) + row(3, text('A3', 'oA002'))
    const r = patchXlsxOligos(pkg([{ name: 'oligos', rows: plain }]), [{ name: 'oA002', sequence: SEQ_B }, { name: 'oA009', sequence: SEQ_C }])
    if (!r.ok) throw new Error(r.error)
    expect(r.filled).toEqual([{ name: 'oA002', row: 3 }])
    expect(r.appended).toEqual([{ name: 'oA009', row: 4 }])
  })
})

describe('a workbook with formulas is recalculated on load after a write', () => {
  // A Length column =LEN(B) on every row with the cached values a spreadsheet program stores, and a count on a second sheet.
  const oligos = row(1, text('A1', 'Oligo Name'), text('B1', 'Sequence'), text('C1', 'Length')) +
    row(2, text('A2', 'oR1'), text('B2', SEQ_A), '<c r="C2"><f>LEN(B2)</f><v>20</v></c>') +
    row(3, text('A3', 'oR2'), '<c r="C3"><f>LEN(B3)</f><v>0</v></c>')
  const info = row(1, text('A1', 'count')) + row(2, '<c r="A2"><f>COUNTA(oligos!B2:B100)</f><v>1</v></c>')

  it('sets fullCalcOnLoad on the calcPr that is there and keeps its other attributes', () => {
    const r = patchXlsxOligos(pkg([{ name: 'oligos', rows: oligos }, { name: 'Info', rows: info }]), [{ name: 'oR2', sequence: SEQ_B }])
    if (!r.ok) throw new Error(r.error)
    expect(r.filled).toEqual([{ name: 'oR2', row: 3 }])
    const wbXml = part(r.bytes, 'xl/workbook.xml')
    expect(wbXml).toMatch(/<calcPr calcId="191029" fullCalcOnLoad="1"\/>/)
  })

  it('a workbook without calcPr gets one after definedNames, where the schema sequence of CT_Workbook puts it', () => {
    const r = patchXlsxOligos(
      pkg([{ name: 'oligos', rows: oligos }], '', '<definedNames><definedName name="x">oligos!$A$1</definedName></definedNames>'),
      [{ name: 'oR2', sequence: SEQ_B }],
    )
    if (!r.ok) throw new Error(r.error)
    expect(part(r.bytes, 'xl/workbook.xml')).toContain('</definedNames><calcPr fullCalcOnLoad="1"/></workbook>')
  })

  it('a value that is already set stays one attribute, and a workbook without any formula keeps its workbook part byte for byte', () => {
    const r = patchXlsxOligos(pkg([{ name: 'oligos', rows: oligos }], '<calcPr calcId="191029" fullCalcOnLoad="0"/>'), [{ name: 'oR2', sequence: SEQ_B }])
    if (!r.ok) throw new Error(r.error)
    expect(part(r.bytes, 'xl/workbook.xml')).toContain('<calcPr calcId="191029" fullCalcOnLoad="1"/>')
    const noFormula = pkg([{ name: 'oligos', rows: row(1, text('A1', 'Oligo Name'), text('B1', 'Sequence')) + row(2, text('A2', 'oR1'), text('B2', SEQ_A)) }])
    const plain = patchXlsxOligos(noFormula, [{ name: 'oR9', sequence: SEQ_B }])
    if (!plain.ok) throw new Error(plain.error)
    expect(plain.appended).toEqual([{ name: 'oR9', row: 3 }])
    expect(part(plain.bytes, 'xl/workbook.xml')).toBe(part(noFormula, 'xl/workbook.xml'))
  })
})

describe('the sheet XML holds only characters XML 1.0 allows', () => {
  const sheet = row(1, text('A1', 'Oligo Name'), text('B1', 'Sequence')) + row(2, text('A2', 'oP1'), text('B2', SEQ_A))
  const wb = pkg([{ name: 'oligos', rows: sheet }])
  // XML 1.0, production [2] Char: #x9 | #xA | #xD | [#x20-#xD7FF] | [#xE000-#xFFFD] | [#x10000-#x10FFFF]
  const notXmlChar = /[^\t\n\r -퟿-�\u{10000}-\u{10FFFF}]/u

  it('a vertical tab, a control character and U+FFFE in a name go in as _xHHHH_ and come back as the same name', () => {
    const names = ['pX\u000Bfwd', 'pX\u0001rev', 'pX￾mid']
    const r = patchXlsxOligos(wb, names.map((name, i) => ({ name, sequence: [SEQ_B, SEQ_C, SEQ_A + 'T'][i] })))
    if (!r.ok) throw new Error(r.error)
    const xml = part(r.bytes, 'xl/worksheets/sheet1.xml')
    expect(notXmlChar.test(xml)).toBe(false)
    expect(xml).toContain(text('A3', 'pX_x000B_fwd'))
    expect(xml).toContain(text('A4', 'pX_x0001_rev'))
    expect(xml).toContain(text('A5', 'pX_xFFFE_mid'))
    // the app's reader (io/oligoTable.ts) decodes the escape: the read-back after a write finds the names it wrote
    expect(parseOligoTable('x.xlsx', r.bytes.slice().buffer).oligos.slice(1).map((o) => o.name)).toEqual(names)
  })

  it('a name that holds the escape pattern itself keeps it literally (its underscore is _x005F_), and a carriage return is _x000D_', () => {
    const r = patchXlsxOligos(wb, [{ name: 'p_x0041_', sequence: SEQ_B }, { name: 'pR\rX', sequence: SEQ_C }])
    if (!r.ok) throw new Error(r.error)
    const xml = part(r.bytes, 'xl/worksheets/sheet1.xml')
    expect(xml).toContain(text('A3', 'p_x005F_x0041_'))
    expect(xml).toContain(text('A4', 'pR_x000D_X'))
  })

  it('control: a name of ordinary characters and the markup characters & < > are written as before', () => {
    const r = patchXlsxOligos(wb, [{ name: 'pY & <1>', sequence: SEQ_B }])
    if (!r.ok) throw new Error(r.error)
    expect(part(r.bytes, 'xl/worksheets/sheet1.xml')).toContain(text('A3', 'pY &amp; &lt;1&gt;'))
  })
})
