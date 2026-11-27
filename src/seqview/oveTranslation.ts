// BL-17 + BL-20 — imperative wiring onto OVE's redux store.
//
// This module dispatches OVE's OWN action creators (exported as `actions` from
// @teselagen/ove) so behaviour is identical to OVE's native View menu:
//   - frame translations  -> frameTranslationToggleOn/Off (keys "1".."-3")
//   - master render gate   -> annotationVisibilityShow/Hide("translations")
//   - CDS auto-translation -> annotationVisibilityHide("cdsFeatureTranslations")
//   - ORF-only track        -> annotationVisibility {orfs, orfTranslations}
//   - row-view font size    -> updateSequenceSpacing (persists to localStorage)
//
// It imports the store, so it is NOT unit-tested directly (same reason
// the store is lazy-loaded there too): the pure logic lives in
// translationFrames.ts / fontSize.ts and is tested there.
//
// Translation toggles are dispatched by RUNTIME-BUILT action names (frame keys etc.), so
// they go through the OVE dock's generic `dispatchOve` (src/ove/actions.ts) rather than the
// typed facade. `fire` is a thin local alias kept for readability at the many call sites.
import { EDITOR_NAME } from '../editor/constants'
import { dispatchOve } from '../ove/actions'
import { getEditorNames, getSlice } from '../ove/selectors'
import { ALL_FRAMES, type OveFrameKey } from './translationFrames'
import { clampCharWidth, letterFontSize, sequenceRowHeight } from './fontSize'
import { measureGlyphAdvance, remeasureWhenFontsReady } from './glyphMetrics'
import { pinnedCharWidthOf, unpinnedOf, withStoredWidthKept } from './pinnedCharWidth'

const fire = dispatchOve

// The whole translation track is gated by annotationVisibility.translations —
// nothing renders unless it is on, so enable it before showing any AA.
function showTranslationsGate(editorName: string): void {
  fire('annotationVisibilityShow', 'translations', editorName)
}

// --- BL-17: reading-frame whole-sequence translations -----------------------

export function setFrameTranslation(key: OveFrameKey, on: boolean, editorName: string = EDITOR_NAME): void {
  if (on) {
    showTranslationsGate(editorName)
    fire('frameTranslationToggleOn', key, editorName)
  } else {
    fire('frameTranslationToggleOff', key, editorName)
  }
}

export function setFramesBulk(keys: readonly OveFrameKey[], on: boolean, editorName: string = EDITOR_NAME): void {
  if (on) showTranslationsGate(editorName)
  keys.forEach((k) => fire(on ? 'frameTranslationToggleOn' : 'frameTranslationToggleOff', k, editorName))
}

// ORF-only = "show just the real proteins": OVE's ORF track + ORF translations.
// Independent of the whole-sequence frame track above (they can coexist).
export function setOrfOnly(on: boolean, editorName: string = EDITOR_NAME): void {
  if (on) {
    showTranslationsGate(editorName)
    fire('annotationVisibilityShow', 'orfs', editorName)
    fire('annotationVisibilityShow', 'orfTranslations', editorName)
  } else {
    fire('annotationVisibilityHide', 'orfTranslations', editorName)
    fire('annotationVisibilityHide', 'orfs', editorName)
  }
}

// BL-17 DEFAULT = NO translations anywhere. Turn the master gate OFF, disable
// OVE's automatic CDS-feature translation and the ORF translations, and clear
// every reading frame. Called once at init AND on every sequence load so each
// opened construct starts with no amino acids until the author asks.
export function resetTranslationsToDefault(editorName: string = EDITOR_NAME): void {
  fire('annotationVisibilityHide', 'cdsFeatureTranslations', editorName)
  fire('annotationVisibilityHide', 'orfTranslations', editorName)
  fire('annotationVisibilityHide', 'orfs', editorName)
  fire('annotationVisibilityHide', 'translations', editorName)
  ALL_FRAMES.forEach((k) => fire('frameTranslationToggleOff', k, editorName))
}

// --- BL-20: row-view base font size ----------------------------------------

// issue #21: OVE's `charWidth` only sets the base CELL WIDTH (horizontal spacing), not the glyph
// font size -- so raising it spread the letters apart without making them bigger. The size the
// letters get for a given cell width is decided in fontSize.ts (`letterFontSize`); this mirrors it
// into a CSS custom property that the `.veRowView text.ve-monospace-font` rule reads.
//
// It also publishes the row height that font needs. OVE's base row is a fixed 15 px band, and both
// its renderer and its ReactList height ESTIMATOR read `rowHeights.sequence.height` -- so the patch
// turns that constant into a getter over this one global, and the drawn row and the arithmetic
// model cannot drift apart the way they did when the spacer was changed by hand (see the
// SEQEDITOR PATCH note beside `rowHeights` and src/seqview/rowSpacerHeight.test.ts).
export const SEQUENCE_ROW_HEIGHT_GLOBAL = '__seqEditorSequenceRowHeight'

