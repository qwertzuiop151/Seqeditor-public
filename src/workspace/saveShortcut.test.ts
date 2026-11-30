// Designer review 29.11.2026, B1: Ctrl+S and Ctrl+Shift+S did nothing in a design window, although the help window lists them.
import { describe, expect, it } from 'vitest'
import fs from 'node:fs'
import path from 'node:path'
import { saveShortcutFor } from './saveShortcut'

const ev = (key: string, mods: Partial<{ ctrlKey: boolean; metaKey: boolean; altKey: boolean; shiftKey: boolean }> = {}) => ({
  key,
  ctrlKey: false,
  metaKey: false,
  altKey: false,
  shiftKey: false,
  ...mods,
})

describe('the save keys of a window whose keys OVE does not own', () => {
  it('Ctrl+S saves and Ctrl+Shift+S saves as in a design window (Shift turns the key into "S")', () => {
    expect(saveShortcutFor(ev('s', { ctrlKey: true }), 'design')).toBe('save')
    expect(saveShortcutFor(ev('S', { ctrlKey: true, shiftKey: true }), 'design')).toBe('saveAs')
    expect(saveShortcutFor(ev('s', { metaKey: true }), 'design')).toBe('save')
  })
  it('a sequence window keeps its Ctrl+S with OVE, so the save is not run twice', () => {
    expect(saveShortcutFor(ev('s', { ctrlKey: true }), 'sequence')).toBeNull()
  })
  it('nothing without Ctrl, with Alt, for another key, or with no window', () => {
    expect(saveShortcutFor(ev('s'), 'design')).toBeNull()
    expect(saveShortcutFor(ev('s', { ctrlKey: true, altKey: true }), 'design')).toBeNull()
    expect(saveShortcutFor(ev('d', { ctrlKey: true }), 'design')).toBeNull()
    expect(saveShortcutFor(ev('s', { ctrlKey: true }), null)).toBeNull()
  })
  it('the workspace answers the key in its capture listener through the same doSave / doSaveAs as the top bar', () => {
    const src = fs.readFileSync(path.join(__dirname, 'Workspace.tsx'), 'utf8')
    expect(src).toMatch(/if \(saveKeyRef\.current\(e\)\) \{\s*e\.preventDefault\(\)\s*e\.stopImmediatePropagation\(\)/)
    expect(src).toMatch(/const which = saveShortcutFor\(e, focusedKind\)[\s\S]{0,80}if \(which === 'saveAs'\) doSaveAs\(\)\s*else doSave\(\)/)
    // the listener runs in the capture phase, before any handler inside the window
    expect(src).toContain("window.addEventListener('keydown', onKey, true)")
  })
})
