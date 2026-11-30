// Putting oligos into an .xlsx oligo table (io/oligoTableWrite.ts). The workbook here has the shape of the lab list: a header row, numbered oligos with sequences, and numbers
// RESERVED in advance (name and owner, empty sequence cell with a style), plus column widths and frozen rows that must come back untouched (03.11.2026).
import { describe, expect, it } from 'vitest'
import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate'
import { parseOligoTable, sharedStrings, sheetGridWithRows } from './oligoTable'
import { columnLetter, describePatch, patchXlsxOligos } from './oligoTableWrite'

const SEQ = (n: number) => `ACGTTGCA${'ACGT'.repeat(n % 4 + 2)}GGCC`
const NS = 'xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"'

/** Cell XML: a shared string (t="s"), or an empty styled cell. */
const sCell = (ref: string, idx: number, style = 1) => `<c r="${ref}" s="${style}" t="s"><v>${idx}</v></c>`
const emptyCell = (ref: string, style = 5) => `<c r="${ref}" s="${style}"/>`

function workbook(opts: { rows: string[]; shared: string[]; dimension?: string; sheetName?: string; extraSheet?: boolean }): Uint8Array {
  const sheet = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><worksheet ${NS}>${opts.dimension ?? '<dimension ref="A1:E7"/>'}<sheetViews><sheetView workbookViewId="0"><pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/></sheetView></sheetViews><cols><col min="3" max="3" width="9" customWidth="1"/><col min="4" max="4" width="102" customWidth="1"/></cols><sheetData>${opts.rows.join('')}</sheetData><pageMargins left="0.7" right="0.7" top="0.75" bottom="0.75" header="0.3" footer="0.3"/></worksheet>`
  const sst = `<?xml version="1.0" encoding="UTF-8"?><sst ${NS} count="${opts.shared.length}" uniqueCount="${opts.shared.length}">${opts.shared.map((s) => `<si><t>${s}</t></si>`).join('')}</sst>`
  const name = opts.sheetName ?? 'Sheet1'
  const files: Record<string, Uint8Array> = {
    '[Content_Types].xml': strToU8('<?xml version="1.0"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="xml" ContentType="application/xml"/></Types>'),
    'xl/workbook.xml': strToU8(`<?xml version="1.0"?><workbook ${NS}><sheets><sheet name="${name}" sheetId="1" r:id="rId1"/>${opts.extraSheet ? '<sheet name="Other" sheetId="2" r:id="rId2"/>' : ''}</sheets></workbook>`),
    'xl/_rels/workbook.xml.rels': strToU8(`<?xml version="1.0"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="x" Target="worksheets/sheet1.xml"/>${opts.extraSheet ? '<Relationship Id="rId2" Type="x" Target="worksheets/sheet2.xml"/>' : ''}</Relationships>`),
    'xl/sharedStrings.xml': strToU8(sst),
    'xl/styles.xml': strToU8('<?xml version="1.0"?><styleSheet><fonts count="1"/></styleSheet>'),
    'xl/worksheets/sheet1.xml': strToU8(sheet),
  }
  if (opts.extraSheet) files['xl/worksheets/sheet2.xml'] = strToU8(`<?xml version="1.0"?><worksheet ${NS}><sheetData><row r="1"><c r="A1" t="inlineStr"><is><t>untouched</t></is></c></row></sheetData></worksheet>`)
  return zipSync(files)
}

// shared strings: 0 ID, 1 Oligo Name, 2 Sequence, 3 Owner, 4.. names, owner
const SHARED = ['ID', 'Oligo\nName', "Sequence 5'-3'", 'Owner', 'oDC198', 'oDC199', 'oDC200', 'oDC201', 'oDC202', 'A. User']
const rows = [
  `<row r="1" spans="1:5">${sCell('A1', 0)}${sCell('C1', 1)}${sCell('D1', 2)}${sCell('E1', 3)}</row>`,
  `<row r="2" spans="1:5">${sCell('C2', 4)}<c r="D2" s="1" t="inlineStr"><is><t>${SEQ(198)}</t></is></c>${sCell('E2', 9)}</row>`,
  `<row r="3" spans="1:5">${sCell('C3', 5)}<c r="D3" s="1" t="inlineStr"><is><t>${SEQ(199)}</t></is></c>${sCell('E3', 9)}</row>`,
  // reserved in advance: name and owner, the sequence cell is empty and styled
  `<row r="4" spans="1:5">${sCell('C4', 6)}${emptyCell('D4')}${sCell('E4', 9)}</row>`,
  `<row r="5" spans="1:5">${sCell('C5', 7)}${emptyCell('D5')}${sCell('E5', 9)}</row>`,
  `<row r="6" spans="1:5">${sCell('C6', 8)}${emptyCell('D6')}${sCell('E6', 9)}</row>`,
  `<row r="7" spans="1:5"><c r="E7" s="1" t="s"><v>9</v></c></row>`, // an owner with no name: not an oligo, not "last used"
]
const base = () => workbook({ rows, shared: SHARED })
const read = (bytes: Uint8Array) => parseOligoTable('x.xlsx', bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer)
const sheetXml = (bytes: Uint8Array) => strFromU8(unzipSync(bytes)['xl/worksheets/sheet1.xml'])

describe('a reserved row is filled, never a second row appended', () => {
  it('puts the sequence on the row that carries the name and keeps the cell style', () => {
    const r = patchXlsxOligos(base(), [{ name: 'oDC200', sequence: SEQ(200) }, { name: 'oDC201', sequence: SEQ(201) }])
    expect(r.ok).toBe(true)
    if (!r.ok) return
    expect(r.filled).toEqual([{ name: 'oDC200', row: 4 }, { name: 'oDC201', row: 5 }])
    expect(r.appended).toEqual([])
    const parsed = read(r.bytes)
    expect(parsed.oligos.find((o) => o.name === 'oDC200')?.sequence).toBe(SEQ(200))
    expect(parsed.oligos.find((o) => o.name === 'oDC201')?.sequence).toBe(SEQ(201))
    expect(parsed.oligos.length).toBe(4) // oDC198, oDC199 and the two filled; oDC202 stays reserved
    const xml = sheetXml(r.bytes)
    expect(xml).toContain(`<c r="D4" s="5" t="inlineStr"><is><t>${SEQ(200)}</t></is></c>`) // the style of the empty cell stays
    expect(xml.match(/<row /g)?.length).toBe(7) // no row added
    expect(describePatch(r)).toBe('rows 4 to 5')
  })

  it('carries every other part of the package over unchanged (styles, other sheets, widths, frozen rows)', () => {
    const wb = workbook({ rows, shared: SHARED, extraSheet: true })
    const r = patchXlsxOligos(wb, [{ name: 'oDC200', sequence: SEQ(200) }])
    if (!r.ok) throw new Error(r.error)
    const before = unzipSync(wb)
    const after = unzipSync(r.bytes)
    expect(Object.keys(after)).toEqual(Object.keys(before))
    for (const k of Object.keys(before)) if (k !== 'xl/worksheets/sheet1.xml') expect(strFromU8(after[k])).toBe(strFromU8(before[k]))
    const xml = sheetXml(r.bytes)
    expect(xml).toContain('<pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/>')
    expect(xml).toContain('<col min="4" max="4" width="102" customWidth="1"/>')
    // everything in the sheet except the filled cell is as it was
    expect(xml.replace(/<c r="D4"[^>]*t="inlineStr"><is><t>[^<]*<\/t><\/is><\/c>/, '<c r="D4" s="5"/>').replace(/<row r="4"( spans="1:5")?>/, '<row r="4" spans="1:5">')).toBe(sheetXml(wb))
  })
})

describe('a name that is not in the sheet goes below the last used row', () => {
  it('appends one row per oligo, in order, with name and sequence in the columns of the headers, and widens the dimension', () => {
    const r = patchXlsxOligos(base(), [{ name: 'oDC300', sequence: SEQ(300) }, { name: 'oDC301', sequence: SEQ(301) }])
    if (!r.ok) throw new Error(r.error)
    // oDC202 stands on row 6 with no sequence, so the last used row is 6; the owner-only row 7 is not "used" by a name, but it IS a row of the sheet: the new row 7 takes it
    expect(r.appended).toEqual([{ name: 'oDC300', row: 7 }, { name: 'oDC301', row: 8 }])
    const xml = sheetXml(r.bytes)
    expect(xml).toContain('<dimension ref="A1:E8"/>')
    expect(xml).toMatch(/<row r="7"[^>]*><c r="C7"[^>]*t="inlineStr"><is><t>oDC300<\/t><\/is><\/c><c r="D7"[^>]*t="inlineStr"><is><t>/) // columns C then D, in order
    expect(xml).toContain('<c r="E7" s="1" t="s"><v>9</v></c>') // what was on row 7 stays
    const rowNumbers = [...xml.matchAll(/<row r="(\d+)"/g)].map((m) => Number(m[1]))
    expect(rowNumbers).toEqual([...rowNumbers].sort((a, b) => a - b)) // rows stay in order
    expect(read(r.bytes).oligos.map((o) => o.name)).toEqual(['oDC198', 'oDC199', 'oDC300', 'oDC301'])
  })

  it('a sheet with gaps in its row numbers still gets rows in ascending order', () => {
    const gappy = workbook({
      rows: [rows[0], rows[1], `<row r="10" spans="1:5">${sCell('C10', 5)}<c r="D10" s="1" t="inlineStr"><is><t>${SEQ(199)}</t></is></c></row>`],
      shared: SHARED,
      dimension: '<dimension ref="A1:E10"/>',
    })
    const r = patchXlsxOligos(gappy, [{ name: 'oDC500', sequence: SEQ(500) }])
    if (!r.ok) throw new Error(r.error)
    expect(r.appended[0].row).toBe(11)
    expect(sheetXml(r.bytes)).toContain('<dimension ref="A1:E11"/>')
  })
})

describe('nothing that is there is overwritten', () => {
  it('an oligo whose name and sequence are in the sheet already is reported and the file is returned untouched', () => {
    const wb = base()
    const r = patchXlsxOligos(wb, [{ name: 'oDC198', sequence: SEQ(198).toLowerCase() }])
    if (!r.ok) throw new Error(r.error)
    expect(r.already).toEqual(['oDC198'])
    expect(r.bytes).toBe(wb) // same object: not even re-zipped
    expect(describePatch(r)).toBe('')
  })

  it('the same name with ANOTHER sequence is a conflict: the row is left as it is', () => {
    const r = patchXlsxOligos(base(), [{ name: 'oDC198', sequence: 'GGGGGGGGGGGGGGGGGGGG' }, { name: 'oDC200', sequence: SEQ(200) }])
    if (!r.ok) throw new Error(r.error)
    expect(r.conflicts).toEqual([{ name: 'oDC198', row: 2 }])
    expect(r.filled.map((f) => f.name)).toEqual(['oDC200'])
    expect(read(r.bytes).oligos.find((o) => o.name === 'oDC198')?.sequence).toBe(SEQ(198))
  })

  it('writing the same oligos twice changes nothing the second time', () => {
    const first = patchXlsxOligos(base(), [{ name: 'oDC200', sequence: SEQ(200) }, { name: 'oDC400', sequence: SEQ(400) }])
    if (!first.ok) throw new Error(first.error)
    const second = patchXlsxOligos(first.bytes, [{ name: 'oDC200', sequence: SEQ(200) }, { name: 'oDC400', sequence: SEQ(400) }])
    if (!second.ok) throw new Error(second.error)
    expect(second.already).toEqual(['oDC200', 'oDC400'])
    expect(second.bytes).toBe(first.bytes)
  })

  it('two oligos with one name (a repeated entry) are written once', () => {
    const r = patchXlsxOligos(base(), [{ name: 'oDC200', sequence: SEQ(200) }, { name: 'oDC200', sequence: SEQ(200) }])
    if (!r.ok) throw new Error(r.error)
    expect(r.filled.length).toBe(1)
  })
})

describe('text and sheets', () => {
  it('escapes what XML cannot hold in a name or a sequence cell', () => {
    const r = patchXlsxOligos(base(), [{ name: 'oDC<9>&co', sequence: SEQ(9) }])
    if (!r.ok) throw new Error(r.error)
    expect(sheetXml(r.bytes)).toContain('<t>oDC&lt;9&gt;&amp;co</t>')
    expect(read(r.bytes).oligos.find((o) => o.name === 'oDC<9>&co')?.sequence).toBe(SEQ(9))
  })

  it('writes on the sheet the oligos were read from, and says so when that sheet is not there', () => {
    const wb = workbook({ rows, shared: SHARED, extraSheet: true })
    const ok = patchXlsxOligos(wb, [{ name: 'oDC200', sequence: SEQ(200) }], 'Sheet1')
    expect(ok.ok && ok.sheet).toBe('Sheet1')
    const bad = patchXlsxOligos(wb, [{ name: 'oDC200', sequence: SEQ(200) }], 'Gone')
    expect(bad).toEqual({ ok: false, error: 'The table is not on sheet Gone any more (found on Sheet1).' }) // the sheet is the reader's (pickOligoSheet); the message names what was checked
  })

  it('refuses what is not a workbook with the two columns, in words that name what was tested', () => {
    expect(patchXlsxOligos(strToU8('plain text'), [{ name: 'a', sequence: SEQ(1) }])).toEqual({ ok: false, error: 'The file is not a readable .xlsx package.' })
    const noHeaders = workbook({ rows: [`<row r="1">${sCell('A1', 4)}</row>`], shared: SHARED })
    expect(patchXlsxOligos(noHeaders, [{ name: 'a', sequence: SEQ(1) }]).ok).toBe(false)
  })

  it('names the columns', () => {
    expect([0, 2, 3, 25, 26, 27].map(columnLetter)).toEqual(['A', 'C', 'D', 'Z', 'AA', 'AB'])
    const r = patchXlsxOligos(base(), [{ name: 'oDC200', sequence: SEQ(200) }])
    if (!r.ok) throw new Error(r.error)
    expect([r.nameColumn, r.seqColumn]).toEqual(['C', 'D'])
  })
})

describe('the reader and an empty styled cell (found on the lab list, 03.11.2026)', () => {
  it('a self-closing cell is empty and does not swallow the next cell of its row', () => {
    const files = unzipSync(base())
    const { rows: grid } = sheetGridWithRows(strFromU8(files['xl/worksheets/sheet1.xml']), sharedStrings(strFromU8(files['xl/sharedStrings.xml'])))
    expect(grid[3][3]).toBe('') // D4 is empty ...
    expect(grid[3][4]).toBe('A. User') // ... and E4 is the owner, not lost into D4
    expect(grid[3][2]).toBe('oDC200')
  })

  it('so a reserved number is not read as an oligo with the owner as its sequence', () => {
    const p = read(base())
    expect(p.oligos.map((o) => o.name)).toEqual(['oDC198', 'oDC199'])
    expect(p.skipped).toBe(3) // the three reserved rows: a name and no sequence
  })
})

// 03.11.2026: "arial 10pt". The reserved rows of the lab list carry no sequence cell at all, so the cell the writer made had no style and was Calibri 11 in a column of
// Arial 10 (style 27 there). A cell without a style of its own takes the style of the last cell with a value above it in the same column.
describe('a written cell looks like the cells above it', () => {
  const ARIAL = '27'
  const arialRows = [
    rows[0],
    `<row r="2" spans="1:5"><c r="C2" s="${ARIAL}" t="s"><v>4</v></c><c r="D2" s="${ARIAL}" t="inlineStr"><is><t>${SEQ(198)}</t></is></c><c r="E2" t="s"><v>9</v></c></row>`,
    `<row r="3" spans="1:5"><c r="C3" s="${ARIAL}" t="s"><v>5</v></c><c r="D3" s="${ARIAL}" t="inlineStr"><is><t>${SEQ(199)}</t></is></c><c r="E3" t="s"><v>9</v></c></row>`,
    // reserved as in the lab list: the name has the style, the sequence cell does not exist
    `<row r="4"><c r="C4" s="${ARIAL}" t="s"><v>6</v></c><c r="E4" t="s"><v>9</v></c></row>`,
    `<row r="5"><c r="C5" s="${ARIAL}" t="s"><v>7</v></c><c r="D5" s="0"/><c r="E5" t="s"><v>9</v></c></row>`,
  ]
  const wb = workbook({ rows: arialRows, shared: SHARED, dimension: '<dimension ref="A1:E5"/>' })

  it('a sequence cell that is not there is made with the style of the sequence cell above', () => {
    const r = patchXlsxOligos(wb, [{ name: 'oDC200', sequence: SEQ(200) }])
    if (!r.ok) throw new Error(r.error)
    expect(sheetXml(r.bytes)).toContain(`<c r="D4" s="${ARIAL}" t="inlineStr"><is><t>${SEQ(200)}</t></is></c>`)
  })

  it('a cell with the default style 0 takes it too, and a style the cell chose itself stays', () => {
    const r = patchXlsxOligos(wb, [{ name: 'oDC201', sequence: SEQ(201) }])
    if (!r.ok) throw new Error(r.error)
    expect(sheetXml(r.bytes)).toContain(`<c r="D5" s="${ARIAL}" t="inlineStr">`)
    // the base workbook reserves with a style of its own (s="5"): that one stays
    const own = patchXlsxOligos(base(), [{ name: 'oDC200', sequence: SEQ(200) }])
    if (!own.ok) throw new Error(own.error)
    expect(sheetXml(own.bytes)).toContain('<c r="D4" s="5" t="inlineStr">')
  })

  it('a new row takes the styles of the last name and the last sequence above it', () => {
    const r = patchXlsxOligos(wb, [{ name: 'oDC900', sequence: SEQ(900) }])
    if (!r.ok) throw new Error(r.error)
    const xml = sheetXml(r.bytes)
    expect(xml).toMatch(new RegExp(`<c r="C6" s="${ARIAL}" t="inlineStr"><is><t>oDC900</t></is></c><c r="D6" s="${ARIAL}" t="inlineStr">`))
  })

  it('without any style above there is none to take: the cell is made as before', () => {
    const plain = workbook({ rows: [rows[0], `<row r="2"><c r="C2" t="s"><v>4</v></c><c r="D2" t="inlineStr"><is><t>${SEQ(1)}</t></is></c></row>`, `<row r="3"><c r="C3" t="s"><v>6</v></c></row>`], shared: SHARED })
    const r = patchXlsxOligos(plain, [{ name: 'oDC200', sequence: SEQ(200) }])
    if (!r.ok) throw new Error(r.error)
    expect(sheetXml(r.bytes)).toContain(`<c r="D3" t="inlineStr"><is><t>${SEQ(200)}</t></is></c>`)
  })
})

// 12.11.2026. The reader gave the cells of the row AFTER a self-closed row the number of the self-closed row (io/oligoTable.ts), and the writer works by those numbers: a
// reserved name behind such a row would have had its sequence written one row too high, and with such a row before the last used one a new oligo would have been written ONTO
// the last oligo of the list. Both shapes, on the lab-list fixture.
describe('a self-closed row in the sheet does not shift what is written', () => {
  it('the reserved name behind it is filled on its own row', () => {
    // row 3 is empty, oDC200 stands on row 4
    const sheet = workbook({ rows: rows.map((r, i) => (i === 2 ? '<row r="3" spans="1:5" ht="15.75" customHeight="1"/>' : r)), shared: SHARED })
    const r = patchXlsxOligos(sheet, [{ name: 'oDC200', sequence: SEQ(200) }])
    if (!r.ok) throw new Error(r.error)
    expect(r.filled).toEqual([{ name: 'oDC200', row: 4 }])
    expect(sheetXml(r.bytes)).toContain(`<c r="D4" s="5" t="inlineStr"><is><t>${SEQ(200)}</t></is></c>`)
    expect(sheetXml(r.bytes)).toContain('<row r="3" spans="1:5" ht="15.75" customHeight="1"/>') // the empty row is as it was
    expect(read(r.bytes).oligos.map((o) => o.name)).toEqual(['oDC198', 'oDC200'])
  })

  it('a new name goes BELOW the last used row and the oligo on that row is as it was', () => {
    // header, oDC198, an empty row, and oDC199 with its sequence as the last used row (4)
    const last = `<row r="4" spans="1:5">${sCell('C4', 5)}<c r="D4" s="1" t="inlineStr"><is><t>${SEQ(199)}</t></is></c>${sCell('E4', 9)}</row>`
    const sheet = workbook({ rows: [rows[0], rows[1], '<row r="3" ht="15.75" customHeight="1"/>', last], shared: SHARED, dimension: '<dimension ref="A1:E4"/>' })
    const before = read(sheet).oligos
    expect(before.map((o) => o.name)).toEqual(['oDC198', 'oDC199'])
    const r = patchXlsxOligos(sheet, [{ name: 'oDC900', sequence: SEQ(900) }])
    if (!r.ok) throw new Error(r.error)
    expect(r.appended).toEqual([{ name: 'oDC900', row: 5 }])
    expect(read(r.bytes).oligos).toEqual([...before, { name: 'oDC900', sequence: SEQ(900) }])
  })
})

describe('two oligos of one call under one name', () => {
  it('a new name is appended once: the second, with ANOTHER sequence, is a conflict and not a second row of that name', () => {
    const r = patchXlsxOligos(base(), [
      { name: 'oDC900', sequence: SEQ(900) },
      { name: 'oDC900', sequence: SEQ(901) + 'TT' },
    ])
    if (!r.ok) throw new Error(r.error)
    expect(r.appended).toEqual([{ name: 'oDC900', row: 7 }])
    expect(r.conflicts).toEqual([{ name: 'oDC900', row: 7 }])
    expect(read(r.bytes).oligos.filter((o) => o.name === 'oDC900')).toEqual([{ name: 'oDC900', sequence: SEQ(900) }])
  })

  it('a reserved name is filled once: the second sequence under it is a conflict', () => {
    const r = patchXlsxOligos(base(), [
      { name: 'oDC200', sequence: SEQ(200) },
      { name: 'oDC200', sequence: SEQ(201) + 'TT' },
    ])
    if (!r.ok) throw new Error(r.error)
    expect(r.filled).toEqual([{ name: 'oDC200', row: 4 }])
    expect(r.conflicts).toEqual([{ name: 'oDC200', row: 4 }])
  })
})
