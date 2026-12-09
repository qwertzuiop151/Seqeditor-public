// A part can choose how it is made: by PCR (the default), from annealed oligos or by overlap extension. The choice belongs to the part: it is stored with it (the list in the browser storage and the
// saved window are written and read by the same two functions), it is part of what the planners are asked (so a plan made for another choice is never shown), and the guard of unsaved changes sees it.
// The parts list shows the choice only where more than one way applies (madeByOptions); a failure note offers the way that applies to the part that stops the plan, and its button writes the choice.
import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { partsOfStoredForm, storedFormOf, type AssemblyPart } from './assemblyParts'
import { partSignature, planInputsKey } from './cloningDocument'
import { madeByOptions } from './MadeByChoice'
import { DEFAULT_RULES } from './cloningTypes'
import { maxDuplexPart } from './shortParts'

const part = (id: string, madeBy?: AssemblyPart['madeBy']): AssemblyPart => ({ id, name: `Part ${id}`, sequence: 'ACGT'.repeat(30), source: 'a source', ...(madeBy ? { madeBy } : {}) })

describe('the choice of a part how it is made', () => {
  it('is stored with the part for annealed oligos and for overlap extension, and left out for PCR', () => {
    const { stored } = storedFormOf([part('a', 'annealed'), part('b', 'overlap'), part('c')])
    expect(stored.map((s) => s.mb)).toEqual(['annealed', 'overlap', undefined])
    expect('mb' in stored[2]).toBe(false)
  })

  it('comes back from the stored form as it went in, for every part of a list', () => {
    const { stored, sources } = storedFormOf([part('a', 'annealed'), part('b', 'overlap'), part('c')])
    expect(partsOfStoredForm(JSON.parse(JSON.stringify(stored)), sources).map((p) => p.madeBy)).toEqual(['annealed', 'overlap', undefined])
  })

  it('is read as no choice where the stored value names no way: a file written by something else never makes a part that no planner knows', () => {
    const { stored } = storedFormOf([part('a'), part('b')])
    const odd = [{ ...stored[0], mb: 'pcr' }, { ...stored[1], mb: 'tiling' }, { ...stored[0], id: 'c', mb: 7 }]
    expect(partsOfStoredForm(odd, {}).map((p) => p.madeBy)).toEqual([undefined, undefined, undefined])
  })

  const asked = (parts: AssemblyPart[]) => planInputsKey({ parts, method: 'typeIIS', steps: 'single', enzymes: null, overhangs: {}, junctionEnzymes: undefined })

  it('is part of what the planners are asked: each way is another question, so a plan made for one way is never shown for another', () => {
    const keys = [asked([part('a')]), asked([part('a', 'annealed')]), asked([part('a', 'overlap')])]
    expect(new Set(keys).size).toBe(3)
    expect(asked([part('a', 'annealed')])).toBe(asked([part('a', 'annealed')]))
  })

  it('is seen by the guard of unsaved changes: a part that has chosen a way is not the part as it was saved', () => {
    expect(partSignature(part('a'))).not.toBe(partSignature(part('a', 'overlap')))
    expect(partSignature(part('a', 'annealed'))).not.toBe(partSignature(part('a', 'overlap')))
    expect(partSignature(part('a', 'overlap'))).toBe(partSignature(part('a', 'overlap')))
  })
})

describe('the options the parts list shows for a part (madeByOptions)', () => {
  const words = (length: number, chemistry: 'typeIIS' | 'gibson', current?: AssemblyPart['madeBy']) => madeByOptions(length, chemistry, current).map((o) => o.option)

  it('show no choice for a part that the primer of a neighbour carries by the standard of the lab (70 bp or less) while it has chosen nothing', () => {
    expect(words(DEFAULT_RULES.maxCarried, 'typeIIS')).toEqual([])
    expect(words(30, 'gibson')).toEqual([])
  })

  it('offer PCR, annealed oligos and overlap extension from 71 bp in the Type IIS method, up to the longest duplex', () => {
    expect(words(DEFAULT_RULES.maxCarried + 1, 'typeIIS')).toEqual(['pcr', 'annealed', 'overlap'])
    expect(words(maxDuplexPart(DEFAULT_RULES), 'typeIIS')).toEqual(['pcr', 'annealed', 'overlap'])
    expect(words(maxDuplexPart(DEFAULT_RULES) + 1, 'typeIIS')).toEqual(['pcr', 'overlap'])
  })

  it('offer no annealed oligos in the Gibson method, and overlap extension up to 500 bp in both', () => {
    expect(words(100, 'gibson')).toEqual(['pcr', 'overlap'])
    expect(words(DEFAULT_RULES.maxOverlapExtensionPart, 'gibson')).toEqual(['pcr', 'overlap'])
    expect(words(DEFAULT_RULES.maxOverlapExtensionPart + 1, 'typeIIS')).toEqual([])
  })

  it('keep the way a part has chosen even where it no longer applies, with the reason, so that the part can be turned back to PCR', () => {
    const tooLong = madeByOptions(600, 'typeIIS', 'overlap')
    expect(tooLong.map((o) => o.option)).toEqual(['pcr', 'overlap'])
    expect(tooLong[1].reason).toBe('a part of 600 bp is longer than the 500 bp that overlap extension makes (by 100 bp)')
    const otherMethod = madeByOptions(100, 'gibson', 'annealed')
    expect(otherMethod.map((o) => o.option)).toEqual(['pcr', 'annealed', 'overlap'])
    expect(otherMethod[1].reason).toMatch(/^only the Type IIS method plans it/)
    const short = madeByOptions(40, 'typeIIS', 'overlap')
    expect(short.map((o) => o.option)).toEqual(['pcr', 'annealed', 'overlap'])
    expect(short[2].reason).toBe('a part of 40 bp is shorter than the 60 bp that two outer primers and two tiles need')
  })

  it('give a reason to no way that applies', () => {
    for (const o of madeByOptions(100, 'typeIIS')) expect(o.reason).toBeUndefined()
  })
})

describe('the wiring of the choice in the window', () => {
  const view = readFileSync(new URL('./CloningView.tsx', import.meta.url), 'utf8')
  const column = readFileSync(new URL('./PartsColumn.tsx', import.meta.url), 'utf8')

  it('hands the method of the window to the parts list, which offers the ways that apply in it', () => {
    expect(/<PartsColumn[^>]*\schemistry=\{chemistry\}/.test(view)).toBe(true)
    expect(/<MadeByChoice[^>]*\schemistry=\{chemistry\}/.test(column)).toBe(true)
  })

  it('writes the choice of a part to the list when a way is clicked, back to PCR as no choice', () => {
    expect(column).toContain('onChoose={(way) => list.setMadeBy(part.id, way)}') // the list of the window the card is in (issue #242)
  })

  it('shows the buttons of a failure where the failure is told, and a click makes the named part the way the button names', () => {
    expect(view).toContain('plan.fixes?.length')
    expect(view).toContain('onClick={() => list.setMadeBy(fix.partId, fix.madeBy)}')
    expect(view.indexOf('No plan: {plan.reason}')).toBeLessThan(view.indexOf('plan.fixes?.length'))
  })
})
