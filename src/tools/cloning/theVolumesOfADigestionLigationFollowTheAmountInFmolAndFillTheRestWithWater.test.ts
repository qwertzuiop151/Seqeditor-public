// The calculation of dev/golden-gate/digestion-ligation-volumes-verify-independent.py is the independent check on random inputs; the worked example below is a published
// lab protocol sheet (one backbone and six inserts at 100 ng/uL, 10 uL) whose numbers were read from the sheet itself.
import { describe, expect, it } from 'vitest'
import { BSAI_HFV2, DEFAULT_REACTION, NG_PER_FMOL_PER_BP, PAQCI, digestionLigation, roundToStep, type DnaPiece } from './digestionLigationVolumes'

const piece = (name: string, bp: number, role: DnaPiece['role'], concNgPerUl = 100): DnaPiece => ({ id: name, name, bp, concNgPerUl, role })

// bp of the sheet's backbone and six inserts
const SHEET: DnaPiece[] = [piece('backbone', 6394, 'backbone'), ...[2100, 4700, 180, 1800, 250, 286].map((bp, i) => piece(`insert ${i + 1}`, bp, 'insert'))]

describe('the worked example of a lab sheet', () => {
  const r = digestionLigation(SHEET)
  it('asks 25 fmol of the backbone and 50 fmol of every insert and gives the mass of each', () => {
    expect(r.rows.map((x) => x.fmol)).toEqual([25, 50, 50, 50, 50, 50, 50])
    expect(r.rows.map((x) => Number(x.ng.toFixed(4)))).toEqual([105.501, 69.3, 155.1, 5.94, 59.4, 8.25, 9.438])
  })
  it('gives the volume that carries the mass', () => {
    expect(r.rows.map((x) => Number((x.ul as number).toFixed(5)))).toEqual([1.05501, 0.693, 1.551, 0.0594, 0.594, 0.0825, 0.09438])
  })
  it('pipettes a tenth of a microlitre, never less than 0.2 uL (the sheet says take 1.1, 0.7, 1.6, 0.2, 0.6, 0.2, 0.2)', () => {
    expect(r.rows.map((x) => x.pipetteUl)).toEqual([1.1, 0.7, 1.6, 0.2, 0.6, 0.2, 0.2])
    expect(r.rows.map((x) => x.raisedToFloor)).toEqual([false, false, false, true, false, true, true])
  })
  it('puts 1 uL buffer, 0.2 uL ligase and 0.25 uL enzyme in the mix and fills 10 uL with 3.95 uL water', () => {
    expect(r.mix.map((m) => [m.key, m.ul])).toEqual([['buffer', 1], ['ligase', 0.2], ['enzyme', 0.25]])
    expect(r.dnaUl).toBe(4.6)
    expect(r.waterUl).toBe(3.95)
    expect(r.overfull).toBe(false)
  })
  it('states what the pipetted volume carries, so a volume raised to the floor shows its excess', () => {
    const small = r.rows[3]
    expect(small.pipetteFmol).toBeCloseTo((0.2 * 100) / (180 * NG_PER_FMOL_PER_BP), 9)
    expect(small.pipetteFmol).toBeGreaterThan(160)
    expect(r.rows[1].pipetteFmol).toBeCloseTo(50.5, 1) // 0.7 uL of the 2100 bp insert
  })
})

