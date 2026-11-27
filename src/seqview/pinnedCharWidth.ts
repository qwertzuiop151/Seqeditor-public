// A sequence view that keeps its OWN letter size (the Custom cloning window, 02.11.2026: the font size is fixed at 15,
// because the app-wide 7 used in the maps looks far too cramped there).
//
// The size is otherwise ONE app-wide setting (issue #134, `setCharWidth`): it is dispatched to every editor, its glyph size is a CSS variable on
// the document, and OVE writes every `updateSequenceSpacing` to localStorage["charWidth"], which is the stored app-wide value. A view with its
// own size therefore needs three things: the global setting must not move it, setting it must not overwrite the stored value, and its glyph size
// must be scoped to the view (a CSS variable on its own box). This module owns the first two and is free of the OVE store, so it can be tested.
import { CHAR_WIDTH_KEY, clampCharWidth } from './fontSize'

const pinned = new Map<string, number>()

/** Gives an editor its own letter size until the returned function is called. */
export function pinCharWidth(editorName: string, width: number): () => void {
  const w = clampCharWidth(width)
  pinned.set(editorName, w)
  return () => {
    if (pinned.get(editorName) === w) pinned.delete(editorName)
  }
}

export const pinnedCharWidthOf = (editorName: string): number | undefined => pinned.get(editorName)

/** The editors the app-wide size applies to: all but the ones that keep their own. */
export function unpinnedOf(names: Iterable<string>): string[] {
  return [...names].filter((n) => !pinned.has(n))
}

/**
 * Runs `fn` and puts the stored app-wide width back as it was. OVE persists every `updateSequenceSpacing` to localStorage, so setting a
 * view's own size would otherwise make it the next start's size everywhere.
 */
export function withStoredWidthKept<T>(fn: () => T): T {
  let before: string | null = null
  try {
    before = localStorage.getItem(CHAR_WIDTH_KEY)
  } catch {
    return fn()
  }
  try {
    return fn()
  } finally {
    try {
      if (before === null) localStorage.removeItem(CHAR_WIDTH_KEY)
      else localStorage.setItem(CHAR_WIDTH_KEY, before)
    } catch {
      /* storage not available: nothing to keep */
    }
  }
}
