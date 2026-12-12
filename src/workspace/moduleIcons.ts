// Single icon catalogue for every module — shared by the toolbar, Tools menu, start screen tiles
// and open window tabs so a module carries the exact same symbol everywhere.
//
// Custom 16x16 monochrome SVG masks live in `src/index.css` under `.app-icon-*` (avoiding the
// `bp3-icon-` prefix whose icon-font rules would otherwise apply). Blueprint icons use `bp3-icon-*`.
// Pure data: no React, no OVE, so node tests can import it directly.

/** Icon class per BarItem id (`moduleCatalog.ts`). */
export const MODULE_ICON_CLASS: Record<string, string> = {
  // Find
  'tool:library-search': 'app-icon-search-library',
  'annotate-primers': 'app-icon-annotate-primers',
  find: 'bp3-icon-search',
  'open-construct': 'app-icon-open-construct',
  'enzymes-here': 'bp3-icon-cut',
  blast: 'bp3-icon-globe-network',
  // Digest and PCR
  'tool:digest': 'app-icon-digest',
  'tool:pcr': 'app-icon-pcr',
  // Design
  'tool:silent-mutations': 'app-icon-silent-mutations',
  'tool:codon-optimize': 'app-icon-codon-optimize',
  'tool:random-sequence': 'bp3-icon-random',
  'tool:golden-gate': 'app-icon-modular-cloning',
  'tool:custom-cloning': 'app-icon-custom-cloning',
  design: 'bp3-icon-layout-grid',
  // Verify
  'tool:align-reads': 'app-icon-align-reads',
  // View
  'tool:linear-map': 'app-icon-slide-map',
  'tool:gc-profile': 'app-icon-gc-profile',
  'tool:local-structure': 'app-icon-local-structure',
  'tool:rna-folding': 'app-icon-rna-folding',
  enzymes: 'bp3-icon-cut',
  'display-options': 'bp3-icon-cog',
}

/** Icon class for a bar/menu/start-screen module id. */
export function moduleIconOf(id: string): string {
  return MODULE_ICON_CLASS[id] ?? 'bp3-icon-document'
}

/** Icon class for an open window tab (`DocKind`): construct, design, or a tool result window whose `ToolDef.id` is passed in. */
export function docKindIconClass(kind: string, toolId?: string): string {
  if (kind === 'sequence') return 'bp3-icon-document'
  if (kind === 'design') return moduleIconOf('design')
  if (toolId) return moduleIconOf(`tool:${toolId}`)
  return 'bp3-icon-document'
}
