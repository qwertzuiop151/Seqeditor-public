// "Add to Custom cloning": the right-click action of the Sequence Map (a selection, a feature, a part; the Circular and Linear maps have no right-click menu
// of any kind). It takes a selection (or a feature's range) of an open sequence window and
// appends its bases to the list of parts of the Custom cloning window, and opens that window when it is not open (the list outlives the window and the session, so "the list was empty" is no sign that the window is open). The construct the bases
// were cut out of travels with the part: it is the molecule the PCR runs on.
//
// The same part can have another destination (issue #219, 29.11.2026): a block of an open Designer window. `addRangeToBlock` puts it in the block the
// user chose in the right-click menu, and `addRangeToAssembly` puts it in the block that WAITS for a sequence, where one does, instead of in the list.
// A part is MADE by one function, `partOfSequenceData` (`partOfRange` takes the record from an open window), and PLACED by two, `addPartToAssembly` and
// `addPartToBlock`: the right-click menu of a map and the rows of Search library (src/search/addLibraryHitToCloning.ts, which reads the record from the file) both end in them.
import { blockPartOf } from '../../designer/blockPart'
import { fillDesignBlock, fillWaitingBlock, type FilledBlock } from '../../designer/designBlockTargets'
import { selectedBases } from '../../util/rangeGeometry'
import { genbankTextOfRebuilt, type ExportableSequence } from '../../io/exportSequence'
import { MAX_STORED_RECORD_BASES, MAX_TEMPLATE_BASES, OPEN_CUSTOM_CLONING_EVENT, targetAssemblyList, type AssemblyPartInput } from './assemblyParts'
import { annotationsInRange } from './partAnnotations'

type Range = { start: number; end: number; name?: string }
/** The parts of a sequence record that a part is made from. */
type SequenceDataLike = { sequence?: string; circular?: boolean; features?: unknown; primers?: unknown }

/** The whole record of the source as GenBank text, to be kept with its parts ("Open in source construct" shows it again where the original file is gone); undefined where the source is too large or cannot be written. */
function recordTextOf(sequenceData: SequenceDataLike | undefined, bases: number): string | undefined {
  if (!sequenceData || bases === 0 || bases > MAX_STORED_RECORD_BASES) return undefined
  try {
    return genbankTextOfRebuilt({ ...(sequenceData as ExportableSequence) })
  } catch {
    return undefined
  }
}

/** The part a range of a sequence gives (`sequenceData`: the record as the editor holds it): its bases, its annotations and the construct it was cut out of; null where the range holds no base. */
export function partOfSequenceData(sequenceData: SequenceDataLike | undefined, docTitle: string, range: Range): TakenPart | null {
  const whole = (sequenceData?.sequence ?? '').toUpperCase()
  const bases = selectedBases(whole, range).toUpperCase()
  if (!bases) return null
  // The whole construct is the PCR template unless it is absurdly large (then the part is its own template, and the PCRs table says so). A base
  // other than A, C, G and T somewhere in it (an N, an IUPAC code) does not cost the construct its place: the planners match exact bases, and such
  // a base matches none, so the primer ends are still tested on everything else of the construct.
  const template = whole.length <= MAX_TEMPLATE_BASES ? { sequence: whole, circular: !!sequenceData?.circular, start: range.start, name: docTitle, genbank: recordTextOf(sequenceData, whole.length) } : undefined
  const feature = range.name?.trim() || undefined
  const name = feature || `${docTitle} ${range.start + 1}-${range.end + 1}`
  // what the source annotates inside the range travels with the part
  const annotations = annotationsInRange(sequenceData, range, whole.length)
  return { input: { name, sequence: bases, source: `${docTitle}: ${range.start + 1}-${range.end + 1}`, template, annotations }, feature }
}

/**
 * The part a range of an open sequence window gives (`partOfSequenceData` of the window's record); null (with a warning) where nothing is selected.
 * `feature` is the name the range had on the map (a feature, a primer, a part), absent for a plain selection.
 */
export async function partOfRange(editorName: string, docTitle: string, range: Range): Promise<TakenPart | null> {
  // Lazy import keeps the OVE store graph (and its CSS) out of the node test environment.
  const { getSlice } = await import('../../ove/selectors')
  const slice = (getSlice(editorName) ?? {}) as { sequenceData?: SequenceDataLike }
  const taken = partOfSequenceData(slice.sequenceData, docTitle, range)
  if (!taken) window.toastr?.warning('Select a region first.', 'Nothing selected')
  return taken
}

function toldInBlock(bp: number, block: FilledBlock) {
  window.toastr?.success(`${bp} bp added to block "${block.blockName}" of "${block.designTitle}".`, 'Designer')
}

/** A part as `partOfSequenceData` makes it. */
export type TakenPart = { input: AssemblyPartInput; feature?: string }

/**
 * "Add to Custom cloning" for a part that is made: into the block that waits for a sequence from another window where one does (the list is left as it is; the menu entry says so
 * while a block waits), else onto the list of Custom cloning, whose window is opened (or raised) so that the add is seen where it took effect.
 */
export function addPartToAssembly(taken: TakenPart): void {
  const filled = fillWaitingBlock(blockPartOf(taken.input, taken.feature))
  if (filled) {
    toldInBlock(taken.input.sequence.length, filled)
    return
  }
  // the part goes to the list of the window the user used last (several can be open, issue #242), and to the remembered list where none is
  const target = targetAssemblyList()
  const part = target.add(taken.input)
  const count = target.getParts().length
  window.toastr?.success(`${part.name} (${part.sequence.length} bp) added to Custom cloning: ${count} part${count === 1 ? '' : 's'}.`, 'Custom cloning')
  // Asked for on EVERY add: the Workspace raises the window that holds that list, or opens one where none does, so the add is seen where it took effect (UI prototype P4b).
  window.dispatchEvent(new CustomEvent(OPEN_CUSTOM_CLONING_EVENT, { detail: { list: target } }))
}

/** A part that is made as the sequence of a block of an open design ("Add to Designer block"); the list of Custom cloning is not touched. */
export function addPartToBlock(taken: TakenPart, designKey: string, blockId: string): void {
  const filled = fillDesignBlock(designKey, blockId, blockPartOf(taken.input, taken.feature))
  if (!filled) {
    window.toastr?.warning('The block is no longer in the design.', 'Designer')
    return
  }
  toldInBlock(taken.input.sequence.length, filled)
}

export async function addRangeToAssembly(editorName: string, docTitle: string, range: Range): Promise<void> {
  const taken = await partOfRange(editorName, docTitle, range)
  if (taken) addPartToAssembly(taken)
}

/** The range as the sequence of a block of an open design (right-click menu: "Add to Designer block"); the list of Custom cloning is not touched. */
export async function addRangeToBlock(editorName: string, docTitle: string, range: Range, designKey: string, blockId: string): Promise<void> {
  const taken = await partOfRange(editorName, docTitle, range)
  if (taken) addPartToBlock(taken, designKey, blockId)
}
