// The "the enzyme universe changed" signal, on its own, importing nothing.
//
// It used to live in `enzymeFilterController`, which reaches OVE's store — and that module graph
// drags `@teselagen/ove/ove.css` into the node test environment, which cannot parse CSS. So every
// consumer of a one-line string constant became untestable headlessly (the same trap that forced
// `annotatePrimersDedupe` and the `barItemSearch` guard into their own modules).
//
// `enzymeFilterController` re-exports it, so nothing that already imports it from there changes.

/**
 * Dispatched on `window` after the custom-enzyme / enzyme-group stores are written.
 *
 * Two listeners, and they are different in kind: `useEnzymeUniverse` re-passes OVE's
 * `additionalEnzymes` prop with a fresh reference (reactivity — OVE memoizes on that identity), and
 * `enzymeUniverseBridge` refills OVE's own internal table in place (coverage). Both are needed;
 * neither replaces the other.
 */
export const ENZYMES_CHANGED_EVENT = 'seqeditor:enzymes-changed'

/**
 * Dispatched on `window` to open "Enzymes cutting here" for the FOCUSED sequence window (issue #118:
 * "IT SHOULD BECOME ITS OWN MODULE!!!!!!").
 *
 * It was reachable only by right-clicking a selection, so it was absent from the module menu, could
 * not be pinned, and did not come up in the module search (issue #79) — a tool only findable by
 * someone who already knew it was there.
 *
 * An EVENT rather than a callback because the dialog is hosted per window in `DocPane`, where the
 * editor context and the selection already are; each pane listens and only the focused one reacts,
 * the same shape `OPEN_FIND_EVENT` uses. Passing a range down from the top bar would mean a second
 * place deciding what "here" means.
 */
export const OPEN_ENZYMES_HERE_EVENT = 'seqeditor:open-enzymes-here'

/**
 * Dispatched on `window` to open the Enzymes dialog for the FOCUSED sequence window (UI prototype F2, 28.11.2026): a window that
 * shows no cut sites says so in its tab row and offers "Choose enzymes…". The dialog is the Workspace's, so the pane rings this bell
 * instead of holding a second dialog.
 */
export const OPEN_ENZYMES_EVENT = 'seqeditor:open-enzymes'
