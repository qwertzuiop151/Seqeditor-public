// "Send to Custom cloning" (issue #219, 29.11.2026): a finished design becomes the list of parts of Custom cloning, in design order. The strand of a block is
// the strand of its part (a block with the orientation `reverse` hands over its reverse complement, with its template and annotations turned with it);
// the methods and overhangs are chosen in Custom cloning as always. There is NO partial hand-over: a block without a sequence refuses the whole of it, and the
// message names the blocks that miss one.
import { OPEN_CUSTOM_CLONING_EVENT, getAssemblyParts, targetAssemblyList, type AssemblyPartInput } from '../tools/cloning/assemblyParts'
import { blockPartInDesign } from './blockPart'
import { productFileName } from '../tools/goldengate/assemble'
import { UNTITLED_DESIGN, blockName } from './designModel'
import type { Design } from './designTypes'

/** The tooltip of the button while the hand-over can run. */
export const SEND_TOOLTIP = 'Hands the sequences of the blocks over to Custom cloning as its parts, in design order, and opens it'

/** The names of the blocks that hold no sequence, in design order (an empty name shows as the default of its place). */
export function blocksWithoutSequence(design: Design): string[] {
  return design.boxes.flatMap((b, i) => (b.part ? [] : [b.name.trim() || blockName(i + 1)]))
}

/**
 * What stops the hand-over, or null when nothing does: no block at all, or blocks that hold no sequence (named, all of them). The button shows this as its
 * tooltip and the press shows it as the answer (`handoverRefusal`), so the two cannot say different things.
 */
export function handoverBlocker(design: Design): string | null {
  if (!design.boxes.length) return 'The design contains no blocks.'
  const missing = blocksWithoutSequence(design)
  return missing.length ? `These blocks hold no sequence: ${missing.join(', ')}.` : null
}

/** The answer to a press of "Send to Custom cloning" that cannot run: nothing is sent, and why. Null where it can run. */
export function handoverRefusal(design: Design): string | null {
  const why = handoverBlocker(design)
  return why === null ? null : `Nothing was sent. ${why}`
}

/** The parts of Custom cloning that a design is, in design order; empty where the hand-over is refused. */
export function assemblyPartsOfDesign(design: Design): AssemblyPartInput[] {
  if (handoverRefusal(design) !== null) return []
  return design.boxes.flatMap((b) => {
    const held = blockPartInDesign(b)
    // the switch of the block is told either way: a block switched on in a design that is off for the rest is the exception, and the list must not take the setting over it
    return held ? [{ ...held, unmarked: !!b.unmarked }] : []
  })
}

/** How many parts the list of Custom cloning holds now, in the window used last (the hand-over replaces them, so the Designer asks before it). */
export const partsInAssembly = (): number => getAssemblyParts().length

/**
 * The name Custom cloning gives its product when the design is handed over: the design's title as a name a file can have, or nothing where the design has no title of its own (the default
 * "Untitled design" names nothing, and the product keeps its default name then).
 */
export function productNameOfDesign(design: Design): string {
  const title = design.title.trim()
  return !title || title === UNTITLED_DESIGN ? '' : productFileName(title, '')
}

/** Replace the list of the Custom cloning window used last (several can be open, issue #242) by the blocks of the design, named after it, and show that window; the number of parts handed over, 0 where the hand-over is refused. */
export function sendDesignToAssembly(design: Design): number {
  const parts = assemblyPartsOfDesign(design)
  if (!parts.length) return 0
  const target = targetAssemblyList()
  target.replace(parts, productNameOfDesign(design), design.annotateBlocks !== false)
  window.toastr?.success(`${parts.length} block${parts.length === 1 ? '' : 's'} of "${design.title.trim() || UNTITLED_DESIGN}" sent to Custom cloning as its parts.`, 'Custom cloning')
  window.dispatchEvent(new CustomEvent(OPEN_CUSTOM_CLONING_EVENT, { detail: { list: target } }))
  return parts.length
}
