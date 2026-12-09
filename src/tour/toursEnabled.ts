// Tours start by themselves only in the real app. The Electron main process answers (`seqEditorNative.toursEnabled`, preload.cjs): it says NO under a
// remote-debugging port, where every review harness and gate of this repository runs (a tour is a modal layer and would stop every one of them at its first
// click), unless the run asks for tours (`SEQEDITOR_TOURS=on`, set by the tour's own gate). Anywhere else, a unit test or a plain browser, there is no
// native bridge and so no tour.

export function toursEnabled(): boolean {
  const bridge = typeof window === 'undefined' ? undefined : (window as unknown as { seqEditorNative?: { toursEnabled?: () => boolean } }).seqEditorNative
  try {
    return bridge?.toursEnabled?.() === true
  } catch {
    return false
  }
}

/** The event the Help window sends: clear what was seen and show the welcome tour now (the module tours then come again at each module's next opening). */
export const TOUR_RESTART_EVENT = 'seqeditor:restart-tours'
