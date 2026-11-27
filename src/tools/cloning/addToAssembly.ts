// "Add to assembly": the right-click action of the Sequence Map (a selection, a feature, a part; the Circular and Linear maps have no right-click menu
// of any kind). It takes a selection (or a feature's range) of an open sequence window and
// appends its bases to the list of parts of the Custom cloning window, and opens that window when it is not open (the list outlives the window and the session, so "the list was empty" is no sign that the window is open). The construct the bases
// were cut out of travels with the part: it is the molecule the PCR runs on.
import { selectedBases } from '../../util/rangeGeometry'
import { MAX_TEMPLATE_BASES, OPEN_CUSTOM_CLONING_EVENT, addAssemblyPart, getAssemblyParts } from './assemblyParts'
import { annotationsInRange } from './partAnnotations'

export async function addRangeToAssembly(editorName: string, docTitle: string, range: { start: number; end: number; name?: string }): Promise<void> {
  // Lazy import keeps the OVE store graph (and its CSS) out of the node test environment.
  const { getSlice } = await import('../../ove/selectors')
  const slice = (getSlice(editorName) ?? {}) as { sequenceData?: { sequence?: string; circular?: boolean; features?: unknown; primers?: unknown } }
  const whole = (slice.sequenceData?.sequence ?? '').toUpperCase()
  const bases = selectedBases(whole, range).toUpperCase()
  if (!bases) {
    window.toastr?.warning('Select a region first.', 'Nothing selected')
    return
  }
  // The whole construct is the PCR template unless it is absurdly large (then the part is its own template, and the PCRs table says so). A base
  // other than A, C, G and T somewhere in it (an N, an IUPAC code) does not cost the construct its place: the planners match exact bases, and such
  // a base matches none, so the primer ends are still tested on everything else of the construct.
  const template = whole.length <= MAX_TEMPLATE_BASES ? { sequence: whole, circular: !!slice.sequenceData?.circular, start: range.start } : undefined
  const name = range.name?.trim() || `${docTitle} ${range.start + 1}-${range.end + 1}`
  // what the source annotates inside the range travels with the part
  const annotations = annotationsInRange(slice.sequenceData, range, whole.length)
  const part = addAssemblyPart({ name, sequence: bases, source: `${docTitle}: ${range.start + 1}-${range.end + 1}`, template, annotations })
  const count = getAssemblyParts().length
  window.toastr?.success(`${part.name} (${bases.length} bp) added: ${count} part${count === 1 ? '' : 's'} in the assembly.`, 'Custom cloning')
  // Asked for on EVERY add: the Workspace opens the window only if there is none, so an open one is not raised over the map the next part comes from.
  window.dispatchEvent(new Event(OPEN_CUSTOM_CLONING_EVENT))
}
