import { describe, expect, it } from 'vitest'
import { strFromU8, unzipSync } from 'fflate'
import { BSAI_HFV2, DEFAULT_REACTION, PAQCI, digestionLigation, type DnaPiece } from './digestionLigationVolumes'
import { WORKBOOK_MASS_FACTOR_TEXT, digestionLigationWorkbook, workbookCells, type ProgramStep } from './digestionLigationWorkbook'

const pieces: DnaPiece[] = [
  { id: 'b', name: 'pBackbone', bp: 6394, concNgPerUl: 100, role: 'backbone' },
  { id: 'i1', name: 'pInsert1', bp: 2100, concNgPerUl: 100, role: 'insert' },
  { id: 'i2', name: 'pInsert2', bp: 4700, concNgPerUl: 83.5, role: 'insert' },
  { id: 'i3', name: 'pInsert3', bp: 180, concNgPerUl: 100, role: 'insert' },
]
const calc = digestionLigation(pieces)
const sheetOf = (bytes: Uint8Array) => strFromU8(unzipSync(bytes)['xl/worksheets/sheet1.xml'])
const cellOf = (xml: string, ref: string) => new RegExp(`<c r="${ref}"[^>]*?(?:/>|>.*?</c>)`).exec(xml)?.[0] ?? ''

