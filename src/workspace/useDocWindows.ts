// Window bookkeeping for the MDI workspace: the list of open documents, which one has focus,
// stacking order, geometry for the next window, and the maximize/minimize rules.
//
// Split out of Workspace.tsx (993 lines, six responsibilities) so that "how windows behave" is
// one readable unit instead of being interleaved with file opening, saving and tool running.
// It deliberately owns NOTHING about a document's CONTENT — no sequence data, no designs, no
// tool payloads. That separation is what makes it readable: everything here is true of a window
// regardless of what is inside it.
import { useMemo, useRef, useState } from 'react'
import type { WindowGeometry } from './DocWindow'

/** One open window. `kind` decides which renderer the workspace mounts inside it. */
export interface DocWindowState {
  id: string
  title: string
  kind: string
  geometry: WindowGeometry
  z: number
  minimized: boolean
  maximized: boolean
  /** FB-36: what `minimized` was before maximizing, so un-maximizing restores it exactly. */
  preMaxMinimized?: boolean
  /** Minimized FROM maximized: comes back maximized (newcomer audit 2026-10-10 — it came back as a
   *  small floating box, read as a fault). Only the restore reads it; a minimized window is never
   *  drawn maximized meanwhile. */
  restoreMaximized?: boolean
}

/** Cascade: each new window offset from the last so they do not land exactly on top of each other. */
export function nextGeometry(openCount: number): WindowGeometry {
  return { x: 40 + openCount * 28, y: 70 + openCount * 28, w: 780, h: 560 }
}

/**
 * The chrome a DOCUMENT window (sequence, design) starts with. Issue #107: every one of them opens
 * MAXIMIZED — "rarely do i use not maximised windows". Only the first window into an empty
 * workspace used to be, so the second construct of the day landed as a floating 780x560 box that
 * had to be maximized by hand, every time.
 *
 * The cascade geometry is still computed and kept: it is what un-maximizing restores to, so a
 * window torn off the top lands where it would have opened rather than on top of its neighbour.
 * TOOL-RESULT windows open maximized too since 03.11.2026 (`NEW_WINDOW_MAXIMIZED`, used by `openToolWindow`); until then they were left out because a gel filling the
 * screen was not wanted. Their own size (`openToolWindow`) is what un-maximizing restores to.
 */
/**
 * EVERY new window opens maximized: a document window (issue #107) and a tool window (03.11.2026: every new window opens
 * maximized, every module, every window). One value for both ways to create a window, so they cannot differ again.
 */
export const NEW_WINDOW_MAXIMIZED = true

export function initialDocWindowState(openCount: number): {
  geometry: WindowGeometry
  minimized: boolean
  maximized: boolean
} {
  return { geometry: nextGeometry(openCount), minimized: false, maximized: NEW_WINDOW_MAXIMIZED }
}

/**
 * The window a user would call "the one in front": the top of the stack among those actually
 * showing their content. Issue #133 — this is the ONE definition of that, and `focusedId` is
 * derived from it rather than stored beside it.
 *
 * A minimized window is skipped even though its title strip is still on the canvas and still
 * carries its `z`: what is being decided here is which construct the app's controls act on, and a
 * 30 px strip does not show a construct. Leaving focus on it is how Save came to write a file
 * nobody was looking at.
 */
export function frontWindowId<D extends DocWindowState>(docs: D[]): string | null {
  let best: D | null = null
  for (const d of docs) {
    if (d.minimized) continue
    if (!best || d.z > best.z) best = d
  }
  return best ? best.id : null
}

/**
 * The windows that cannot be seen at all: every window BELOW the topmost maximized window that is showing. A maximized window fills the whole canvas and is opaque, so what lies
 * under it is covered completely. Issues #193 to #195 (10.11.2026: "parts of the app just show black", with 15 to 20 windows open, which now all open maximized): every one of
 * those windows was still laid out AND painted, a stack of full-canvas layers of which one can be seen; the failure showed as bands of the window that were not painted (the
 * window's own background colour where its content should be). A covered window keeps its place in the page (`visibility: hidden`, not `display: none`, so it keeps its size, its
 * scroll positions and its measurements; the editors in it measure themselves as before) and is simply not painted. The front window is never in the set: it is at least as high
 * as the topmost maximized one, and a floating window above a maximized one is shown.
 */
export function coveredWindowIds(docs: ReadonlyArray<Pick<DocWindowState, 'id' | 'z' | 'minimized' | 'maximized'>>): Set<string> {
  let cover = -Infinity
  for (const d of docs) if (d.maximized && !d.minimized && d.z > cover) cover = d.z
  const covered = new Set<string>()
  for (const d of docs) if (d.z < cover) covered.add(d.id)
  return covered
}

/**
 * Picking a primer from the map hides every window that is not a construct (display none) so that the map underneath can be clicked. Such a window is not showing, so it covers
 * nothing: the Workspace leaves it out when it works out which windows are covered, or the construct windows under a maximized tool window would be hidden too, and the map with them.
 */
export const hiddenWhilePicking = (kind: string): boolean => kind !== 'sequence' && kind !== 'design'

