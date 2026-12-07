// The figures of the RNA folding window as SVG text: what a structure drawing, the dot plot and the mountain plot hold, that every base names its probability in words, that a colour never stands alone, and that
// text from outside is escaped.
import { describe, expect, it } from 'vitest'
import { analyzeRnaFolding } from './rnaFoldAnalysis'
import { PALETTE } from './rnaFoldColours'
import { MOUNTAIN_CURVES, baseTooltip, dotPlotSvg, escapeXml, mountainPlotSvg, niceStep, numberStep, structureSvg } from './rnaFoldSvg'

const SEQUENCE = 'GGGGGAAAACCCCC' // a hairpin of five G-C pairs around four A
const a = analyzeRnaFolding(SEQUENCE, { noLonelyPairs: true })
const n = a.length
const count = (svg: string, tag: string) => (svg.match(new RegExp(`<${tag}[ >]`, 'g')) ?? []).length
const options = { colour: 'probability' as const, letters: true, numbers: false, title: 'MFE structure of x' }

describe('the structure drawing', () => {
  it('draws one disc and one tooltip for each base, and the letters of the sequence on them', () => {
    const f = structureSvg(a, a.mfe, options)
    expect(count(f.svg, 'circle')).toBe(n)
    expect(count(f.svg, 'title')).toBe(n)
    // the letters, plus the two ends of the colour bar
    expect(count(f.svg, 'text')).toBe(n + 2)
    expect(f.svg).toContain('role="img"')
    expect(f.svg).toContain('aria-label="MFE structure of x"')
    expect(f.width).toBe(452)
    expect(f.height).toBe(650)
  })
  it('draws no letters where they are switched off', () => {
    expect(count(structureSvg(a, a.mfe, { ...options, letters: false }).svg, 'text')).toBe(2)
  })
  it('numbers every tenth base where the numbers are switched on, counted from 1', () => {
    const f = structureSvg(a, a.mfe, { ...options, numbers: true })
    expect(count(f.svg, 'text')).toBe(n + 2 + Math.floor(n / numberStep(n)))
    expect(f.svg).toContain('>10</text>')
    expect(structureSvg(a, a.mfe, options).svg).not.toContain('>10</text>')
  })
  it('colours the discs from the scale in the probability and the entropy mode, and draws white discs and no colour bar without colour', () => {
    const p = structureSvg(a, a.mfe, options).svg
    expect(PALETTE.some((c) => p.includes(`fill="${c}"`))).toBe(true)
    expect(p).toContain('>1</text>')
    const e = structureSvg(a, a.mfe, { ...options, colour: 'entropy' }).svg
    expect(e).toContain(`>${a.entropyScale.toFixed(1)}</text>`)
    const none = structureSvg(a, a.mfe, { ...options, colour: 'none' }).svg
    expect(PALETTE.some((c) => none.includes(`fill="${c}"`))).toBe(false)
    expect(count(none, 'text')).toBe(n)
  })
  it('draws the centroid structure from its own pairs', () => {
    const f = structureSvg(a, a.centroid, options)
    expect(count(f.svg, 'line')).toBe(a.centroid.partner.filter((j, i) => j > i).length)
  })
})

describe('the tooltip of a base', () => {
  it('names the base, its partner and the probability of the state shown, so the colour is never the only carrier', () => {
    const paired = baseTooltip(a, a.mfe, 'probability', 0)
    expect(paired).toMatch(/^G1 paired with C14, p\(pair\) = \d\.\d\d$/)
    const loop = baseTooltip(a, a.mfe, 'probability', 7)
    expect(loop).toMatch(/^A8 unpaired, p\(unpaired\) = \d\.\d\d$/)
    expect(baseTooltip(a, a.mfe, 'entropy', 0)).toMatch(/positional entropy \d\.\d\d bits$/)
    expect(baseTooltip(a, a.mfe, 'none', 0)).toBe('G1 paired with C14')
  })
})

describe('the dot plot', () => {
  it('holds a square for every listed pair and one for every pair of the minimum free energy structure, with the letters along its edges', () => {
    const f = dotPlotSvg(a)
    const mfePairs = a.mfe.partner.filter((j, i) => j > i).length
    expect(count(f.svg, 'rect')).toBe(1 /* the white background */ + 1 /* the frame */ + a.pairs.p.length + mfePairs)
    expect(count(f.svg, 'text')).toBe(2 * n)
    expect(f.svg).toContain('aria-label="Base-pair probabilities (dot plot)"')
  })
})

describe('the mountain plot', () => {
  it('draws three curves in three line patterns, so no curve is told apart by colour alone, with a legend that names them', () => {
    const f = mountainPlotSvg(a)
    expect(count(f.svg, 'polyline')).toBe(3 + 1 /* the entropy */)
    for (const c of MOUNTAIN_CURVES) expect(f.svg).toContain(`>${c.label}</text>`)
    expect(new Set(MOUNTAIN_CURVES.map((c) => c.dash)).size).toBe(3)
    expect(new Set(MOUNTAIN_CURVES.map((c) => c.colour)).size).toBe(3)
    expect(f.svg).toContain('Enclosing base pairs')
    expect(f.svg).toContain('Entropy (bits)')
  })
})

describe('what the figures are made of', () => {
  it('escapes the characters of a text that comes from outside', () => {
    expect(escapeXml('a<b&"c">')).toBe('a&lt;b&amp;&quot;c&quot;&gt;')
    expect(structureSvg(a, a.mfe, { ...options, title: 'x"><script>' }).svg).not.toContain('<script>')
  })
  it('chooses a step of 1, 2 or 5 times a power of ten for the axes', () => {
    expect(niceStep(74, 8)).toBe(10)
    expect(niceStep(100, 8)).toBe(20)
    expect(niceStep(2000, 8)).toBe(500)
    expect(niceStep(0, 8)).toBe(1)
  })
  it('numbers fewer bases where there are many', () => {
    expect([numberStep(74), numberStep(300), numberStep(301), numberStep(1000), numberStep(1001)]).toEqual([10, 10, 50, 50, 100])
  })
})
