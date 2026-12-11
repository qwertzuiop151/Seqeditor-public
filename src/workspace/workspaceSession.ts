// Persists and restores the open workspace windows across app restarts (construct maps, saved tool documents, and unsaved Custom cloning / Designer windows).
// Pure storage helpers: reads/writes localStorage safely with size limits so an oversized draft never overflows storage or blocks startup.
import type { Design } from '../designer/designTypes'
import { readJSON, writeJSON } from '../util/localStore'

export const WORKSPACE_SESSION_KEY = 'seqeditor.workspaceSession.v1'

const MAX_SESSION_ENTRIES = 25
const MAX_DRAFT_CHARS = 1_500_000
const MAX_TOTAL_CHARS = 2_500_000

export type WorkspaceSessionEntry =
  | { kind: 'file'; path: string }
  | { kind: 'custom-cloning-draft'; title: string; text: string }
  | { kind: 'custom-cloning-open'; title: string }
  | { kind: 'design-draft'; title: string; design: Design }

export interface WorkspaceSession {
  entries: WorkspaceSessionEntry[]
  /** Index into `entries` of the window that was focused when saved (-1 if none). */
  activeIndex: number
}

const normPath = (p: string) => p.replace(/\\/g, '/').toLowerCase()

/** Builds a clean, deduplicated, size-bounded session snapshot from the currently open windows. */
export function buildWorkspaceSession(
  windows: readonly { id: string; kind: string; title: string }[],
  focusedId: string | null,
  read: {
    filePathOf: (id: string) => string | undefined
    cloningDraftOf: (id: string) => string | null
    designOf: (id: string) => Design | undefined
  },
): WorkspaceSession {
  const entries: WorkspaceSessionEntry[] = []
  const seenFiles = new Set<string>()
  let activeIndex = -1
  let totalChars = 0

  for (const w of windows) {
    if (entries.length >= MAX_SESSION_ENTRIES) break
    let entry: WorkspaceSessionEntry | null = null
    const path = read.filePathOf(w.id)?.trim()
    if (path) {
      const key = normPath(path)
      if (!seenFiles.has(key)) {
        seenFiles.add(key)
        entry = { kind: 'file', path }
      }
    } else if (w.kind === 'custom-cloning') {
      const text = read.cloningDraftOf(w.id)
      if (text && text.length <= MAX_DRAFT_CHARS && totalChars + text.length <= MAX_TOTAL_CHARS) {
        totalChars += text.length
        entry = { kind: 'custom-cloning-draft', title: w.title, text }
      } else {
        entry = { kind: 'custom-cloning-open', title: w.title }
      }
    } else if (w.kind === 'design') {
      const design = read.designOf(w.id)
      if (design) {
        const rough = JSON.stringify(design).length
        if (rough <= MAX_DRAFT_CHARS && totalChars + rough <= MAX_TOTAL_CHARS) {
          totalChars += rough
          entry = { kind: 'design-draft', title: w.title, design }
        }
      }
    }
    if (!entry) continue
    if (w.id === focusedId) activeIndex = entries.length
    entries.push(entry)
  }

  return { entries, activeIndex }
}

/** Saves the session to localStorage, or clears the key when no restorable windows remain. */
export function saveWorkspaceSession(session: WorkspaceSession): void {
  if (!session.entries.length) {
    try {
      localStorage.removeItem(WORKSPACE_SESSION_KEY)
    } catch {
      /* ignore */
    }
    return
  }
  writeJSON(WORKSPACE_SESSION_KEY, session)
}

/** Reads and validates the persisted workspace session, returning an empty session when absent or malformed. */
export function readWorkspaceSession(): WorkspaceSession {
  const raw = readJSON<unknown>(WORKSPACE_SESSION_KEY, null)
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return { entries: [], activeIndex: -1 }
  const obj = raw as { entries?: unknown; activeIndex?: unknown }
  if (!Array.isArray(obj.entries)) return { entries: [], activeIndex: -1 }
  const entries: WorkspaceSessionEntry[] = []
  for (const item of obj.entries) {
    if (!item || typeof item !== 'object') continue
    const e = item as Record<string, unknown>
    if (e.kind === 'file' && typeof e.path === 'string' && e.path.trim()) {
      entries.push({ kind: 'file', path: e.path })
    } else if (e.kind === 'custom-cloning-draft' && typeof e.title === 'string' && typeof e.text === 'string' && e.text.trim()) {
      entries.push({ kind: 'custom-cloning-draft', title: e.title, text: e.text })
    } else if (e.kind === 'custom-cloning-open' && typeof e.title === 'string') {
      entries.push({ kind: 'custom-cloning-open', title: e.title })
    } else if (e.kind === 'design-draft' && typeof e.title === 'string' && e.design && typeof e.design === 'object') {
      entries.push({ kind: 'design-draft', title: e.title, design: e.design as Design })
    }
    if (entries.length >= MAX_SESSION_ENTRIES) break
  }
  const activeIndex = typeof obj.activeIndex === 'number' && obj.activeIndex >= 0 && obj.activeIndex < entries.length ? obj.activeIndex : entries.length - 1
  return { entries, activeIndex }
}
