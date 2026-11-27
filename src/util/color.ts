// Small shared color helpers. `readableText` (pick black/white text for a hex fill) was
// buried in DesignEditor; `hexToRgb` is the parse step it used inline. Pure + testable.

/** Parse `#rrggbb` (or `rrggbb`) to {r,g,b} 0–255, or null if not a 6-digit hex. */
function hexToRgb(hex: string): { r: number; g: number; b: number } | null {
  const m = /^#?([0-9a-f]{6})$/i.exec(hex.trim())
  if (!m) return null
  const n = parseInt(m[1], 16)
  return { r: (n >> 16) & 255, g: (n >> 8) & 255, b: n & 255 }
}

/** Black or white body text for legibility on a hex fill (relative luminance). Falls back
 *  to '#000' for a non-hex input (preserving DesignEditor's original behaviour). */
export function readableText(hex: string): string {
  const rgb = hexToRgb(hex)
  if (!rgb) return '#000'
  const lum = (0.299 * rgb.r + 0.587 * rgb.g + 0.114 * rgb.b) / 255
  return lum > 0.6 ? '#111' : '#fff'
}
