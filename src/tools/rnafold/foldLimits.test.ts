// The length limit, its sentence, the duration estimate and the job runner that refuses an over-long job before any calculation starts.
import { describe, expect, it } from 'vitest'
import { MAX_FOLD_LENGTH, MIN_FOLD_LENGTH, estimateFoldSeconds, foldLengthVerdict } from './foldLimits'
import { runRnaFoldJob, type RnaFoldWorkerReply } from './rnaFoldJob'

describe('foldLengthVerdict', () => {
  it('allows the range from the shortest pairable sequence to the limit', () => {
    expect(foldLengthVerdict(MIN_FOLD_LENGTH)).toEqual({ allowed: true, reason: null })
    expect(foldLengthVerdict(MAX_FOLD_LENGTH)).toEqual({ allowed: true, reason: null })
  })
  it('refuses above the limit with a sentence that names the length, the limit and the alternative', () => {
    const v = foldLengthVerdict(MAX_FOLD_LENGTH + 1)
    expect(v.allowed).toBe(false)
    expect(v.reason).toContain((MAX_FOLD_LENGTH + 1).toLocaleString('en-US'))
    expect(v.reason).toContain(MAX_FOLD_LENGTH.toLocaleString('en-US'))
    expect(v.reason).toContain('Local structure')
    expect(v.reason).not.toMatch(/[–—]/) // no dash in visible text
  })
  it('refuses too short and nonsensical lengths with a reason', () => {
    for (const n of [0, 1, MIN_FOLD_LENGTH - 1, NaN, -3]) {
      const v = foldLengthVerdict(n)
      expect(v.allowed).toBe(false)
      expect(v.reason).toMatch(/nt/)
    }
  })
  it('the limit is a round number and never above 3000', () => {
    expect(MAX_FOLD_LENGTH).toBeLessThanOrEqual(3000)
    expect(MAX_FOLD_LENGTH % 100).toBe(0)
  })
})

describe('estimateFoldSeconds', () => {
  it('grows with the length and stays within about 30 seconds at the limit (2,000 nt: about 13 s with isolated base pairs excluded, about 20 s with them allowed)', () => {
    for (const noLonelyPairs of [true, false]) {
      expect(estimateFoldSeconds(500, noLonelyPairs)).toBeLessThan(estimateFoldSeconds(1000, noLonelyPairs))
      expect(estimateFoldSeconds(MAX_FOLD_LENGTH, noLonelyPairs)).toBeGreaterThan(8)
      expect(estimateFoldSeconds(MAX_FOLD_LENGTH, noLonelyPairs)).toBeLessThan(35)
    }
  })

  it('says that a fold with isolated base pairs allowed (the start of the window) takes longer: measured 1.5 to 1.7 times as long, 08.12.2026', () => {
    for (const n of [1000, 1500, MAX_FOLD_LENGTH]) {
      const ratio = estimateFoldSeconds(n, false) / estimateFoldSeconds(n, true)
      expect(ratio, String(n)).toBeGreaterThan(1.35)
      expect(ratio, String(n)).toBeLessThan(1.8)
    }
    // the measured full folds of that day (seconds): 3.6 at 1,000 bases, 9.7 at 1,500, 20.7 at 2,000; the estimate is within 6 % of each
    expect(estimateFoldSeconds(1000, false)).toBeCloseTo(3.6, 0)
    expect(Math.abs(estimateFoldSeconds(1500, false) / 9.66 - 1)).toBeLessThan(0.06)
    expect(Math.abs(estimateFoldSeconds(2000, false) / 20.67 - 1)).toBeLessThan(0.06)
  })
})

describe('runRnaFoldJob', () => {
  it('refuses a job above the limit without starting the calculation', () => {
    const replies: RnaFoldWorkerReply[] = []
    runRnaFoldJob({ sequence: 'A'.repeat(MAX_FOLD_LENGTH + 10), options: {} }, (r) => replies.push(r))
    expect(replies).toHaveLength(1)
    expect('error' in replies[0] && replies[0].error).toContain('Local structure')
  })
  it('runs a small job to its result and hands the buffers over', () => {
    const replies: { reply: RnaFoldWorkerReply; transfer?: ArrayBuffer[] }[] = []
    runRnaFoldJob({ sequence: 'GGGGGAAAACCCCCUUUGGGGGAAAACCCCC', options: { noLonelyPairs: true } }, (reply, transfer) => replies.push({ reply, transfer }))
    const last = replies[replies.length - 1]
    expect('result' in last.reply).toBe(true)
    expect(last.transfer?.length).toBeGreaterThan(5)
    if ('result' in last.reply) expect(last.reply.result.mfe.dotBracket.length).toBe(31)
  })
})
