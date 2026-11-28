// Reading and driving what a component test mounted on the DOM stand-in (headlessDomForComponentTests.ts) drew: the stand-in itself as the test sees it (`dom`), every node of a tree, the text of the page,
// a click on a node, typing into a field, and the rows of a table. Each test keeps its own finders (a button by its label, a field by its caption) and builds them on these.
// @ts-expect-error -- a plain .mjs script without a declaration file
import * as shim from '../../dev/whole-app-review/stage1/workspace-windows-and-documents/minimal-dom-shim-for-react-dom.mjs'
import { settled } from './headlessDomForComponentTests'

/** A node of the stand-in DOM, with the fields the tests read and write. */
export interface ShimNode {
  tagName?: string
  attributes?: Record<string, string>
  childNodes: ShimNode[]
  textContent: string
  value?: string
  type?: string
  checked?: boolean
  parentNode?: ShimNode
  dispatchEvent(ev: Record<string, unknown>): boolean
}

/** The stand-in as a test uses it: the body of the page, the window, the Element prototype, the listeners it holds, and `fire`, which dispatches an event to a node. */
export const dom = shim as {
  document: { body: ShimNode; _listeners: { type: string; fn: (e: unknown) => void }[] }
  window: { toastr?: unknown; dispatchEvent(e: Event): void; _listeners: { type: string }[] }
  Element: { prototype: object }
  fire(target: unknown, type: string, props?: Record<string, unknown>): unknown
}

/** `n` and every node below it, parents before children (the whole page when no node is given). */
export const everyNode = (n: ShimNode = dom.document.body, out: ShimNode[] = []): ShimNode[] => {
  out.push(n)
  for (const c of n.childNodes ?? []) everyNode(c, out)
  return out
}

/** The text of the whole page. */
export const pageText = (): string => dom.document.body.textContent

/** A click on a node, and the updates and effects it causes finished. */
export const click = (node: ShimNode): Promise<void> => settled(() => void dom.fire(node, 'click'))

/**
 * Type into a field the way a user does: its value is set and an input event is fired at it. A browser's input has a type and the stand-in's has none until it is given one, and react-dom routes the input
 * event by it, so the type is set here ('text', or 'number' for a number field). The test has to import headlessDomDeclaresTheInputEvent.ts first.
 */
export const typeIntoField = (field: ShimNode, typed: string, type = 'text'): Promise<void> =>
  settled(() => {
    field.type = type
    field.value = typed
    dom.fire(field, 'input', {})
  })

/** The body rows of the table whose first column is headed `first`, as the text of their cells (no rows when no table has that heading). */
export const rowsOf = (first: string): string[][] => {
  const table = everyNode(dom.document.body).find((n) => n.tagName === 'TABLE' && everyNode(n).find((c) => c.tagName === 'TH')?.textContent === first)
  if (!table) return []
  return everyNode(table)
    .filter((n) => n.tagName === 'TR' && n.childNodes.some((c) => c.tagName === 'TD'))
    .map((tr) => tr.childNodes.filter((c) => c.tagName === 'TD').map((c) => c.textContent))
}
