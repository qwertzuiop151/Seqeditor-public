// What the rings of the app have in common when they are drawn: the measures of a ring in a square, a point and an arc of it, the path the name of a stretch runs along (the right way up), and how much of a name fits.
// ONE definition for the ring of the slots of Modular cloning (`tools/goldengate/SlotRing.tsx`) and the ring of the parts of Custom cloning (`tools/cloning/PartsRing.tsx`). Angles here are SCREEN
// angles in radians (0 to the right, clockwise, as the browser draws them); a ring that counts from the top subtracts a quarter turn.
export const RING_TAU = Math.PI * 2
export const PART_FILL = '#2b79c2'
export const PART_FILL_LIFTED = '#3f8fdc'
/** The field that names a junction by its bases (the overhang, the length of an overlap): ONE look on the ring of the parts and in front of the junction in the plan, so that the eye pairs them. */
export const JUNCTION_PILL = { fill: '#161a21', fillLifted: '#2a3340', stroke: '#d4dbe6', strokeActive: '#ffffff', text: '#ffffff', mono: 'ui-monospace, monospace' } as const

/** The measures of a ring drawn in a square of `size`: the centre, the outer and inner radius of its band, the radius the names run along and the one the names of the seams stand at. */
export const ringMeasures = (size: number) => {
  const rOut = size * 0.36
  const rIn = rOut - size * 0.1
  return { c: size / 2, rOut, rIn, rMid: (rOut + rIn) / 2, rLabel: rOut + size * 0.085, gap: 0.02 }
}
export type RingMeasures = ReturnType<typeof ringMeasures>

/** The point at radius `r` and screen angle `a`. */
export const ringPoint = (m: { c: number }, r: number, a: number): [number, number] => [m.c + r * Math.cos(a), m.c + r * Math.sin(a)]
const text = (p: [number, number]) => `${p[0].toFixed(2)} ${p[1].toFixed(2)}`

/** The band of the ring between the screen angles `a0` and `a1`, as a closed path. */
export function ringArcPath(m: RingMeasures, a0: number, a1: number): { d: string; large: 0 | 1 } {
  const large = a1 - a0 > Math.PI ? 1 : 0
  const { rOut, rIn } = m
  return { large, d: `M ${text(ringPoint(m, rOut, a0))} A ${rOut} ${rOut} 0 ${large} 1 ${text(ringPoint(m, rOut, a1))} L ${text(ringPoint(m, rIn, a1))} A ${rIn} ${rIn} 0 ${large} 0 ${text(ringPoint(m, rIn, a0))} Z` }
}

/** The path the name of the stretch from `a0` to `a1` runs along, in the middle of the band: the right way up, so the lower half of the circle is read against the clockwise run. */
export function ringTextRun(m: RingMeasures, a0: number, a1: number): string {
  const large = a1 - a0 > Math.PI ? 1 : 0
  const lower = Math.sin((a0 + a1) / 2) > 0
  const p0 = text(ringPoint(m, m.rMid, a0))
  const p1 = text(ringPoint(m, m.rMid, a1))
  return lower ? `M ${p1} A ${m.rMid} ${m.rMid} 0 ${large} 0 ${p0}` : `M ${p0} A ${m.rMid} ${m.rMid} 0 ${large} 1 ${p1}`
}

/** How many letters of `fontPx` fit along the stretch from `a0` to `a1`. */
export const ringTextRoom = (m: RingMeasures, a0: number, a1: number, fontPx: number): number => Math.floor((m.rMid * (a1 - a0)) / (fontPx * 0.62))

/**
 * The labels of the arcs of ONE ring ("PCR 1" ... "PCR 5"), all told the same way: whole at the largest type, down to `leastPx`, at which every arc that can tell its number at all holds its label; where that does
 * not reach, every arc tells its number alone ("1" ... "5"), likewise in the largest type that fits them all. An arc that cannot hold even its number gets no text and does not decide for the others. A label is never
 * cut, because its number is what tells one arc from the next. `roomAt[i](px)` is the number of letters of that type the arc `i` holds.
 */
export function fitLabels(labels: readonly string[], fontPx: number, roomAt: readonly ((px: number) => number)[], leastPx = 11): { text: string; px: number }[] {
  const least = Math.min(leastPx, fontPx)
  const sizes: number[] = []
  for (let px = fontPx; px > least; px--) sizes.push(px)
  sizes.push(least)
  const numbers = labels.map((l) => l.split(' ').pop() ?? l)
  const shows = numbers.map((n, i) => n.length <= roomAt[i](least))
  const common = (texts: readonly string[]) => sizes.find((px) => texts.every((t, i) => !shows[i] || t.length <= roomAt[i](px)))
  const whole = common(labels)
  if (whole !== undefined) return labels.map((t, i) => ({ text: shows[i] ? t : '', px: whole }))
  const px = common(numbers) ?? least
  return numbers.map((n, i) => ({ text: shows[i] ? n : '', px }))
}

/** The name as far as it fits: whole, cut with an ellipsis, or nothing where fewer than `least` letters fit. */
export const fitText = (full: string, room: number, least = 4): string => (full.length <= room ? full : room >= least ? `${full.slice(0, room - 1)}…` : '')
