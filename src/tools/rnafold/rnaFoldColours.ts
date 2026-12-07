// The colours of the RNA folding window: ONE scale for the colouring of the bases of a structure drawing, in 40 steps from blue (0, the state shown is
// improbable or the position is uncertain) to yellow (1, certain). It is the Cividis scale, a blue to yellow scale designed to stay distinguishable
// under red-green colour vision deficiency; the RNAfold web server's rainbow is not used because its green and red steps carry the information.
// The colour is never the only carrier of a value: every base of a drawing also names its probability in its tooltip (rnaFoldSvg.ts).

/** Number of steps of the scale (the web server's colour bar has 40). */
export const SCALE_STEPS = 40

const STOPS: readonly (readonly [number, number, number])[] = [
  [0x00, 0x20, 0x4d],
  [0x31, 0x44, 0x6b],
  [0x66, 0x69, 0x70],
  [0x95, 0x8f, 0x78],
  [0xcb, 0xba, 0x69],
  [0xff, 0xea, 0x46],
]

const hex = (r: number, g: number, b: number): string => '#' + [r, g, b].map((v) => v.toString(16).padStart(2, '0')).join('')

/** The 40 colours, index 0 = blue end, index 39 = yellow end. */
export const PALETTE: readonly string[] = Array.from({ length: SCALE_STEPS }, (_, k) => {
  const t = (k / (SCALE_STEPS - 1)) * (STOPS.length - 1)
  const i = Math.min(STOPS.length - 2, Math.floor(t))
  const f = t - i
  const [r, g, b] = STOPS[i].map((v, c) => Math.round(v + (STOPS[i + 1][c] - v) * f))
  return hex(r, g, b)
})

/** The colour of a value in 0..1 (1 = certain); a value outside is clamped, a value that is not a number takes the blue end. */
export function colourOf(value01: number): string {
  const v = Number.isFinite(value01) ? value01 : 0
  return PALETTE[Math.min(SCALE_STEPS - 1, Math.max(0, Math.floor(v * SCALE_STEPS)))]
}

/** Relative luminance (0..1) of a `#rrggbb` colour. */
export function luminance(colour: string): number {
  const [r, g, b] = [1, 3, 5].map((k) => parseInt(colour.slice(k, k + 2), 16) / 255)
  return 0.2126 * r + 0.7152 * g + 0.0722 * b
}

/** The colour of a letter drawn on `fill`: dark on the light (yellow) half of the scale, white on the dark (blue) half. */
export const textColourOn = (fill: string): string => (luminance(fill) > 0.55 ? '#111111' : '#ffffff')
