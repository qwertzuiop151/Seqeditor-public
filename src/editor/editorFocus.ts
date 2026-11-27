// The ONE place that gives an editor's DOM node keyboard focus.
//
// Why this exists (user report 2026-07-23, generalised on the user's suggestion): OVE binds
// base-typing with `new Combokeys(this.node)` — an ELEMENT-scoped key binding that only fires
// while that node (or a descendant) has DOM focus. So a selection that lives only in the redux
// store is visible but not typeable-over: pressing a base does nothing, while the same selection
// made by dragging the mouse (which focuses the node implicitly) replaces the bases as expected.
//
// Rather than patching each entry point, selection and focus are kept INSEPARABLE: the single
// selection writer (map/selection.ts) always focuses too, so every path — select-all, clicking a
// feature in the circular/linear map, revealing a library-search hit, anything added later —
// behaves identically. See a project rule.
import { EDITOR_NAME } from './constants'

/**
 * OVE renders the editor root as `veEditor <editorName> …` (bundle: `className: \`veEditor
 * ${editorName} …\``), which is how we find THIS window's editor when several are open — the same
 * addressing OVE itself uses in triggerClipboardCommand.
 *
 * The focusable node is `.veVectorInteractionWrapper` (`tabIndex: 0`, and the very node Combokeys
 * is bound to via `ref: c => this.node = c`). NOTE there is one wrapper PER VIEW (circular, linear,
 * sequence), so we must not blindly take the first: a hidden panel's wrapper can't take focus.
 * Prefer a laid-out (visible) one, falling back to the first if we can't tell.
 */
function editorWrapperEl(editorName: string = EDITOR_NAME): HTMLElement | null {
  if (typeof document === 'undefined') return null
  // A className can't be used in a selector if it doesn't start with a letter/underscore; our
  // editor names ('main', 'doc-1') do, but guard anyway rather than throwing on a bad selector.
  if (!/^[A-Za-z_][\w-]*$/.test(editorName)) return null
  const root = document.querySelector(`.veEditor.${editorName}`)
  if (!root) return null
  const wrappers = [...root.querySelectorAll('.veVectorInteractionWrapper')].filter((el): el is HTMLElement => el instanceof HTMLElement)
  // offsetParent is null for display:none subtrees — a cheap "is this actually laid out" test.
  return wrappers.find((el) => el.offsetParent !== null) ?? wrappers[0] ?? null
}

/**
 * Focus the editor so keystrokes reach OVE's handlers. `preventScroll` because focusing must not
 * yank the view around — the selection itself is what decides where we scroll to (issue #39 showed how
 * a stray focus-scroll can move a panel out from under the user).
 */
export function focusEditorDom(editorName: string = EDITOR_NAME): void {
  editorWrapperEl(editorName)?.focus({ preventScroll: true })
}
