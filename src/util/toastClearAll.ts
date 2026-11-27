// issue #48 — the "Clear all" button on a stack of toasts did nothing at all.
//
// ROOT CAUSE (read off the built bundle, not inferred): @teselagen/ove and @teselagen/ui each ship
// the SAME toaster module, and this app loads both — OVE itself, plus `tg_modalState` from
// @teselagen/ui in ove/store.ts. Each copy creates its OWN pair of Blueprint Toasters and then:
//
//   if (!window.toastr.info) window.toastr.info = …   // GUARDED   -> the FIRST copy to load wins
//   window.__tgClearAllToasts = () => { … }           // UNGUARDED -> the LAST copy to load wins
//
// So the toasts the user sees belong to one copy's toasters, while the injected "Clear all" button
// calls the other copy's clear() — on toasters that hold nothing. The button is correctly wired and
// is guaranteed to do nothing. `grep -c "__tgClearAllToasts=" dist/assets/index-*.js` == 2 shows
// both copies really do execute in our bundle, so the race is not hypothetical.
//
// FIX: take ownership of the handle after both copies have loaded, and dismiss the toasts through
// their OWN close buttons. That runs Blueprint's React onClick, so whichever Toaster owns a toast
// updates its own state — unlike removing the DOM nodes, which would leave the owning component
// with stale state and let dismissed toasts reappear on its next render.

/** The close (×) button Blueprint renders inside every toast: the one carrying the cross icon. */
function closeButtonOf(toast: Element): HTMLElement | undefined {
  return [...toast.querySelectorAll('button')].find((b) => b.querySelector('.bp3-icon-cross'))
}

/** Dismiss every toast currently on screen, regardless of which toaster instance owns it. */
function dismissAllToasts(): void {
  // `:not(.bp3-toast-exit)` skips the ones already animating away — clicking those does nothing
  // and would only re-trigger OVE's button bookkeeping.
  for (const toast of document.querySelectorAll('.bp3-toast:not(.bp3-toast-exit)')) {
    closeButtonOf(toast)?.click()
  }
  // OVE re-adds its injected button on dismiss; drop it now so it disappears with the stack
  // instead of lingering on the last exiting toast.
  for (const button of document.querySelectorAll('.tg-clear-all-toasts')) button.remove()
}

/**
 * Point OVE's injected "Clear all" button at an implementation that actually clears the toasts the
 * user is looking at. Call once at startup, AFTER @teselagen/ove and @teselagen/ui have been
 * imported (their module bodies assign the handle at import time; ours must be the last word).
 */
export function installToastClearAll(): void {
  window.__tgClearAllToasts = dismissAllToasts
}
