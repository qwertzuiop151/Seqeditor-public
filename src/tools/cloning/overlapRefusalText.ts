// What the switch of a Gibson junction says about a side of the overlap that is not the plain choice (whatever is refused says why; a project rule: asked for a Gibson, the program proposes the best one
// possible). ONE place for the two sentences of the title of a button, in the row of the junction and in the card of the junction under the ring. The plan decides (`gibsonPlan.chooseOverlap`) and names what a side
// lacks; this turns it into a sentence told by the labels of the parts.
import type { OverlapRefusal } from './cloningTypes'

const stretchOf = (side: 'left' | 'right', labels: { left: string; right: string }): string => `${side === 'left' ? 'first' : 'last'} bases of ${labels[side === 'left' ? 'right' : 'left']}`

/**
 * A side the plan can make only as the best possible overlap there (`Junction.weakOn`): the button is OPEN, and says what the overlap on that side misses. The overlap on the primer of the left amplicon is the FIRST bases of
 * the right part, the one on the primer of the right amplicon the LAST bases of the left part, so the sentence names the neighbour.
 */
export function overlapWeakSideText(side: 'left' | 'right', labels: { left: string; right: string }, weak: OverlapRefusal): string {
  const head = `Put the overlap on the primer of ${labels[side]}: the best overlap there is made from the ${stretchOf(side, labels)}`
  if (weak.kind === 'tm') return `${head} (up to ${weak.upTo} nt) and melts below ${Math.round(weak.tm)} °C, the melting temperature of the standard overlap`
  if (weak.kind === 'unique') return `${head} and occurs more than once in the construct, so that it can anneal at more than one place`
  return head
}

/**
 * Why the overlap cannot be on the primer of the amplicon `side` at all (`Junction.cannotBeOn`): the lab's rule for a part made by overlap extension keeps it on the other amplicon (`rule`), or the part is shorter than
 * the shortest overlap (`short`). Where the plan names no reason (`undefined`) the side is one the plan did offer, and is not asked.
 */
export function overlapRefusalText(side: 'left' | 'right', labels: { left: string; right: string }, refusal: OverlapRefusal | undefined): string {
  const head = `The overlap cannot be on the primer of ${labels[side]}`
  if (!refusal) return `${head}: the plan finds no overlap there`
  if (refusal.kind === 'rule') return `${head}: the part made by overlap extension carries it on the other side`
  if (refusal.kind === 'short') return `${head}: the ${stretchOf(side, labels)} are shorter than the shortest overlap`
  return overlapWeakSideText(side, labels, refusal)
}
