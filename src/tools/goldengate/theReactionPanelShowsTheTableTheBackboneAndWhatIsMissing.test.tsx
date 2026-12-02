import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import { DEFAULT_REACTION } from '../cloning/digestionLigationVolumes'
import { digestPart, orientRing, solveRings, type Ring, type SourcePart } from './assemble'
import { GREENGATE_SYSTEM, overhangOrder } from './overhangSystems'
import ReactionPanel, { DEFAULT_STOCK_NOTE, NO_BACKBONE_NOTE, type ReactionPanelProps } from './ReactionVolumes'
import { reactionOfAssembly } from './reactionOfAssembly'
import { reactionSettingsOf } from './reactionSettings'
import { BSAI, OH, dest, entry, filler } from './syntheticParts'

const ringOf = (parts: SourcePart[], order: ReadonlyMap<string, number>): Ring => {
  const found = solveRings(parts.map((p) => digestPart(p, BSAI)), BSAI)
  return orientRing(found.rings[0], order)
}
const parts = () => [entry('A', OH.A, filler(200, 11), OH.B, 21), entry('B', OH.B, filler(150, 12), OH.C, 22), entry('C', OH.C, filler(180, 13), OH.D, 23), dest('dest', OH.A, OH.D, 5).part]
const named = overhangOrder(GREENGATE_SYSTEM)
const settings = reactionSettingsOf('BsaI', {})!

const props = (over: Partial<ReactionPanelProps> = {}): ReactionPanelProps => ({
  reaction: reactionOfAssembly(ringOf(parts(), named), named, { backboneId: null, concOf: new Map() }, settings),
  enzymeName: 'BsaI',
  overrides: {},
  onOverrides: () => {},
  onRestoreDefaults: () => {},
  onConc: () => {},
  onBackbone: () => {},
  onSave: () => {},
  saveMessage: '',
  ...over,
})
const html = (over?: Partial<ReactionPanelProps>) => renderToStaticMarkup(<ReactionPanel {...props(over)} />)

describe('the reaction panel', () => {
  it('shows a row for every plasmid with its role, its stock, its length, its amount and the volume to pipette, then the mix, the water and the total', () => {
    const h = html()
    for (const column of ['Plasmid', 'Role', 'Stock (ng/µL)', 'Length (bp)', 'Amount (fmol)', 'Pipette (µL)']) expect(h).toContain(`>${column}</th>`)
    for (const name of ['dest', 'A', 'B', 'C']) expect(h).toMatch(new RegExp(`>${name}</td>`))
    expect(h).toContain('>Backbone</span>')
    expect(h).toContain('>Water</td>')
    expect(h).toContain('>Total</td>')
    expect(h).toContain(DEFAULT_STOCK_NOTE)
    expect(h).not.toContain('Enter the stock of')
  })

  it('names the backbone from the ring and offers "Set as backbone" on the inserts only, shown on the row under the pointer', () => {
    const h = html()
    expect((h.match(/Set as backbone/g) ?? []).length).toBe(3)
    expect(h).toContain('app-hit-add')
    expect(h).not.toContain(NO_BACKBONE_NOTE)
    expect(h).not.toContain('Detect backbone')
  })

  it('offers "Detect backbone" on the backbone that the user named, and not on one the ring named', () => {
    const chosen = reactionOfAssembly(ringOf(parts(), named), named, { backboneId: 'B', concOf: new Map() }, settings)
    expect(html({ reaction: chosen })).toContain('Detect backbone')
    expect(html()).not.toContain('Detect backbone')
  })

  it('says that the backbone is to be chosen where the ring names none, and shows the button on every insert', () => {
    const none = new Map<string, number>()
    const unnamed = reactionOfAssembly(ringOf(parts(), none), none, { backboneId: null, concOf: new Map() }, settings)
    expect(unnamed.backbone).toBeNull()
    const h = html({ reaction: unnamed })
    expect(h).toContain(NO_BACKBONE_NOTE)
    expect((h.match(/Set as backbone/g) ?? []).length).toBe(4)
    expect(h).not.toContain('app-hit-add')
  })

  it('asks for the stock of an enzyme nobody stated, shows no table, and cannot save the sheet yet', () => {
    const h = html({ reaction: null, enzymeName: 'Eco31I' })
    expect(h).toContain('Enter the stock of Eco31I to calculate the volumes:')
    expect(h).toContain('aria-label="Stock of Eco31I in U/µL"')
    expect(h).not.toContain('Pipette (µL)')
    expect(h).toMatch(/<button[^>]*disabled=""[^>]*title="Requires the stock of Eco31I\."[^>]*>Save pipetting sheet/)
  })

  it('says what a volume raised to the smallest volume carries, and by how much a reaction is too full', () => {
    const small = reactionSettingsOf('BsaI', { insertFmol: 0.5 })!
    const raised = reactionOfAssembly(ringOf(parts(), named), named, { backboneId: null, concOf: new Map() }, small)
    expect(html({ reaction: raised })).toContain('is the smallest volume pipetted; it carries')
    const full = reactionSettingsOf('BsaI', { insertFmol: 2000 })!
    const over = reactionOfAssembly(ringOf(parts(), named), named, { backboneId: null, concOf: new Map() }, full)
    expect(over.calc.overfull).toBe(true)
    expect(html({ reaction: over })).toMatch(/The plasmids and the mix are [\d,.]+ µL more than the total volume of 10\.0 µL\./)
  })

  it('writes a decimal point, never the comma of the machine, in the stock fields and in the volumes', () => {
    const h = html({ reaction: reactionOfAssembly(ringOf(parts(), named), named, { backboneId: null, concOf: new Map([['A', 37.5]]) }, settings) })
    expect(h).toContain('value="37.5"')
    expect(h).not.toMatch(/value="\d+,\d/)
    expect(DEFAULT_REACTION.stepUl).toBe(0.1)
  })

  it('puts the message of the last save beside the heading', () => {
    expect(html({ saveMessage: 'Saved: C:\\sheets\\a.xlsx' })).toContain('Saved: C:\\sheets\\a.xlsx')
  })
})
