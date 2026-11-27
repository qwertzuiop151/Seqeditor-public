// BL-11 — override map for OVE's <Editor panelMap> prop.
//
// OVE merges this over its internal _panelMap (verified in index.es.js:
// `panelMap = { ..._panelMap, ...this.props.panelMap }`), so mapping the
// `circular` and `rail` panel ids to our components REPLACES OVE's Circular Map
// and Linear Map while leaving the `sequence` (Sequence Map) panel untouched.
// The tab structure (Sequence / Circular / Linear) is unchanged — it lives in
// src/editor/panels.ts; only the rendered component behind two of the tabs
// changes. Each entry uses OVE's `{ comp }` form; our components ignore OVE's
// injected panel props and self-source everything from the redux slice.
import CircularMap from './CircularMap'
import LinearMap from './LinearMap'

export const customPanelMap = {
  circular: { comp: CircularMap },
  rail: { comp: LinearMap },
}
