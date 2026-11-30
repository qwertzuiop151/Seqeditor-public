// The setting "Annotate parts" of the Golden Gate window is remembered like the other settings of the app (29.11.2026, after the same wish for the Designer: the state of the switch goes to local
// storage): the setting chosen last in any Golden Gate window is the one a new window opens with, in this session and the next. A window opened from a file has the setting of its file; the remembered
// setting changes only when the setting of a window changes (the button), never by opening a file. How such a setting is read, written and followed is defined once (ui/rememberedAnnotateSetting.ts).
import { readRememberedAnnotateSetting } from '../../ui/rememberedAnnotateSetting'

export const GOLDEN_GATE_ANNOTATE_KEY = 'seqeditor.goldengate.annotateParts.v1'

/** The setting a Golden Gate window opens with: the one of its file where it was opened from one (`fromFile`), else the one chosen last, on where none was chosen yet. */
export const openingAnnotateParts = (fromFile: boolean | undefined): boolean => fromFile ?? readRememberedAnnotateSetting(GOLDEN_GATE_ANNOTATE_KEY)
