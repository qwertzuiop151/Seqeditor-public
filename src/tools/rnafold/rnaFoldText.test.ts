// The structure as text, in the form RNAfold prints it.
import { describe, expect, it } from 'vitest'
import { analyzeRnaFolding } from './rnaFoldAnalysis'
import { STRUCTURE_LABEL, structureText } from './rnaFoldText'

const a = analyzeRnaFolding('GGGGGAAAACCCCC', { noLonelyPairs: true })

describe('structureText', () => {
  it('is a name line, the sequence, and the structure with its energy in kcal/mol in brackets', () => {
    const lines = structureText(a, 'mfe', 'pDC148_412-2271').split('\n')
    expect(lines).toHaveLength(3)
    expect(lines[0]).toBe('>pDC148_412-2271 MFE structure')
    expect(lines[1]).toBe('GGGGGAAAACCCCC')
    expect(lines[2]).toBe(`${a.mfe.dotBracket} (${a.mfe.energy.toFixed(2)})`)
    expect(lines[2]).toMatch(/^[().]+ \(-?\d+\.\d\d\)$/)
  })
  it('names the centroid structure and carries its own structure and energy', () => {
    const lines = structureText(a, 'centroid', 'x').split('\n')
    expect(lines[0]).toBe(`>x ${STRUCTURE_LABEL.centroid}`)
    expect(lines[2]).toBe(`${a.centroid.dotBracket} (${a.centroid.energy.toFixed(2)})`)
  })
  it('the hairpin of five G-C pairs around a loop of four A is folded as five pairs', () => {
    expect(a.mfe.dotBracket).toBe('(((((....)))))')
  })
})
