import { describe, expect, it } from 'vitest'
import { DEFAULT_REACTION } from '../cloning/digestionLigationVolumes'
import { REACTION_FIELDS, defaultOfField, enzymeStockOf, parseReactionOverrides, reactionSettingsOf, serializeReactionOverrides, withEnzymeStockOf, withFieldOf } from './reactionSettings'

describe('the settings of the reaction', () => {
  it('are the defaults where the user changed nothing, for the two enzymes the program knows', () => {
    expect(reactionSettingsOf('BsaI', {})).toEqual({ ...DEFAULT_REACTION, enzyme: { name: 'BsaI-HFv2', unitsPerReaction: 5, stockUnitsPerUl: 20 } })
    const paqci = reactionSettingsOf('PaqCI', {})!
    expect(paqci.enzyme.stockUnitsPerUl).toBe(10)
    expect(paqci.enzyme.activator).toEqual({ name: 'PaqCI activator', ul: 0.125 })
    expect(reactionSettingsOf('AarI', {})!.enzyme.name).toBe('PaqCI')
  })

  it('cannot be calculated for an enzyme whose stock nobody stated, and can once the user did', () => {
    expect(reactionSettingsOf('BsmBI', {})).toBeNull()
    expect(enzymeStockOf('BsmBI', {})).toBeNull()
    const o = withEnzymeStockOf({}, 'BsmBI', 10)
    expect(reactionSettingsOf('BsmBI', o)!.enzyme).toEqual({ name: 'BsmBI', unitsPerReaction: 5, stockUnitsPerUl: 10 })
    expect(reactionSettingsOf('bsmbi', o)!.enzyme.stockUnitsPerUl).toBe(10)
  })

  it('take the stock of another tube of an enzyme that is known, and keep the activator of PaqCI', () => {
    const o = withEnzymeStockOf({}, 'PaqCI', 5)
    const s = reactionSettingsOf('PaqCI', o)!
    expect(s.enzyme.stockUnitsPerUl).toBe(5)
    expect(s.enzyme.activator?.ul).toBe(0.125)
  })

  it('take what the user changed and the default for every other field', () => {
    const s = reactionSettingsOf('BsaI', { totalUl: 20, insertFmol: 40, enzymeUnits: 10 })!
    expect([s.totalUl, s.insertFmol, s.backboneFmol, s.enzyme.unitsPerReaction]).toEqual([20, 40, 25, 10])
  })

  it('go back to the default where a field is taken back, and refuse a value the field does not accept', () => {
    let o = withFieldOf({}, 'totalUl', 15)
    expect(o).toEqual({ totalUl: 15 })
    o = withFieldOf(o, 'totalUl', undefined)
    expect(o).toEqual({})
    expect(withFieldOf({}, 'totalUl', 0)).toEqual({})
    expect(withFieldOf({}, 'totalUl', -4)).toEqual({})
    expect(withFieldOf({}, 'backboneFmol', Number.NaN)).toEqual({})
    expect(withFieldOf({}, 'stepUl', 0)).toEqual({ stepUl: 0 }) // no rounding is a choice
    expect(withFieldOf({}, 'minUl', 0)).toEqual({ minUl: 0 }) // so is no smallest volume
  })

  it('come back from their text exactly, and the text of nothing changed is empty', () => {
    expect(serializeReactionOverrides({})).toBe('')
    const o = withEnzymeStockOf(withFieldOf(withFieldOf({}, 'insertFmol', 40), 'minUl', 0.1), 'BsmBI', 10)
    expect(parseReactionOverrides(serializeReactionOverrides(o))).toEqual(o)
    expect(serializeReactionOverrides(parseReactionOverrides(serializeReactionOverrides(o)))).toBe(serializeReactionOverrides(o))
  })

  it('leave out what a damaged text holds, and never throw', () => {
    expect(parseReactionOverrides('')).toEqual({})
    expect(parseReactionOverrides('not json')).toEqual({})
    expect(parseReactionOverrides('[1,2]')).toEqual({})
    expect(parseReactionOverrides('{"totalUl":"ten","insertFmol":-5,"unknown":3,"stepUl":0.2,"enzymeStocks":{"bsmbi":"x","bbsi":8}}')).toEqual({ stepUl: 0.2, enzymeStocks: { bbsi: 8 } })
  })

  it('name a default for every field, the one of the calculation', () => {
    // the ligase of the lab protocol is 30 Weiss U/uL, and 0.2 uL of it (6 Weiss units, 1200 CEU) is what the protocol pipettes
    expect(REACTION_FIELDS.map((f) => defaultOfField(f.key))).toEqual([10, 25, 50, 0.1, 0.2, 1, 10, 1200, 30, 200, 5])
  })
})
