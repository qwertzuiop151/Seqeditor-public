// What kind of window a document is, and which kinds can be saved at all.
//
// Issue #97: closing a "Compare digests" window asked whether to save it. A tool result is a VIEW
// computed from a document — there is no file behind it, no Save in the top bar acts on it, and the
// question named work that cannot exist. Only the two kinds the app can WRITE may ever be reported
// as having unsaved changes.
//
// This lives beside `useDirtyDocs` rather than inside it: the hook must not know the app's document
// kinds (that is what makes it testable), and `Workspace.tsx` cannot be imported by a test because
// it drags in OVE's stylesheet.

/**
 * 'sequence' | 'design' are the built-in kinds; tool result windows use their tool's `resultKind`
 * (e.g. 'digest'). The `(string & {})` keeps literal autocomplete while allowing any tool kind.
 */
export type DocKind = 'sequence' | 'design' | (string & {})

/** The kinds with a save path — `Workspace.saveDoc` writes exactly these. `align-reads` joined on
 *  2026-09-27: an alignment window is a document of its own (`.seqaln`, align/alignSession.ts) —
 *  its reads and traces exist nowhere else once the .ab1 files are gone. `custom-cloning` and `golden-gate`
 *  joined on 2026-11-29 (`.seqcloning`, `.seqgoldengate`, workspace/toolDocuments.ts): what such a window holds,
 *  its parts, its plan and its choices, is work that a file can keep and that opens again as the same window.
 *  The other tool windows stay views computed from a construct, with nothing of their own to lose. */
export const SAVABLE_DOC_KINDS = ['sequence', 'design', 'align-reads', 'custom-cloning', 'golden-gate'] as const

/** Can this window be written to a file? If not, it can never have unsaved changes. */
export function canBeSaved(kind: DocKind): boolean {
  return (SAVABLE_DOC_KINDS as readonly string[]).includes(kind)
}
