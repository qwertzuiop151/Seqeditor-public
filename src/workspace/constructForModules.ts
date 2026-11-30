// WHICH CONSTRUCT a module of the bar acts on (UI prototype N1, 28.11.2026).
//
// While a module window (Digest, Align reads, Search library, a GC profile…) was in front, every pinned button that works on a construct
// went grey with "Open a construct first", although the construct was open one pill away. The front window is not the only answer to
// "which construct": a module window belongs to the construct it was started on, and failing that the construct used last is what a user
// means. So, in this order:
//   1. the front window, when it is a construct;
//   2. the construct the front module window was started on, while that construct is still open;
//   3. the construct window that was in front last, while it is still open;
//   4. none (then the button says "Open a construct first", as before).
export interface WindowRef {
  id: string
  kind: string
}

export function constructForModules(
  focusedId: string | null,
  docs: readonly WindowRef[],
  startedOn: Readonly<Record<string, string>>,
  lastConstructId: string | null,
): string | null {
  const isOpenConstruct = (id: string | null | undefined): id is string => !!id && docs.some((d) => d.id === id && d.kind === 'sequence')
  if (isOpenConstruct(focusedId)) return focusedId
  const source = focusedId ? startedOn[focusedId] : undefined
  if (isOpenConstruct(source)) return source
  if (isOpenConstruct(lastConstructId)) return lastConstructId
  return null
}
