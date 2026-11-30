// The setting "Annotate blocks" of the Designer is remembered like the other settings of the app (requirement of 29.11.2026: the state of the switch goes to local storage): the setting chosen last in any
// Designer window is the one a new design starts with, in this session and the next. A design opened from a file keeps the setting of its file (the file is what it says, as for every other value of
// a saved design); the remembered setting changes only when the setting of a window changes (a click on the button, and undo or redo of it), never by opening a file. How such a setting is read,
// written and followed is defined once for the three windows that have one (ui/rememberedAnnotateSetting.ts).
import { readRememberedAnnotateSetting, writeRememberedAnnotateSetting } from '../ui/rememberedAnnotateSetting'
import { createEmptyDesign } from './designModel'
import type { Design } from './designTypes'

export const ANNOTATE_BLOCKS_KEY = 'seqeditor.designer.annotateBlocks.v1'

/** The setting a new design starts with: the one chosen last, on where none was chosen yet (or the stored value is none of the two). */
export const rememberedAnnotateBlocks = (): boolean => readRememberedAnnotateSetting(ANNOTATE_BLOCKS_KEY)

/** Remember the setting for the designs that are made next. */
export const rememberAnnotateBlocks = (on: boolean): void => writeRememberedAnnotateSetting(ANNOTATE_BLOCKS_KEY, on)

/** A new design (one untouched block) with the setting the app remembers: the one place a new design is made (#57). */
export const createNewDesign = (title?: string): Design => createEmptyDesign(title, rememberedAnnotateBlocks())
