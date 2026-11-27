// BL-11 — shared tuning constants for the custom map interactions.

// Continuous-zoom sensitivity: pxPerBp *= exp(-deltaY * ZOOM_K). Small K = fine,
// smooth steps (BL-11: "smooth, continuous zoom with fine steps").
export const ZOOM_K = 0.0016

// Upper zoom bound for the linear map (pixels per base); ~base-level detail.
export const LINEAR_MAX_PX_PER_BP = 24

// Circular radius zoom bounds (multiplier over the fit-to-viewport radius) and
// sensitivity. Radius grows gradually so the plasmid "grows" as you zoom in.
export const CIRC_ZOOM_MIN = 1
export const CIRC_ZOOM_MAX = 12
export const CIRC_ZOOM_K = 0.0016

// Rotation sensitivity for the circular map (radians per wheel px). Capped per
// event to at most one visible-span step so no arc is ever skipped.
export const ROTATE_K = 0.004
