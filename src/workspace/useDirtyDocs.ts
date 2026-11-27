// Which open documents have unsaved changes — and the guard that stops the app closing over them.
//
// Split out of `Workspace.tsx`, which had grown to six responsibilities in one component. This is
// one of them, and it is self-contained: it needs a way to compute a document's CURRENT signature
// and nothing else about windows, files or the editor.
//
// The design worth keeping: dirtiness is not a flag that edits have to remember to set. It is a
// comparison between the document's live signature and the signature it had when it was last
// loaded or saved. A flag has to be set by every code path that changes anything — and the one
// path that forgets is invisible until a user loses work. A comparison cannot forget.
import { useCallback, useEffect, useRef } from 'react'

/**
 * The comparison itself (issue #97). A document with NO recorded baseline is clean — it has just
 * appeared and nothing is at risk yet, or it is a window that cannot hold unsaved work at all.
 *
 * This used to read `sig !== (baseline?.sig ?? '')`, i.e. it compared against an empty-string
 * sentinel that the real signature was assumed never to produce. Issue #96 changed the snapshot from
 * a string to an object, so a window with nothing in it started signing as `"null"` instead of `''`
 * — and every tool-result window (digest, PCR, GC …) asked about unsaved changes on close, naming a
 * file it could never write. The absence of a baseline is a fact about the record, not a value it
 * can carry; test for it directly and no future snapshot shape can revive this.
 */
export function dirtyAgainst(baseline: { sig: string; neverSaved?: boolean } | undefined, sig: string): boolean {
  if (!baseline) return false
  return baseline.neverSaved ? true : sig !== baseline.sig
}

/**
 * The dirty set after the slow poll over the windows without an OVE slice (design, alignment): the same set back when no answer
 * changed, so React skips the render (Workspace, whole-app review workspace-windows-06).
 */
export function slicelessDirtyMerged(prev: ReadonlySet<string>, answers: ReadonlyArray<readonly [string, boolean]>): ReadonlySet<string> {
  let next: Set<string> | null = null
  for (const [id, dirty] of answers) {
    if (dirty === prev.has(id)) continue
    next ??= new Set(prev)
    if (dirty) next.add(id)
    else next.delete(id)
  }
  return next ?? prev
}

export interface DirtyDocs<T = unknown> {
  /** Record a document's current state as saved. Call after load and after every successful save. */
  markClean: (id: string) => void
  /**
   * Record a document that exists only in memory (issue #167): a module's product (Golden Gate,
   * Custom cloning, codon, random sequence) opens as a window with no file behind it, so it is
   * unsaved from its first moment until a save succeeds. A FLAG on the record, not a signature
   * value — the absence of a file is not something a snapshot can encode (see dirtyAgainst).
   */
  markNeverSaved: (id: string) => void
  /** True while a document marked never-saved has not been saved yet. */
  isNeverSaved: (id: string) => boolean
  /** Has this document changed since it was last marked clean? */
  isDirty: (id: string) => boolean
  /**
   * The state this document had when it was last marked clean (issue #96). The dialog that asks
   * about unsaved work names what changed, and it must read the SAME baseline the dirty check
   * compares against — a second copy would let the two disagree.
   */
  baselineOf: (id: string) => T | undefined
  /** Drop a closed document's baseline, so ids can be reused without inheriting a stale signature. */
  forget: (id: string) => void
}

/**
 * @param snapshotOf   the document's live content, reduced to what counts as a change; `Workspace`
 *                     branches on doc kind here (a design has no OVE sequence data), which is
 *                     exactly the knowledge this hook must NOT have. Dirtiness is its serialisation.
 * @param openIds      the ids currently open — read fresh on every unload check, so the
 *                     once-registered listener never sees a stale window list.
 */
export function useDirtyDocs<T>(
  snapshotOf: (id: string) => T,
  openIds: () => string[],
  titleOf: (id: string) => string = (id) => id,
): DirtyDocs<T> {
  const clean = useRef<Record<string, { snapshot: T | undefined; sig: string; neverSaved?: boolean }>>({})
  const signatureOf = useCallback((id: string) => JSON.stringify(snapshotOf(id)) ?? '', [snapshotOf])

  const markClean = useCallback((id: string) => {
    clean.current[id] = { snapshot: snapshotOf(id), sig: signatureOf(id) }
  }, [snapshotOf, signatureOf])

  const markNeverSaved = useCallback((id: string) => {
    clean.current[id] = { snapshot: undefined, sig: '', neverSaved: true }
  }, [])

  const isNeverSaved = useCallback((id: string) => !!clean.current[id]?.neverSaved, [])

  const isDirty = useCallback((id: string) => dirtyAgainst(clean.current[id], signatureOf(id)), [signatureOf])

  const baselineOf = useCallback((id: string) => clean.current[id]?.snapshot, [])

  const forget = useCallback((id: string) => {
    delete clean.current[id]
  }, [])

  // FB-42: closing the whole app must not silently lose work. The check lives behind a ref because
  // the listener is registered once, while the set of open windows changes constantly — binding the
  // window list into the listener would freeze it at whatever was open on mount.
  const unsavedTitles = useRef<() => string[]>(() => [])
  unsavedTitles.current = () => openIds().filter((id) => isDirty(id)).map(titleOf)
  useEffect(() => {
    const onBeforeUnload = (e: BeforeUnloadEvent) => {
      const titles = unsavedTitles.current()
      // The native dialog names these windows (electron/main.cjs, will-prevent-unload).
      ;(window as unknown as { seqEditorNative?: { reportUnsaved?: (t: string[]) => void } }).seqEditorNative?.reportUnsaved?.(titles)
      if (!titles.length) return
      e.preventDefault()
      e.returnValue = '' // Chromium only shows the prompt when returnValue is set
    }
    window.addEventListener('beforeunload', onBeforeUnload)
    return () => window.removeEventListener('beforeunload', onBeforeUnload)
  }, [])

  return { markClean, markNeverSaved, isNeverSaved, isDirty, baselineOf, forget }
}
