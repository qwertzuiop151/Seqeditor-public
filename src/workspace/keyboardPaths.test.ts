// The help window may only name keys that work — and must not name one that was taken away.
//
// Both directions have already gone wrong here, in opposite ways, which is why this exists:
//   - the bar's Redo button advertised "Ctrl+Y" while nothing bound it (OVE binds `mod+shift+z`);
//   - Ctrl+E stayed bound to a command removed from the menu for losing annotations.
// A written-down list that nobody checks is how both survive.
import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { KEYBOARD_PATHS, allKeyboardPaths } from './keyboardPaths'
import { REMOVED_HOTKEYS, isRemovedHotkey } from '../editor/removedHotkeys'

const SRC = resolve(__dirname, '..')

describe('the keyboard list', () => {
  it('names a removed shortcut only where the key was RECLAIMED for something else', () => {
    const listed = allKeyboardPaths().map((p) => p.keys.toLowerCase())
    for (const removed of REMOVED_HOTKEYS) {
      const advertised = listed.some((k) => k.includes(removed.keys.toLowerCase()))
      if (removed.reclaimedBy) {
        // It must be advertised, or the app has taken a key and told nobody.
        expect(advertised, `${removed.keys} now opens ${removed.reclaimedBy} and must say so`).toBe(true)
      } else {
        expect(advertised, `${removed.keys} is dead (${removed.reason}) and must not be advertised`).toBe(false)
      }
    }
  })

  it('carries the keys the app implements itself', () => {
    const listed = allKeyboardPaths().map((p) => p.keys)
    // Ours, each with a handler in Workspace or DocPane. Ctrl+Y is in here because the label
    // existed before the binding did.
    for (const key of ['Ctrl+N', 'Ctrl+F', 'Ctrl+A', 'Ctrl+Shift+P', 'F1']) {
      expect(listed.some((k) => k.split(/\s+or\s+/).includes(key)), `${key} is missing from the help window`).toBe(true)
    }
    expect(listed.some((k) => k.includes('Ctrl+Y'))).toBe(true)
  })

  it('says what each key does without naming an implementation or addressing the reader', () => {
    for (const p of allKeyboardPaths()) {
      expect(p.what.length, `${p.keys} needs a description`).toBeGreaterThan(3)
      expect(p.what.toLowerCase()).not.toMatch(/\b(you|your)\b/)
    }
  })

  it('has no duplicate key anywhere in the list', () => {
    const keys = allKeyboardPaths().map((p) => p.keys)
    expect(new Set(keys).size).toBe(keys.length)
    expect(KEYBOARD_PATHS.length).toBeGreaterThanOrEqual(3)
  })
})

describe('the removed shortcuts stay dead', () => {
  const chord = (key: string, mods: Partial<Record<'ctrlKey' | 'shiftKey' | 'altKey', boolean>> = {}) => ({
    key,
    ctrlKey: true,
    ...mods,
  })

  it('swallows exactly the three that were taken out', () => {
    expect(isRemovedHotkey(chord('e'))).toBe(true)
    expect(isRemovedHotkey(chord('E'))).toBe(true) // Shift is not held; the browser may still capitalise
    expect(isRemovedHotkey(chord('P', { shiftKey: true }))).toBe(true)
    expect(isRemovedHotkey(chord('D', { shiftKey: true }))).toBe(true)
  })

  it('leaves the live ones alone', () => {
    // The ones that MUST keep working — swallowing any of these would be a worse bug than the one
    // this guards against, because it would be silent too.
    for (const k of ['a', 'c', 'f', 'g', 'i', 'k', 'l', 's', 'v', 'x', 'z', 'n', 'y']) {
      expect(isRemovedHotkey(chord(k)), `Ctrl+${k} must still reach the editor`).toBe(false)
    }
    expect(isRemovedHotkey(chord('z', { shiftKey: true })), 'Ctrl+Shift+Z is redo').toBe(false)
    expect(isRemovedHotkey(chord('s', { shiftKey: true })), 'Ctrl+Shift+S is Save As').toBe(false)
    // A bare key is not a chord, and Alt belongs to OVE's font toggles (ctrl+option+±).
    expect(isRemovedHotkey({ key: 'e' })).toBe(false)
    expect(isRemovedHotkey(chord('e', { altKey: true }))).toBe(false)
  })

  it('every removed shortcut states why it is dead', () => {
    expect(REMOVED_HOTKEYS.length).toBe(3)
    for (const r of REMOVED_HOTKEYS) {
      expect(r.reason.length, `${r.keys} needs a reason`).toBeGreaterThan(20)
      expect(r.cmd.length).toBeGreaterThan(3)
    }
  })
})

// The swallow is only real if Workspace actually calls it — a predicate nobody consults is a
// comment. Checked on the source for the reason every sweep here is: importing Workspace drags
// @teselagen/ove/ove.css into the node environment.
describe('the swallow is wired up', () => {
  it('Workspace consults isRemovedHotkey in a capture-phase listener', () => {
    const src = readFileSync(join(SRC, 'workspace/Workspace.tsx'), 'utf8')
    expect(src).toContain('isRemovedHotkey')
    expect(src).toMatch(/addEventListener\('keydown', onKey, true\)/)
    expect(src).toContain('stopImmediatePropagation')
  })
})
