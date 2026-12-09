// When the RNA folding window folds by itself: at once on opening and for a choice made with a button, after the typing has stopped for a typed change, never for a region that cannot be folded, and not again for the
// job that was started last.
import { describe, expect, it } from 'vitest'
import { PROGRESS_AFTER_MS, SETTLE_MS, autoFoldPlan, jobKeyOf, progressOf, sameJob } from './rnaFoldAutoStart'

const base = { molecule: 'rna', lonelyPairs: 'excluded', temperature: 37, bases: 'GGGGGAAAACCCCC' }

describe('jobKeyOf and sameJob', () => {
  it('are the same for the same asking and differ when the molecule, lonely pairs, the temperature or one base differs', () => {
    expect(sameJob(jobKeyOf(base), jobKeyOf({ ...base }))).toBe(true)
    for (const other of [{ molecule: 'dna' }, { lonelyPairs: 'allowed' }, { temperature: 25 }, { bases: 'GGGGGAAAACCCCA' }]) expect(sameJob(jobKeyOf(base), jobKeyOf({ ...base, ...other })), JSON.stringify(other)).toBe(false)
  })
  it('a fold that was never started is no job to compare with', () => {
    expect(sameJob(null, jobKeyOf(base))).toBe(false)
  })
})

describe('autoFoldPlan', () => {
  it('folds at once when the window opens', () => {
    expect(autoFoldPlan(null, jobKeyOf(base), true, true)).toEqual({ fold: true, delayMs: 0 })
  })
  it('waits for the typing to stop where the window opened on a region that could not be folded and a region that can is typed (no fold for 18 of the 1800 typed)', () => {
    expect(autoFoldPlan(null, jobKeyOf(base), true, false)).toEqual({ fold: true, delayMs: SETTLE_MS })
    expect(autoFoldPlan(null, jobKeyOf({ ...base, bases: '' }), false, true).fold).toBe(false)
  })
  it('does not fold again for the job that was started last', () => {
    expect(autoFoldPlan(jobKeyOf(base), jobKeyOf({ ...base }), true).fold).toBe(false)
  })
  it('folds at once for a choice made with a button (molecule, lonely pairs)', () => {
    expect(autoFoldPlan(jobKeyOf(base), jobKeyOf({ ...base, molecule: 'dna' }), true)).toEqual({ fold: true, delayMs: 0 })
    expect(autoFoldPlan(jobKeyOf(base), jobKeyOf({ ...base, lonelyPairs: 'allowed' }), true)).toEqual({ fold: true, delayMs: 0 })
  })
  it('waits for the typing to stop where a region number, the temperature or a base of the construct changed', () => {
    expect(autoFoldPlan(jobKeyOf(base), jobKeyOf({ ...base, temperature: 25 }), true)).toEqual({ fold: true, delayMs: SETTLE_MS })
    expect(autoFoldPlan(jobKeyOf(base), jobKeyOf({ ...base, bases: 'GGGGGAAAACCCC' }), true)).toEqual({ fold: true, delayMs: SETTLE_MS })
    // a choice and a typed change together: the typed one decides, the wait applies
    expect(autoFoldPlan(jobKeyOf(base), jobKeyOf({ ...base, molecule: 'dna', temperature: 25 }), true).delayMs).toBe(SETTLE_MS)
  })
  it('never folds a region that cannot be folded, also not on opening', () => {
    expect(autoFoldPlan(null, jobKeyOf({ ...base, bases: '' }), false).fold).toBe(false)
    expect(autoFoldPlan(jobKeyOf(base), jobKeyOf({ ...base, temperature: 25 }), false).fold).toBe(false)
  })
  it('the wait is longer than the time between two digits and shorter than a pause to think', () => {
    expect(SETTLE_MS).toBeGreaterThan(250)
    expect(SETTLE_MS).toBeLessThan(1000)
    expect(PROGRESS_AFTER_MS).toBeLessThan(SETTLE_MS)
  })
})

describe('progressOf', () => {
  it('names the step by the share done and states the percent and the seconds', () => {
    expect(progressOf(0.1, 1000, 4000, 1800, true)).toMatchObject({ pct: 10, step: 'minimum free energy', elapsedS: 3 })
    expect(progressOf(0.62, 1000, 8000, 1800, true)).toMatchObject({ pct: 62, step: 'partition function', elapsedS: 7 })
  })
  it('gives an estimate for a long calculation and none for a short one', () => {
    expect(progressOf(0.5, 0, 0, 1800, true).estimateS).toBeGreaterThan(8)
    expect(progressOf(0.5, 0, 0, 100, true).estimateS).toBeNull()
  })
  it('states a longer estimate for a fold with isolated base pairs allowed than for one with them excluded', () => {
    expect(progressOf(0.5, 0, 0, 1800, false).estimateS!).toBeGreaterThan(progressOf(0.5, 0, 0, 1800, true).estimateS!)
  })
  it('keeps the percent within 0 and 100 and treats a value that is not a number as 0', () => {
    expect(progressOf(1.4, 0, 0, 100, true).pct).toBe(100)
    expect(progressOf(-1, 0, 0, 100, true).pct).toBe(0)
    expect(progressOf(NaN, 0, 0, 100, true).pct).toBe(0)
  })
})
