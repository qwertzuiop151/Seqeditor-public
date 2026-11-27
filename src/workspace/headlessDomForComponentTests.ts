// Mounts a React component in a node test, with react-dom, on a DOM stand-in. For tests of a hook or a small component whose defect lives
// in WHEN its effects run (the overlay stack, a hook that holds something while mounted): that cannot be extracted into a pure function.
//
// No jsdom is installed in this repo and no window may be opened, so the DOM is the minimal stand-in the whole-app review wrote for the
// same purpose (dev/whole-app-review/stage1/workspace-windows-and-documents/minimal-dom-shim-for-react-dom.mjs): enough for createRoot,
// attributes, text and capture/bubble event dispatch. It installs `window` and `document` globally and has to be loaded BEFORE react-dom,
// which decides at load whether there is a DOM; importing this module does both in that order. A component that needs layout, OVE or a
// stylesheet is mounted with the OVE editor, its store and the modules bound to a stylesheet replaced by `vi.mock` stand-ins (patterns: `tools/cloning/theEmbeddedViewCopiesWhatItsHost...test.tsx`, `tools/pcr/theFrameOfThePcrWindow...test.tsx`); what needs real layout cannot be measured on it.
// @ts-expect-error -- a plain .mjs script without a declaration file
import * as shim from '../../dev/whole-app-review/stage1/workspace-windows-and-documents/minimal-dom-shim-for-react-dom.mjs'
import { act, type ReactElement } from 'react'
import { createRoot } from 'react-dom/client'

interface ShimNode {
  appendChild(child: ShimNode): ShimNode
  removeChild(child: ShimNode): ShimNode
}
const dom = shim as {
  document: ShimNode & { body: ShimNode; createElement(tag: string): ShimNode }
  fire(target: unknown, type: string, props?: Record<string, unknown>): unknown
}

/** A key press on the document, as the user's (the overlay listens there). */
export function pressKey(key: string): void {
  dom.fire(dom.document, 'keydown', { key })
}

/** Run something that makes React update, and let the updates and effects finish. */
export async function settled(run: () => void | Promise<void>): Promise<void> {
  await act(async () => {
    await run()
  })
}

/** Mount an element. `render` replaces it (a re-render with new props), `unmount` removes it and its container. */
export async function mount(element: ReactElement): Promise<{ render: (el: ReactElement) => Promise<void>; unmount: () => Promise<void> }> {
  const container = dom.document.createElement('div')
  dom.document.body.appendChild(container)
  const root = createRoot(container as unknown as Element)
  await settled(() => root.render(element))
  return {
    render: (el) => settled(() => root.render(el)),
    unmount: async () => {
      await settled(() => root.unmount())
      dom.document.body.removeChild(container)
    },
  }
}
