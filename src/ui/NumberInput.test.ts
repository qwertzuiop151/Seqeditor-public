// A number field can be cleared and retyped without the minimum sneaking in (review findings tools-misc-electron-main-scripts-23
// Random sequence length, digest-05 Digest options).
import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'
import { parseNumberDraft } from './NumberInput'

describe('parseNumberDraft', () => {
  it('an empty field is not a number yet (the old field turned it into its minimum 1, so typing 500 gave 1500)', () => {
    expect(parseNumberDraft('', 1, 100000)).toBeNull()
  })

  it('typing 5, 0, 0 into the cleared field ends at 500', () => {
    const typed = ['5', '50', '500'].map((t) => parseNumberDraft(t, 1, 100000))
    expect(typed).toEqual([5, 50, 500])
  })

  it('below the minimum is not applied, above the maximum is clamped, decimals only where allowed', () => {
    expect(parseNumberDraft('0', 1, 10)).toBeNull()
    expect(parseNumberDraft('25', 1, 10)).toBe(10)
    expect(parseNumberDraft('2.5', 1, 10)).toBeNull()
    expect(parseNumberDraft('62.5', 0, 100, false)).toBe(62.5)
    expect(parseNumberDraft('abc', 0, 100)).toBeNull()
  })
})

describe('Random sequence uses it', () => {
  it('no field maps an empty value to a number on the spot any more', () => {
    const src = readFileSync(new URL('../tools/random/RandomSequenceView.tsx', import.meta.url), 'utf8')
    expect(src).not.toMatch(/Number\(e\.target\.value\) \|\| 1/)
    expect(src).toMatch(/<NumberInput[\s\S]{0,120}value=\{settings\.length\}/)
  })
})
