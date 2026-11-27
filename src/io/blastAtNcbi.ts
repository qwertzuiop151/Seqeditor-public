// issue #53 — send the selected bases to NCBI BLAST.
//
// The web BLAST form accepts a query in the URL, so "BLAST this selection" is one hop: build the
// URL, open it in the SYSTEM browser (the Electron shell routes target=_blank to shell.openExternal)
// and let the user drive the search there. No API key, no polling, no result parsing — NCBI's own
// page is what a molecular biologist already knows how to read.
//
// Deliberately NOT truncating an over-long selection: silently BLASTing a shortened query would
// return results the user believes are for the whole selection. Too long -> say so, and say what to
// do about it.
import { EDITOR_NAME } from '../editor/constants'
import { selectedBases } from '../util/rangeGeometry'

/** Longest query we put in the URL. Browsers/servers start dropping very long query strings, and a
 *  selection beyond this is far outside "check what this stretch is" territory anyway. */
const MAX_BLAST_QUERY_BASES = 8000

/** Pure: NCBI's BLAST URL for a stretch of bases. megaBlast/core_nt = the search the web form itself
 *  starts with. `jobTitle` labels the run on the NCBI results page.
 *
 *  The database must be core_nt (issue #117), and it is reached by sending NO `DATABASE` parameter
 *  (issue #143). Sending `DATABASE=core_nt` looked right and was not: the server then marks TWO
 *  options of its single-choice select as `selected`, core_nt and nt (they share `id="Ogen"`), and a
 *  browser takes the LAST one, so the form opened on nr/nt. Measured on the served HTML 2026-10-14.
 *  Without the parameter nothing is pre-selected and the first option, core_nt, is the choice. */
export function ncbiBlastUrl(bases: string, jobTitle?: string): string {
  const params = new URLSearchParams({
    PAGE_TYPE: 'BlastSearch',
    PROGRAM: 'blastn',
    BLAST_PROGRAMS: 'megaBlast',
    QUERY: bases,
  })
  if (jobTitle) params.set('JOB_TITLE', jobTitle)
  return `https://blast.ncbi.nlm.nih.gov/Blast.cgi?${params.toString()}`
}

/** Pure: how a selection is labelled on the NCBI page — 1-based inclusive, like everything a user
 *  reads off the editor. */
export function blastJobTitle(docTitle: string, start: number, end: number): string {
  const name = (docTitle || 'sequence').replace(/\.[^.]+$/, '')
  return `${name} ${start + 1}-${end + 1}`
}

/**
 * Send a query to NCBI BLAST: the one place that checks the length, opens the page and says so. The
 * query is bases, or several FASTA records (the web form runs one search per record; the alignment
 * window sends one record per selected row). `baseCount` is the number of bases in it, headers aside.
 */
export function blastQueryAtNcbi(query: string, baseCount: number, title: string, what: string): void {
  if (!baseCount) {
    window.toastr?.warning(`${what} contains no bases.`, 'Nothing to BLAST')
    return
  }
  if (baseCount > MAX_BLAST_QUERY_BASES) {
    window.toastr?.warning(`${what} has ${baseCount} bases; BLAST via link accepts at most ${MAX_BLAST_QUERY_BASES}.`, 'Too long for BLAST')
    return
  }
  window.open(ncbiBlastUrl(query, title), '_blank', 'noopener')
  window.toastr?.success(`${what}: ${baseCount} bp sent to NCBI BLAST.`, 'BLAST')
}

/**
 * Open NCBI BLAST for an explicit base range (0-based inclusive) of `editorName` — the route used
 * when the user right-clicks an ANNOTATION (feature, primer, part) rather than a bare selection
 * (user 2026-07-25: "everything selectable should be blastable"). Circular-aware via selectedBases.
 */
export async function blastRangeAtNcbi(editorName: string, start: number, end: number, label: string, docTitle = 'sequence'): Promise<void> {
  const { getSlice } = await import('../ove/selectors')
  const slice = (getSlice(editorName) ?? {}) as { sequenceData?: { sequence?: string } }
  const bases = selectedBases(slice.sequenceData?.sequence ?? '', { start, end })
  if (!bases) {
    window.toastr?.warning('The element contains no bases.', 'Nothing to BLAST')
    return
  }
  if (bases.length > MAX_BLAST_QUERY_BASES) {
    window.toastr?.warning(
      `${label} has ${bases.length} bases; BLAST via link accepts at most ${MAX_BLAST_QUERY_BASES}.`,
      'Too long for BLAST',
    )
    return
  }
  const title = `${docTitle.replace(/\.[^.]+$/, '')} · ${label || 'element'} ${start + 1}-${end + 1}`
  window.open(ncbiBlastUrl(bases, title), '_blank', 'noopener')
  window.toastr?.success(`${label}: ${bases.length} bp sent to NCBI BLAST.`, 'BLAST')
}

/** Open NCBI BLAST for the current selection of `editorName`. */
export async function blastSelectionAtNcbi(editorName: string = EDITOR_NAME, docTitle = 'sequence'): Promise<void> {
  // Lazy import to keep the OVE/store graph (and
  // @teselagen/ui's CSS) out of the node test environment that exercises the pure helpers above.
  const { getSlice } = await import('../ove/selectors')
  const slice = (getSlice(editorName) ?? {}) as { sequenceData?: { sequence?: string }; selectionLayer?: { start: number; end: number } }
  const sequence = slice.sequenceData?.sequence ?? ''
  const sel = slice.selectionLayer ?? { start: -1, end: -1 }
  const bases = selectedBases(sequence, sel)
  if (!bases) {
    window.toastr?.warning('Select a region first.', 'Nothing selected')
    return
  }
  if (bases.length > MAX_BLAST_QUERY_BASES) {
    window.toastr?.warning(
      `The selection has ${bases.length} bases; BLAST via link accepts at most ${MAX_BLAST_QUERY_BASES}.`,
      'Selection too long',
    )
    return
  }
  window.open(ncbiBlastUrl(bases, blastJobTitle(docTitle, sel.start, sel.end)), '_blank', 'noopener')
  window.toastr?.success(`${bases.length} bp sent to NCBI BLAST.`, 'BLAST')
}