// issue #120 — the glyph advance OVE draws the base letters with, MEASURED in this document (see
// glyphMetrics.ts: the nominal ratio is 0.5498 and the packaged app draws at 0.60223, so a
// computed advance left a residual drift that survived the first fix). Published as a FUNCTION of the
// cell width, not as a number, and that is the point: OVE reads it inside its own render with the
// `charWidth` it is drawing at that moment, so the two can never be a step apart (a scalar would be
// wrong for exactly one frame after every size change, and wrong permanently in a second editor
// rendered before the publish). Absent -> OVE keeps its own hard-coded 8.
export const GLYPH_ADVANCE_GLOBAL = '__seqEditorGlyphAdvance'

export function applyCharWidthCssVar(cw: number): void {
  const width = clampCharWidth(cw)
  if (typeof document !== 'undefined') {
    document.documentElement.style.setProperty('--seq-char-width', String(width))
    document.documentElement.style.setProperty('--seq-char-font', String(letterFontSize(width)))
    // the height of the band of a sequence row: the letters sit at 3/4 of it, so a view that draws on the letters (the cut line) needs it
    document.documentElement.style.setProperty('--seq-row-band', String(sequenceRowHeight(width)))
  }
  if (typeof window !== 'undefined') {
    ;(window as unknown as Record<string, number>)[SEQUENCE_ROW_HEIGHT_GLOBAL] = sequenceRowHeight(width)
    ;(window as unknown as Record<string, (cw: number) => number>)[GLYPH_ADVANCE_GLOBAL] = (cw) =>
      measureGlyphAdvance(letterFontSize(clampCharWidth(cw)))
    remeasureWhenFontsReady()
  }
}

/**
 * The sequence letter size — ONE app-wide setting, applied to every open editor (issue #134:
 * "size of buchstaben should be global, not per map").
 *
 * It was already global in two of its three parts and nobody could see it: the value persists to
 * localStorage under OVE's own "charWidth" key, and `applyCharWidthCssVar` publishes the GLYPH size
 * to `document.documentElement`. Only the CELL WIDTH was dispatched to one editor — so pressing +
 * in one window changed the letters everywhere while the cells they sit in grew in one window only,
 * and the other windows drew bigger letters in unchanged cells. Splitting one quantity across two
 * scopes is what made it look like a per-map setting that half-leaked.
 *
 * `editorName` is still taken, and still matters: an editor that has just been created has no slice
 * yet (`afterLoad` seeds a new window before OVE has registered it), so it would not be in the list.
 */
export function setCharWidth(n: number, editorName: string = EDITOR_NAME): void {
  const cw = clampCharWidth(n)
  const targets = new Set(getEditorNames())
  targets.add(editorName)
  // a view with its own size (Custom cloning) is not moved by the app-wide one
  for (const name of unpinnedOf(targets)) fire('updateSequenceSpacing', cw, name)
  applyCharWidthCssVar(cw)
}

/**
 * The letter size of a view that keeps its own (see pinnedCharWidth.ts): the cell width goes to that editor only, and the app-wide value OVE
 * persists with every such dispatch is put back. Its glyph size is scoped by the view itself (a CSS variable on its box).
 */
export function applyPinnedCharWidth(editorName: string): void {
  const width = pinnedCharWidthOf(editorName)
  if (width === undefined) return
  withStoredWidthKept(() => fire('updateSequenceSpacing', width, editorName))
}

// --- amino-acid numbering (2026-09-27) --------------------------------
// OVE numbers every fifth residue of a translation row when annotationVisibility.aminoAcidNumbers
// is on. Its only switch lived in the View menu, and that menu bar is off (#28), so the numbering
// had no way in. It is offered on the translation row's own right-click (DocPane).


export function aminoAcidNumbersShown(editorName: string = EDITOR_NAME): boolean {
  const slice = getSlice(editorName) as { annotationVisibility?: { aminoAcidNumbers?: boolean } } | undefined
  return !!slice?.annotationVisibility?.aminoAcidNumbers
}

export function setAminoAcidNumbers(on: boolean, editorName: string = EDITOR_NAME): void {
  fire(on ? 'annotationVisibilityShow' : 'annotationVisibilityHide', 'aminoAcidNumbers', editorName)
}
