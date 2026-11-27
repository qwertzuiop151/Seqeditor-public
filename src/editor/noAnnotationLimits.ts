// issue #147 — OVE's Sequence Map shows at most 50 features / parts / primers and 100 cut sites,
// and drops the rest by length without a word on screen (`pareDownAnnotations`, `useAnnotationLimits`).
// The only place to raise the limit is OVE's View menu, which this app does not show (#28). On the
// tobacco plastid genome (NC_001879.2, 368 features, 79 BglII sites) that hid most of the map.
// 2026-10-14: "There should be no limit. If a map has 80 million features, then it has 80
// million features."
//
// OVE reads `maxAnnotationsToDisplay[type] || 50` for every annotation layer it draws, so a key it
// asks for and we did not list would fall back to 50. A Proxy answers Infinity for EVERY key,
// including ones a later OVE version adds; `count > Infinity` is never true, so nothing is pared.
// Module-level and frozen in identity: OVE compares props, and a new object per render would
// re-render the editor.
export const NO_ANNOTATION_LIMITS: Record<string, number> = new Proxy({} as Record<string, number>, {
  get: () => Infinity,
})
