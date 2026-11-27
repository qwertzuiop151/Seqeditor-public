// Issue #120 — HOW WIDE IS A BASE LETTER, REALLY? Measured in the running document, never assumed.
//
// The first attempt at this computed the advance as `GLYPH_ADVANCE_RATIO * fontSize` with the 0.5498
// recorded in fontSize.ts. In the packaged app the row view draws at **0.60223 em** — measured on
// the real <text> node in the exe (dev/harness/glyph-grid-in-packaged-build.cjs). The constant had
// been measured in a different context, and "Menlo, Monaco, monospace" resolves to neither Menlo nor
// Monaco on Windows: what it falls back to is decided by the browser, the bundle's own CSS, and the
// machine. So the residual drift survived a fix whose arithmetic was exactly right — 0.78 px across
// one row, which is what got reported a second time.
//
// A font-family string is not a font. The only reliable source for a glyph's advance is the engine
// that will draw it, so this asks it: one hidden <text> carrying the SAME class the row view uses
// (`ve-monospace-font`), so every rule that applies to the real letters applies to the measurement
// too. Cached per font size — it is stable for a given face and size, and OVE asks on every render.
//
// The nominal ratio stays as the fallback for a non-DOM context (unit tests, node scripts); it is
// never what the drawn app uses.
import { GLYPH_ADVANCE_RATIO } from './fontSize'

const SVG_NS = 'http://www.w3.org/2000/svg'
/** 100 characters, the same chunk length OVE renders, so rounding behaves as it does in the row. */
const SAMPLE = 'ACGT'.repeat(25)

const cache = new Map<number, number>()

/** Drop every cached measurement — used when the available fonts change under us. */
export function clearGlyphAdvanceCache(): void {
  cache.clear()
}

/** The advance (px) of one base letter at `fontSizePx`, as this engine will actually draw it. */
export function measureGlyphAdvance(fontSizePx: number): number {
  const nominal = GLYPH_ADVANCE_RATIO * fontSizePx
  if (!(fontSizePx > 0)) return nominal
  const hit = cache.get(fontSizePx)
  if (hit != null) return hit
  if (typeof document === 'undefined' || !document.body) return nominal

  let measured = 0
  try {
    const svg = document.createElementNS(SVG_NS, 'svg')
    // Off to the side rather than 0x0: a box with no area can keep the engine from laying the text
    // out at all, and a measurement that silently returns 0 is worse than no measurement.
    svg.setAttribute('aria-hidden', 'true')
    svg.style.cssText = 'position:absolute;left:-10000px;top:0;width:4000px;height:60px;pointer-events:none;visibility:hidden'
    const text = document.createElementNS(SVG_NS, 'text')
    text.setAttribute('class', 've-monospace-font')
    text.setAttribute('x', '0')
    text.setAttribute('y', '40')
    text.style.fontSize = `${fontSizePx}px`
    text.textContent = SAMPLE
    svg.appendChild(text)
    document.body.appendChild(svg)
    measured = text.getComputedTextLength() / SAMPLE.length
    svg.remove()
  } catch {
    measured = 0
  }

  const advance = measured > 0 ? measured : nominal
  // Only a real measurement is worth remembering; a fallback would freeze the wrong number in place
  // for the rest of the session, including across the fonts-ready re-measure below.
  //
  // AND ONLY ONCE THE DOCUMENT HAS FINISHED LOADING. Measured in the packaged build: the same call
  // returns 8.19 px before the editor is up and 8.97 px afterwards, because what "monospace" falls
  // back to is still settling. Caching the early answer would pin the wrong advance for the session
  // -- the drift would be back, and only on whichever machine happened to be slow enough to lose
  // the race, which is the worst way for a bug to come back.
  if (measured > 0 && document.readyState === 'complete') cache.set(fontSizePx, advance)
  return advance
}

/**
 * Re-measure once the document's fonts have settled.
 *
 * The first render can happen before a face is available, and a measurement taken then describes a
 * substitute. Clearing the cache is enough to correct it: OVE reads the advance on every render, so
 * the next paint picks up the true value without anything having to be told about it.
 */
export function remeasureWhenFontsReady(): void {
  const fonts = (document as unknown as { fonts?: { ready?: Promise<unknown> } }).fonts
  if (!fonts?.ready) return
  void fonts.ready.then(() => clearGlyphAdvanceCache())
}
