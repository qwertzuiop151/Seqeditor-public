// The colours our own chrome is painted in — one place instead of a hex literal per component.
//
// These are the values that were already scattered across a dozen files as inline styles
// (`#e8ecf2` alone appeared 27 times). Nothing here CHANGES a colour: each constant is the literal
// that was already in use, so adopting it is a rename, not a redesign.
//
// TWO PALETTES EXIST, and this file is deliberately only one of them.
//   · `src/index.css` defines CSS custom properties (`--app-bg: #16171d`, `--app-text: #e5e7eb`, …)
//     used by stylesheets.
//   · These constants are what the inline styles actually use (`#12151a`, `#e8ecf2`, …).
// They are CLOSE but not equal, so folding one into the other would visibly shift the app. That is a
// decision for the author, not a cleanup an agent should make on its way past — the point of this
// file is to make the divergence visible in one place instead of spread over twelve.
//
// NOT in here: the colours that mean something biologically — forward/reverse primer green and red,
// CDS blue — which live in `src/editor/appearance.ts` and are stamped into the DATA, not the chrome.
// A palette that mixes "what the window looks like" with "what a feature is" invites someone to
// restyle the app and change what a green arrow means.

/** Window and panel backgrounds. */
export const CHROME_BG = '#12151a'
/** Sunken surfaces: inputs, code blocks, the darker half of a split. */
export const CHROME_INPUT_BG = '#0e1116'
/** Primary text on the above. */
export const CHROME_TEXT = '#e8ecf2'
/** Secondary text — labels, counts, units. */
export const CHROME_MUTED = '#9fb2c8'
/** Hairline separators. Alpha on purpose: it works over both backgrounds. */
export const CHROME_BORDER = 'rgba(255,255,255,0.08)'

/**
 * GOLD = the user's own data comes IN here (UI prototype G1, 28.11.2026, the user's prototype item, not yet a rule): add a folder, reads,
 * an oligo table, a file. One look, drawn by `DataLinkButton` (src/ui/DataLinkButton.tsx) through the class `app-data-link`; the CSS in
 * src/index.css carries the same values (guarded by src/buttonLook.test.ts). Blue (#61, the one next required step) always wins over gold.
 */
export const DATA_LINK_GOLD = '#c9952c'
export const DATA_LINK_GOLD_HOVER = '#d6a440'
export const DATA_LINK_GOLD_ACTIVE = '#a87a1f'
export const DATA_LINK_TEXT = '#1f1606'
