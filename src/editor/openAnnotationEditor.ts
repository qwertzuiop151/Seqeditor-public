// issue #64 — creating a primer must land in the SAME popup as double-clicking an existing one (the full
// annotation editor with strand, range, GC content and 3' stability), with the name preselected so
// the real name can be typed straight away — not in a bare rename box.
//
// OVE opens that dialog from `primerDoubleClicked` in withEditorInteractions, which calls the
// module-private `showAddOrEditAnnotationDialog`: not exported, not a redux action, unreachable from
// outside. What IS reachable is the annotation itself — OVE renders every annotation in the row view
// as `<g data-id={id} onDoubleClick=…>`. Dispatching a real dblclick on that node runs OVE's own
// handler, so the dialog we get is literally the double-click dialog: no patch, no re-implementation
// that could drift from it.
//
// The node only exists while the Sequence Map is rendered (the circular/linear panels are our custom
// SVG and carry no OVE handlers), so this reports false when it can't do the job and the caller
// falls back to the simple rename prompt.

/** Blueprint dialog body class OVE gives the add/edit-annotation dialog. */
const DIALOG_BODY = '.tg-upsert-annotation'

/** Poll for something that appears asynchronously (a React render, a dialog mount). Bounded — gives
 *  up quietly rather than hanging the caller. */
function waitFor<T>(get: () => T | null | undefined, timeoutMs = 1500): Promise<T | null> {
  return new Promise((resolve) => {
    const deadline = Date.now() + timeoutMs
    const tick = () => {
      const value = get()
      if (value) return resolve(value)
      if (Date.now() >= deadline) return resolve(null)
      setTimeout(tick, 50)
    }
    tick()
  })
}

/** The annotation's element in THIS editor's Sequence Map (row view), if it is currently rendered. */
function annotationNode(id: string, editorName: string): Element | null {
  const scope = document.querySelector(`.veEditor.${CSS.escape(editorName)}`) ?? document
  return scope.querySelector(`.veRowView [data-id="${CSS.escape(id)}"]`)
}

/**
 * Open OVE's native add/edit dialog for an existing annotation and preselect its name.
 * Returns false when the annotation isn't rendered (Sequence Map hidden) or the dialog never
 * appeared — the caller then keeps whatever fallback it has.
 */
export async function openAnnotationEditor(id: string, editorName: string): Promise<boolean> {
  if (!(await waitFor(() => annotationNode(id, editorName)))) return false
  // A DIALOG ALREADY ON SCREEN IS NOT OURS (issue #93, the part that stayed unexplained).
  // `showAddOrEditAnnotationDialog` starts with a SILENT guard —
  //     if (seqEditorAnnotationDialogOpenIn(seqEditorEditorOfNextDialog())) return
  // — so while an add/edit annotation dialog is open in the SAME window (one per window since issue #233; until then one for the whole
  // page, which is what this was measured on), a double-click opens NOTHING
  // and reports nothing. Measured live: with one dialog up, double-clicking a second primer left the
  // name field still showing the FIRST primer's name. Matching on "is there a dialog" therefore
  // returned true for a dialog that was never ours, the caller skipped its rename prompt, and the
  // user got a primer on the map with no window to name it — exactly the reported tail. So remember
  // which dialogs existed BEFORE and accept only one that appeared after.
  const preexisting = new Set(document.querySelectorAll(DIALOG_BODY))
  const freshInput = () => {
    for (const dlg of document.querySelectorAll(DIALOG_BODY)) {
      if (preexisting.has(dlg)) continue
      const el = dlg.querySelector<HTMLInputElement>('input[name="name"]')
      if (el) return el
    }
    return null
  }
  // Re-query IMMEDIATELY before dispatching, and retry once. Adding the annotation makes React
  // re-render the row view, which REPLACES the <g> element: a node found a tick earlier can already
  // be detached, and a dblclick on a detached node runs no handler at all — the dialog then never
  // appears and the caller falls back to the bare rename prompt for no visible reason (issue #93).
  let input: HTMLInputElement | null = null
  for (let attempt = 0; attempt < 2 && !input; attempt++) {
    const node = annotationNode(id, editorName)
    if (!node?.isConnected) continue
    node.dispatchEvent(new MouseEvent('dblclick', { bubbles: true, cancelable: true, view: window }))
    input = await waitFor(freshInput, attempt === 0 ? 700 : 1500)
  }
  if (!input) return false
  // ORDER MATTERS (measured, not assumed): OVE marks the field autoFocus, but Blueprint's Dialog
  // runs its OWN focus pass after mount. Selecting the moment the input exists leaves the text
  // highlighted while the focus sits elsewhere — it LOOKS right and typing goes nowhere. So wait
  // until the field actually holds focus, and only then select; if it never gets it (no autofocus
  // path), take the focus ourselves.
  const focused = await waitFor(() => (document.activeElement === input ? input : null), 800)
  if (!focused) input.focus()
  // The caret otherwise sits at the end and typing APPENDS to the default name ("Forward Primer");
  // selecting it is what makes "just type the real name" work (issue #64).
  input.select()
  return true
}
