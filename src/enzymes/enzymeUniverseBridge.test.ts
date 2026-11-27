// issue #119 — the bridge that fills OVE's OWN enzyme table from the one universe.
//
// Measured facts this pins (2026-08-27): the OVE bundle inlines @teselagen/sequence-utils rather
// than importing it, so its `defaultEnzymesByName` is a SECOND object holding the same data cut to a
// different subset — 267 hard-coded names against our 353 (those 267 plus the lab's FastDigest kit).
// The paths inside the bundle that read it without merging `additionalEnzymes` therefore could not
// see the 86, and LguI — the enzyme from the report — is one of them.
import { describe, it, expect, beforeEach } from 'vitest'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { installLocalStorageMock } from './localStorageMock'
import { syncOveEnzymeUniverse, resetEnzymeUniverseBridgeForTests } from './enzymeUniverseBridge'
import { getAllEnzymesByName } from './enzymeData'
import type { Enzyme } from './enzymeTypes'

/** A stand-in for the bundle's table: OVE's own object, which the patch exposes. */
function fakeOveTable(): Record<string, Enzyme> {
  const ecori = { name: 'EcoRI', site: 'gaattc', forwardRegex: 'gaattc', reverseRegex: 'gaattc', topSnipOffset: 1, bottomSnipOffset: 5 } as unknown as Enzyme
  return { ecori }
}

// The tests run in vitest's `node` environment, where there is no `window` — the one the bridge and
// the patched bundle both address. In a browser `window` IS `globalThis`, so pointing it at itself
// is the faithful stand-in rather than a mock of behaviour.
beforeEach(() => {
  ;(globalThis as unknown as { window: unknown }).window = globalThis
  installLocalStorageMock()
  resetEnzymeUniverseBridgeForTests()
  delete (globalThis as { __seqEditorOveDefaultEnzymes?: unknown }).__seqEditorOveDefaultEnzymes
})

describe('enzymeUniverseBridge', () => {
  it('does nothing, and says so, when the bundle is unpatched', () => {
    expect(syncOveEnzymeUniverse()).toBe(false)
  })

  it('fills OVE\'s table with the whole universe', () => {
    const table = fakeOveTable()
    ;(globalThis as unknown as { __seqEditorOveDefaultEnzymes: unknown }).__seqEditorOveDefaultEnzymes = table
    expect(syncOveEnzymeUniverse()).toBe(true)
    expect(Object.keys(table).length).toBe(Object.keys(getAllEnzymesByName()).length)
    // The enzyme from the report, and four more kit entries OVE does not ship.
    for (const n of ['lgui', 'agei', 'acc65i', 'esp3i', 'hpaii']) {
      expect(table[n], `${n} must reach OVE's own table`).toBeTruthy()
      expect(table[n].name, `${n} must carry the lab's spelling`).toBeTruthy()
    }
    expect(table['lgui'].site).toBe('gctcttc')
  })

  it('MUTATES the same object rather than replacing it', () => {
    // Load-bearing: OVE takes this table through createSelector(() => defaultEnzymesByName, …),
    // which compares by identity. A fresh object would not be seen — and worse, the module-level
    // binding inside the bundle would still point at the old one.
    const table = fakeOveTable()
    ;(globalThis as unknown as { __seqEditorOveDefaultEnzymes: unknown }).__seqEditorOveDefaultEnzymes = table
    syncOveEnzymeUniverse()
    expect((globalThis as unknown as { __seqEditorOveDefaultEnzymes: unknown }).__seqEditorOveDefaultEnzymes).toBe(table)
  })

  it('lets a user-built enzyme override, and RESTORES the stock one when it is deleted', () => {
    // Accumulating would be the easy mistake: the table could then only grow, so a deleted custom
    // enzyme would outlive its own deletion and keep overriding the real definition.
    const table = fakeOveTable()
    ;(globalThis as unknown as { __seqEditorOveDefaultEnzymes: unknown }).__seqEditorOveDefaultEnzymes = table
    const mine = { name: 'EcoRI', site: 'gaattc', forwardRegex: 'gaattc', reverseRegex: 'gaattc', topSnipOffset: 1, bottomSnipOffset: 5, color: '#ff0000' }
    localStorage.setItem('customEnzymes', JSON.stringify({ ecori: mine }))
    syncOveEnzymeUniverse()
    expect(table['ecori'].color).toBe('#ff0000')

    localStorage.setItem('customEnzymes', JSON.stringify({}))
    syncOveEnzymeUniverse()
    expect(table['ecori'].color).toBeUndefined()
    expect(table['ecori'].site).toBe('gaattc')
  })

  it('drops a custom enzyme that no stock definition stands behind', () => {
    const table = fakeOveTable()
    ;(globalThis as unknown as { __seqEditorOveDefaultEnzymes: unknown }).__seqEditorOveDefaultEnzymes = table
    const mine = { name: 'MyEnz', site: 'acgtacgt', forwardRegex: 'acgtacgt', reverseRegex: 'acgtacgt', topSnipOffset: 2, bottomSnipOffset: 6 }
    localStorage.setItem('customEnzymes', JSON.stringify({ myenz: mine }))
    syncOveEnzymeUniverse()
    expect(table['myenz']).toBeTruthy()

    localStorage.setItem('customEnzymes', JSON.stringify({}))
    syncOveEnzymeUniverse()
    expect(table['myenz']).toBeUndefined()
  })

  it('the OVE fork exposes the table, and imports nothing from src/', () => {
    // Same rule as the enzyme-note bridge: everything decided in TypeScript, the bundle only hands
    // the object over. A patch that reached into src/ would be a maintenance trap.
    const patch = readFileSync(resolve(__dirname, '..', '..', 'vendor', 'ove', 'index.es.js'), 'utf8')
    expect(patch).toMatch(/window\.__seqEditorOveDefaultEnzymes = defaultEnzymesByName/)
    expect(patch).not.toMatch(/from ["']\.\.\/\.\.\/src/)
  })
})