describe('the amounts, the volume and the enzyme are settings', () => {
  it('scales the mass with the amount and the length, and the volume with the concentration', () => {
    const r = digestionLigation([piece('b', 5000, 'backbone', 50), piece('i', 1000, 'insert', 200)], { ...DEFAULT_REACTION, backboneFmol: 30, insertFmol: 60 })
    expect(r.rows[0].ng).toBeCloseTo(30 * 5000 * 660e-6, 9)
    expect(r.rows[0].ul).toBeCloseTo((30 * 5000 * 660e-6) / 50, 9)
    expect(r.rows[1].ul).toBeCloseTo((60 * 1000 * 660e-6) / 200, 9)
  })
  it('scales the buffer with the total volume and keeps the units of ligase and enzyme', () => {
    const r = digestionLigation([piece('b', 5000, 'backbone')], { ...DEFAULT_REACTION, totalUl: 20 })
    expect(r.mix.find((m) => m.key === 'buffer')?.ul).toBe(2)
    expect(r.mix.find((m) => m.key === 'ligase')?.ul).toBe(0.2)
    expect(r.mix.find((m) => m.key === 'enzyme')?.ul).toBe(0.25)
    expect(r.totalUl).toBe(20)
  })
  it('takes the ligase of the lab protocol as one of 30 Weiss U/uL, 0.2 uL of which are 6 Weiss units (1200 CEU), and follows another stock by itself', () => {
    expect([DEFAULT_REACTION.ligaseStockWeissPerUl, DEFAULT_REACTION.ligaseCeuPerReaction, DEFAULT_REACTION.ceuPerWeissUnit]).toEqual([30, 1200, 200])
    const volume = (stock: number) => digestionLigation([piece('b', 5000, 'backbone')], { ...DEFAULT_REACTION, ligaseStockWeissPerUl: stock }).mix.find((m) => m.key === 'ligase')?.ul
    expect(volume(30)).toBe(0.2)
    expect(volume(5)).toBe(1.2)
    expect(volume(60)).toBe(0.1)
  })
  it('takes the enzyme and its activator from the enzyme stock (PaqCI: 0.5 uL of 10 U/uL and 0.125 uL activator)', () => {
    const r = digestionLigation([piece('b', 5000, 'backbone')], { ...DEFAULT_REACTION, enzyme: PAQCI })
    expect(r.mix.map((m) => [m.key, m.ul])).toEqual([['buffer', 1], ['ligase', 0.2], ['enzyme', 0.5], ['activator', 0.125]])
    expect(digestionLigation([piece('b', 5000, 'backbone')], { ...DEFAULT_REACTION, enzyme: BSAI_HFV2 }).mix).toHaveLength(3)
  })
  it('rounds to the step given, and not at all with a step of 0', () => {
    expect(roundToStep(1.05501, 0.1)).toBe(1.1)
    expect(roundToStep(0.649, 0.1)).toBe(0.6)
    expect(roundToStep(0.65, 0.1)).toBe(0.7)
    expect(roundToStep(0.0594, 0.05)).toBe(0.05)
    expect(roundToStep(0.0594, 0)).toBe(0.0594)
    const r = digestionLigation([piece('i', 180, 'insert')], { ...DEFAULT_REACTION, stepUl: 0, minUl: 0 })
    expect(r.rows[0].pipetteUl).toBeCloseTo(0.0594, 9)
    expect(r.rows[0].raisedToFloor).toBe(false)
  })
})

describe('what does not fit or cannot be calculated', () => {
  it('reports negative water and says so where the pieces and the mix are more than the total volume', () => {
    const r = digestionLigation([piece('b', 6394, 'backbone', 10), piece('i', 4700, 'insert', 10)])
    expect(r.waterUl).toBeCloseTo(10 - 1.45 - 10.6 - 15.5, 6)
    expect(r.overfull).toBe(true)
  })
  it('gives no volume for a piece without a positive length or concentration, and no water while one is missing', () => {
    const r = digestionLigation([piece('b', 6394, 'backbone'), piece('i', 4700, 'insert', 0), piece('j', 0, 'insert')])
    expect(r.rows.map((x) => x.pipetteUl)).toEqual([1.1, null, null])
    expect(r.rows[1].ul).toBeNull()
    expect(r.dnaUl).toBeNull()
    expect(r.waterUl).toBeNull()
    expect(r.overfull).toBe(false)
  })
  it('has the mix and the whole total as water for no piece at all', () => {
    const r = digestionLigation([])
    expect(r.dnaUl).toBe(0)
    expect(r.waterUl).toBe(8.55)
  })
})