describe('the workbook of a digestion-ligation', () => {
  it('is a package of the six parts a spreadsheet program needs, each of them a complete XML document', () => {
    const files = unzipSync(digestionLigationWorkbook({ title: 'Assembly', calc, settings: DEFAULT_REACTION }))
    expect(Object.keys(files).sort()).toEqual(['[Content_Types].xml', '_rels/.rels', 'xl/_rels/workbook.xml.rels', 'xl/styles.xml', 'xl/workbook.xml', 'xl/worksheets/sheet1.xml'])
    for (const [name, data] of Object.entries(files)) {
      const text = strFromU8(data)
      expect(text.startsWith('<?xml'), name).toBe(true)
      // balanced: every opening tag is closed (self-closing tags and the declaration aside)
      const opens = (text.match(/<[A-Za-z][^>]*[^/]>/g) ?? []).length + (text.match(/<[A-Za-z][^>/]*>/g) ?? []).length
      const closes = (text.match(/<\/[A-Za-z][^>]*>/g) ?? []).length
      expect(Math.abs(opens - closes) <= closes, name).toBe(true)
    }
  })

  it('writes the mass, the volume and the volume to pipette of every plasmid as formulas, with the stock and the length as inputs', () => {
    const xml = sheetOf(digestionLigationWorkbook({ title: 'Assembly', calc, settings: DEFAULT_REACTION }))
    // settings occupy rows 4 to 15; the table header is row 17 and the plasmids follow
    expect(cellOf(xml, 'A18')).toContain('pBackbone')
    expect(cellOf(xml, 'C18')).toMatch(/<v>100<\/v>/)
    expect(cellOf(xml, 'D18')).toMatch(/<v>6394<\/v>/)
    expect(cellOf(xml, 'E18')).toContain(`<f>IF(B18="Backbone",$B$5,$B$6)</f>`)
    expect(cellOf(xml, 'F18')).toContain(`<f>E18*D18*${WORKBOOK_MASS_FACTOR_TEXT}</f>`)
    expect(cellOf(xml, 'G18')).toContain('<f>IF(AND(C18&gt;0,D18&gt;0),F18/C18,"")</f>')
    expect(cellOf(xml, 'H18')).toContain('ROUND(G18/$B$7,0)*$B$7')
    expect(cellOf(xml, 'H18')).toContain('MAX($B$8,')
  })

  it('stores with every formula the value the app calculates for it', () => {
    const xml = sheetOf(digestionLigationWorkbook({ title: 'Assembly', calc, settings: DEFAULT_REACTION }))
    const v = (ref: string) => Number(/<v>([^<]*)<\/v>/.exec(cellOf(xml, ref))?.[1])
    calc.rows.forEach((r, i) => {
      expect(v(`E${18 + i}`)).toBeCloseTo(r.fmol, 9)
      expect(v(`F${18 + i}`)).toBeCloseTo(r.ng, 9)
      expect(v(`G${18 + i}`)).toBeCloseTo(r.ul!, 9)
      expect(v(`H${18 + i}`)).toBeCloseTo(r.pipetteUl!, 9)
    })
    const dna = 18 + calc.rows.length
    expect(v(`H${dna}`)).toBeCloseTo(calc.dnaUl!, 9)
    calc.mix.forEach((m, i) => expect(v(`H${dna + 1 + i}`)).toBeCloseTo(m.ul, 9))
    const water = dna + 1 + calc.mix.length
    expect(v(`H${water}`)).toBeCloseTo(calc.waterUl!, 9)
    expect(v(`H${water + 1}`)).toBeCloseTo(calc.totalUl, 9)
  })

  it('leaves the stored values out where it is asked to (a spreadsheet engine then has to calculate the sheet)', () => {
    const xml = sheetOf(digestionLigationWorkbook({ title: 'Assembly', calc, settings: DEFAULT_REACTION, cachedValues: false }))
    expect(cellOf(xml, 'H18')).toContain('<f>')
    expect(cellOf(xml, 'H18')).not.toContain('<v>')
    expect(cellOf(xml, 'C18')).toContain('<v>100</v>') // an input stays
  })

  it('states the mix from the settings and the water as what is left of the total', () => {
    const xml = sheetOf(digestionLigationWorkbook({ title: 'Assembly', calc, settings: DEFAULT_REACTION }))
    const dna = 18 + calc.rows.length
    expect(cellOf(xml, `H${dna + 1}`)).toContain('<f>$B$4*$B$9/$B$10</f>')
    expect(cellOf(xml, `H${dna + 2}`)).toContain('<f>$B$11/($B$12*$B$13)</f>')
    expect(cellOf(xml, `H${dna + 3}`)).toContain('<f>$B$14/$B$15</f>')
    expect(cellOf(xml, `H${dna + 4}`)).toContain(`<f>IF(COUNT(H18:H${dna - 1})&lt;${calc.rows.length},"",$B$4-SUM(H${dna + 1}:H${dna + 3})-H${dna})</f>`)
  })

  it('gives an enzyme with an activator its own line, in the mix and in the settings', () => {
    const withActivator = digestionLigation(pieces, { ...DEFAULT_REACTION, enzyme: PAQCI })
    const cells = workbookCells({ title: 'Assembly', calc: withActivator, settings: { ...DEFAULT_REACTION, enzyme: PAQCI } }).cells
    expect(cells.some((c) => 'text' in c && c.text === 'PaqCI activator, in the reaction')).toBe(true)
    expect(cells.some((c) => 'text' in c && c.text === 'PaqCI activator')).toBe(true)
    expect(cells.some((c) => 'formula' in c && c.formula === '$B$16')).toBe(true)
    // and one without has no such line
    expect(workbookCells({ title: 'Assembly', calc, settings: { ...DEFAULT_REACTION, enzyme: BSAI_HFV2 } }).cells.some((c) => 'text' in c && /activator/.test(c.text))).toBe(false)
  })

  it('leaves the volume of a plasmid with no length or stock empty and the water with it', () => {
    const broken = digestionLigation([{ ...pieces[0], concNgPerUl: 0 }, ...pieces.slice(1)])
    const xml = sheetOf(digestionLigationWorkbook({ title: 'Assembly', calc: broken, settings: DEFAULT_REACTION }))
    expect(cellOf(xml, 'G18')).toContain('t="str"')
    expect(cellOf(xml, 'G18')).toMatch(/<v><\/v>/)
    const water = 18 + broken.rows.length + 1 + broken.mix.length
    expect(cellOf(xml, `H${water}`)).toMatch(/<v><\/v>/)
  })

  it('adds the incubation program with the total time as a formula, only where one is given', () => {
    const program: ProgramStep[] = [
      { label: 'Digestion', celsius: 37, minutes: 10, cycles: 1 },
      { label: 'Cycle, digestion', celsius: 37, minutes: 1, cycles: 30 },
      { label: 'Cycle, ligation', celsius: 16, minutes: 1, cycles: 30 },
      { label: 'Final ligation', celsius: 16, minutes: 10, cycles: 1 },
      { label: 'Inactivation', celsius: 65, minutes: 10, cycles: 1 },
    ]
    const withProgram = workbookCells({ title: 'Assembly', calc, settings: DEFAULT_REACTION, program })
    const total = withProgram.cells.find((c) => 'formula' in c && c.formula.startsWith('SUMPRODUCT'))
    expect(total).toBeDefined()
    expect((total as { cached: number }).cached).toBe(90)
    expect(workbookCells({ title: 'Assembly', calc, settings: DEFAULT_REACTION }).cells.some((c) => 'formula' in c && c.formula.startsWith('SUMPRODUCT'))).toBe(false)
  })

  it('writes a name with a markup character as text', () => {
    const odd = digestionLigation([{ ...pieces[0], name: 'p<1>&"x"' }, ...pieces.slice(1)])
    const xml = sheetOf(digestionLigationWorkbook({ title: 'A & B', calc: odd, settings: DEFAULT_REACTION }))
    expect(xml).toContain('p&lt;1&gt;&amp;"x"')
    expect(xml).toContain('A &amp; B')
  })
})
