// The track switches of the display options (Show: Features, Primers, ...). Found on 2026-11-19 in the built app while the three
// view controls were moved behind the gear: a track that was switched off went off on the map and KEPT ITS TICK. The list
// subscribed to OVE's visibility object and compared old with new key by key; OVE changes the old object in place before it
// hands out a new one, so the two always compared equal and the list was never drawn again. An old fault of the View list
// (the same subscription since the hook was introduced), not of the gear.
import { describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'
import { shallowEqual } from 'react-redux'
import { VIEW_TOGGLES, trackSignature } from './viewTracks'

describe('the state of the tracks is read as a string', () => {
  it('one character per track, in the order of the list', () => {
    // No switch for Parts (2026-11-22, inverted from the list that held it): the app does not work with Parts.
    expect(VIEW_TOGGLES.map((t) => t.key)).toEqual(['features', 'primers', 'cutsites', 'orfs', 'dnaColors', 'axis', 'axisNumbers'])
    expect(VIEW_TOGGLES.map((t) => t.key)).not.toContain('parts')
    expect(trackSignature({ features: true, primers: true, cutsites: true, orfs: false, parts: true, dnaColors: false, axis: true, axisNumbers: true })).toBe('1110011')
    expect(trackSignature(undefined)).toBe('0000000')
    expect(trackSignature({})).toBe('0000000')
  })

  it('sees a change that an object comparison cannot see when the old object was changed in place', () => {
    // What OVE does on a switch, reduced to its effect: the previous object is changed, and a new object with the same content is returned.
    const previous: Record<string, unknown> = { features: true, primers: true }
    const before = trackSignature(previous)
    previous.features = false // changed in place ...
    const next = { ...previous } // ... and a new object handed out
    expect(shallowEqual(previous, next)).toBe(true) // the old subscription: "nothing changed", the list is not drawn again
    expect(trackSignature(next)).not.toBe(before) // the string taken before the change still differs
  })

  it('the list subscribes to the string and to no object of the editor', () => {
    const list = readFileSync(new URL('./ViewMenu.tsx', import.meta.url), 'utf8')
    expect(list).toMatch(/useOveSelector\(\(root\) => trackSignature\(/)
    expect(list).toMatch(/checked=\{shown\[i\] === '1'\}/)
    expect(list).not.toMatch(/shallowEqual/)
    // and the comparator is not offered by the subscription helper any more
    expect(readFileSync(new URL('../ove/useOveSelector.ts', import.meta.url), 'utf8')).not.toMatch(/export \{ shallowEqual \}/)
  })
})
