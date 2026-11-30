// The window's side of a savable tool window (workspace/toolDocuments.ts): it hands the Workspace what the window holds, as a document, and tells the Workspace when that changed.
//
// `doc` is made anew at every render and read through a ref, so the Workspace always gets the window as it is on screen, never as it was when the window registered (the alignment window does
// the same with its `sessionRef`). The window registers ONCE, on mount, which is also the moment the Workspace records the clean baseline the unsaved-changes guard compares against.
// A change of what the guard compares is announced, so that a control that depends on it (Save is disabled with its reason while the window holds nothing) is not one poll behind.
//
// `waiting`: the window shows a result that is still on its way (a plan being made). Save waits for it (`settled`): a file never holds the result of what the window held before its last change.
// The wait ends when the result has landed, or when the window is closed; it is no time limit.
import { useEffect, useRef } from 'react'
import { notifyToolDocumentChanged, registerToolDocument, type ToolDocument } from './toolDocuments'

export function useToolDocument(payload: unknown, doc: Omit<ToolDocument, 'settled'>, waiting = false): void {
  const ref = useRef(doc)
  ref.current = doc
  const waitingRef = useRef(false)
  waitingRef.current = waiting
  useEffect(() => {
    if (!payload || typeof payload !== 'object') return
    const stop = registerToolDocument(payload, {
      serialize: () => ref.current.serialize(),
      snapshot: () => ref.current.snapshot(),
      emptyReason: () => ref.current.emptyReason(),
      suggestedBaseName: () => ref.current.suggestedBaseName?.() ?? null,
      settled: () =>
        new Promise<void>((resolve) => {
          const check = () => (waitingRef.current ? void setTimeout(check, 40) : resolve())
          check()
        }),
    })
    return () => {
      waitingRef.current = false // a closed window is waited for no longer
      stop()
    }
  }, [payload])
  const changed = JSON.stringify([doc.snapshot(), doc.emptyReason()])
  useEffect(() => {
    notifyToolDocumentChanged()
  }, [changed])
}
