// What the parser expects of the page, given to the worker of the library index BEFORE the parser loads (libraryRecordWorker.ts imports this first).
// bio-parsers and the app's shim (src/shimGlobal.ts) read `window`; a worker has `self` only. The parser's own warning toasts (a corrected character, a
// replaced letter) are for a file the user opens, not for a folder read in the background (issue #156, io/quietParserWarnings.ts): here there is no toast
// to show them in, and every parse counts as quiet.
import { QUIET_PARSE_GLOBAL } from '../io/quietParserWarnings'

const scope = self as unknown as Record<string, unknown>
scope.window ||= scope
// bio-parsers decides once, when it loads, whether it runs in a browser (`window` AND `window.document`); without a document it takes its Node path, which
// reads files through Node's Buffer, and FASTA, SnapGene and ab1 files failed ("Buffer is not defined"; found by dev/harness/library-index-worker-formats-check.mjs).
// Its browser path needs only FileReader, which a worker has.
scope.document ||= {}
scope.toastr ||= { info() {}, success() {}, warning() {}, error() {} }
scope[QUIET_PARSE_GLOBAL] = 1