export interface DocWindowsApi<D extends DocWindowState> {
  docs: D[]
  setDocs: React.Dispatch<React.SetStateAction<D[]>>
  /** DERIVED from the stack (`frontWindowId`) — never assigned. See issue #133. */
  focusedId: string | null
  /** Merge a partial update into one window. */
  patch: (id: string, p: Partial<D>) => void
  /** Raise a window to the top of the stack — which IS giving it focus (issue #133). */
  focus: (id: string) => void
  toggleMaximize: (id: string) => void
  toggleMinimize: (id: string) => void
  /** Monotonic id source for new windows ("doc-1", "doc-2", …). */
  nextDocId: () => string
  /** The next stacking order value — a window created with it lands on top. */
  nextZ: () => number
}

export function useDocWindows<D extends DocWindowState>(): DocWindowsApi<D> {
  const [docs, setDocs] = useState<D[]>([])
  const nextId = useRef(1)
  const topZ = useRef(0)

  // Issue #133: "the window that is counted as selected is not the one in the foreground". It was
  // a SECOND piece of state beside `z`, and three operations moved one without the other — closing
  // the front window refocused by ARRAY order (the last one created), minimizing the focused window
  // left focus on it, and un-maximizing could re-minimize it. Every one of those put a construct on
  // screen while the top bar acted on a different one, up to and including Save writing the file
  // nobody was looking at (measured in the packaged 2.2.0 build,
  // `dev/harness/front-window-vs-focus.cjs`).
  //
  // Deriving it means no operation can split the two — the class of bug is gone rather than the
  // three instances of it. Same reasoning as a project rule for selection+keyboard focus: a state
  // that must consist of two agreeing parts is expressed ONCE.
  const focusedId = useMemo(() => frontWindowId(docs), [docs])

  const patch = (id: string, p: Partial<D>) => setDocs((ds) => ds.map((d) => (d.id === id ? { ...d, ...p } : d)))

  // FB-36: maximize remembers the pre-maximize `minimized` state; un-maximize restores it. Both
  // the maximize button/double-click AND the FB-30 title-drag-off-the-top go through here, so
  // tearing a window off the top returns it to exactly its prior state.
  const toggleMaximize = (id: string) => setDocs((ds) => ds.map((d) => (d.id !== id ? d : maximizeToggled(d))))

  // Reads the CURRENT list through the updater rather than the `docs` closure: minimize can be
  // triggered from a handler that captured an older render.
  const toggleMinimize = (id: string) =>
    setDocs((ds) =>
      ds.map((d) => {
        if (d.id !== id) return d
        return minimizeToggled(d)
      }),
    )

  // Raising and un-minimizing together, in one dispatch: focus is the top of the visible stack, so
  // "focus a minimized window" has to mean "show it again" or the request would set focus to a
  // window with nothing on screen.
  // A window that is ALREADY in front and shown is left as it is: the same list back means React skips the
  // render. Every mousedown inside a window calls this, and a new list re-rendered the whole Workspace and
  // every open editor on every caret click (performance review 04.11.2026).
  const focus = (id: string) => {
    setDocs((ds) => {
      const d = ds.find((x) => x.id === id)
      if (d && !d.minimized && frontWindowId(ds) === id) return ds
      topZ.current += 1
      const z = topZ.current
      return ds.map((x) => (x.id !== id ? x : raised(x, z)))
    })
  }

  const nextDocId = () => `doc-${nextId.current++}`
  const nextZ = () => (topZ.current += 1)

  return { docs, setDocs, focusedId, patch, focus, toggleMaximize, toggleMinimize, nextDocId, nextZ }
}

type MinMax = { minimized: boolean; maximized: boolean; restoreMaximized?: boolean; preMaxMinimized?: boolean }

/**
 * PURE — the maximize button (and the title drag off the top). The `minimized` state before maximizing is remembered and given back
 * on un-maximize, then FORGOTTEN: a flag left standing made a later Restore, after the window had been maximized again by another route
 * (minimize button, pill), drop it to its title strip instead of its floating size (whole-app review, workspace-windows-15).
 */
export function maximizeToggled<T extends MinMax>(d: T): T {
  return d.maximized
    ? { ...d, maximized: false, minimized: d.preMaxMinimized ?? false, preMaxMinimized: false }
    : { ...d, maximized: true, minimized: false, preMaxMinimized: d.minimized }
}

/** PURE — the minimize button: minimizing remembers a maximized state, restoring brings it back. */
export function minimizeToggled<T extends MinMax>(d: T): T {
  return d.minimized
    ? { ...d, minimized: false, maximized: !!d.restoreMaximized, restoreMaximized: false, ...(d.restoreMaximized ? { preMaxMinimized: false } : {}) }
    : { ...d, minimized: true, maximized: false, restoreMaximized: d.maximized }
}

/** PURE — bring to the front (pill click): un-minimizes, restoring a remembered maximized state. */
export function raised<T extends MinMax & { z: number }>(d: T, z: number): T {
  if (!d.minimized) return { ...d, z }
  const maximized = d.maximized || !!d.restoreMaximized
  return { ...d, z, minimized: false, maximized, restoreMaximized: false, ...(maximized ? { preMaxMinimized: false } : {}) }
}
