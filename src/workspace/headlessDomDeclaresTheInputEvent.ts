// Import this FIRST in a component test that types into a field (before workspace/headlessDomForComponentTests.ts and before anything that loads react-dom). The DOM stand-in's document has no `oninput`,
// so react-dom decides when it loads that the input event is unsupported and never turns typing into onChange; declaring it here, before react-dom is evaluated, gives the browser's behaviour.
// Only the tests that import this file get it: a test that does not type into a field is left as it was.
// @ts-expect-error -- a plain .mjs script without a declaration file
import * as shim from '../../dev/whole-app-review/stage1/workspace-windows-and-documents/minimal-dom-shim-for-react-dom.mjs'

;(shim as unknown as { document: { oninput?: null } }).document.oninput = null
