// The windows of a tool that are DOCUMENTS of their own: a saved Custom cloning window (`.seqcloning`), a saved Golden Gate window (`.seqgoldengate`) and a saved alignment (`.seqaln`).
// Each is written by Save / Save as / Ctrl+S, opened again by File > Open, a drop or Quick-open, asks before it is closed over unsaved work, and is excluded from every walk over constructs
// (io/fileTypes.ts `isSequenceFile`). One mechanism for the three, no second copy of it per kind: the window registers what the Workspace needs through
// `registerToolDocument`, and the Workspace saves, opens and guards every kind through the same functions, asking the table `TOOL_DOCUMENT_FILES` for what is particular to a kind.
//
// Pure: no React, no store. The registry is keyed by the window's PAYLOAD object (the one object both sides hold: the Workspace keeps it in `toolPayloads`, the view receives it as a prop), so
// neither needs the other's ids; a WeakMap, so a closed window's entry goes with its payload. The alignment window keeps its own registry (align/alignSessionRegistry.ts, which is older); this file
// reads it through an adapter, so the Workspace asks ONE function (`toolDocumentOf`) for every kind.
import { ALIGN_SESSION_EXT, alignSessionSnapshot, serializeAlignSession } from '../align/alignSession'
import { alignSessionOf } from '../align/alignSessionRegistry'
import type { DocSnapshot } from './describeChanges'
import { CLONING_EXT, GOLDEN_GATE_EXT } from '../io/fileTypes'
import { productFileName } from '../tools/goldengate/assemble'
import { MODULAR_CLONING_TITLE } from '../tools/goldengate/moduleName'

/** What a savable tool window gives the Workspace. Every method reads the window as it is NOW (the window keeps a ref that every render refreshes), never as it was when it registered. */
export interface ToolDocument {
  /** The text of the file. */
  serialize(): string
  /** What the unsaved-changes comparison reads (workspace/useDirtyDocs): small, plain data, never the sequences themselves (it runs every 1.5 s over every open window of these kinds). */
  snapshot(): DocSnapshot
  /** Why there is nothing to save in the window right now, or null. Said on the disabled Save control and in the answer to Ctrl+S (a disabled control carries its reason, a project rule). */
  emptyReason(): string | null
  /** The file name the window would like to be saved as (without extension), or null for the title of the window. */
  suggestedBaseName?(): string | null
  /** Resolves once the window shows a finished state: a plan that is still being made is waited for, so a file never holds a plan that belongs to the parts before the last change. Absent: always. */
  settled?(): Promise<void>
}

const documents = new WeakMap<object, ToolDocument>()
let onRegister: ((payload: object) => void) | null = null
const changeListeners = new Set<() => void>()

/** The window registers itself under its payload; returns the way to take it out again. Registering is the moment the window's content exists, and so the moment the Workspace records the clean baseline. */
export function registerToolDocument(payload: object, doc: ToolDocument): () => void {
  documents.set(payload, doc)
  onRegister?.(payload)
  return () => {
    if (documents.get(payload) === doc) documents.delete(payload)
  }
}

/** The Workspace's hook into registrations (one listener: there is one Workspace). */
export function onToolDocumentRegistered(fn: ((payload: object) => void) | null): void {
  onRegister = fn
}

/** A window says that what it holds has changed (a part added, a plasmid chosen, a name typed): the Workspace asks again whether Save is possible and whether the window holds unsaved work. */
export function notifyToolDocumentChanged(): void {
  for (const fn of Array.from(changeListeners)) fn()
}

/** Tell `fn` whenever a window of these kinds says that it changed; returns the way to stop. */
export function subscribeToolDocumentChanges(fn: () => void): () => void {
  changeListeners.add(fn)
  return () => changeListeners.delete(fn)
}

/** The document of the window that holds `payload`, or null where it is none of these kinds or has not registered yet. */
export function toolDocumentOf(payload: unknown): ToolDocument | null {
  if (!payload || typeof payload !== 'object') return null
  const own = documents.get(payload)
  if (own) return own
  // the alignment window registers with its own registry: the same five answers, from its session as it is now
  if (!alignSessionOf(payload)) return null
  const session = () => alignSessionOf(payload)!
  return {
    serialize: () => serializeAlignSession(session()),
    snapshot: () => alignSessionSnapshot(session()),
    emptyReason: () => (session().reads.length ? null : 'The alignment contains no reads.'),
  }
}

/** What is particular to one kind of savable tool window: its file type and the names it is offered. */
export interface ToolDocumentFile {
  /** The kind of the window (`tool.resultKind`). */
  kind: string
  /** The extension, without the dot. */
  ext: string
  /** The file type as the dialog names it (the Save as type list). */
  dialogLabel: string
  /** The type as the browser's file picker names it (the web build). */
  description: string
  /** The name a window titled `title` is offered under, extension included; `base` is the window's own wish (`ToolDocument.suggestedBaseName`). */
  suggestedName: (title: string, base: string | null) => string
}

const nameOrTitle = (base: string | null, title: string, untitled: string, ext: string): string => `${productFileName(base ?? '', title === untitled ? untitled : title)}.${ext}`

export const TOOL_DOCUMENT_FILES: readonly ToolDocumentFile[] = [
  {
    kind: 'align-reads',
    ext: ALIGN_SESSION_EXT,
    dialogLabel: 'SeqEditor alignment',
    description: 'SeqEditor alignment',
    // A new window is titled "Alignment: pDC070.gbk"; offering that as a file name gave "Alignment: pDC070.gbk.seqaln" (newcomer audit 2026-10-10). The construct leads, no inner extension, no
    // punctuation. A window reopened from a file already carries its file name. The prefix is the title alignTool.tsx gives the window: change both together.
    suggestedName: (title) => {
      const fromTitle = /^Alignment: (.+)$/.exec(title)
      return `${fromTitle ? `${fromTitle[1].replace(/\.[^.]+$/, '')}_alignment` : title}.${ALIGN_SESSION_EXT}`
    },
  },
  {
    kind: 'custom-cloning',
    ext: CLONING_EXT.slice(1),
    dialogLabel: 'SeqEditor Custom cloning',
    description: 'SeqEditor Custom cloning',
    suggestedName: (title, base) => nameOrTitle(base, title, 'Custom cloning', CLONING_EXT.slice(1)),
  },
  {
    kind: 'golden-gate',
    ext: GOLDEN_GATE_EXT.slice(1),
    dialogLabel: `SeqEditor ${MODULAR_CLONING_TITLE}`,
    description: `SeqEditor ${MODULAR_CLONING_TITLE}`,
    suggestedName: (title, base) => nameOrTitle(base, title, MODULAR_CLONING_TITLE, GOLDEN_GATE_EXT.slice(1)),
  },
]

/** What is particular to the kind of window, or undefined for a kind that is no document of its own. */
export const toolDocumentFileOfKind = (kind: string): ToolDocumentFile | undefined => TOOL_DOCUMENT_FILES.find((f) => f.kind === kind)

/** The kind of window a file of this name opens as, or undefined where it opens as something else (a construct, a design). */
export function toolDocumentFileOfName(fileName: string): ToolDocumentFile | undefined {
  const lower = fileName.toLowerCase()
  return TOOL_DOCUMENT_FILES.find((f) => lower.endsWith(`.${f.ext}`))
}

/** True for the kinds of window that are documents of their own: they have no OVE slice, so the unsaved-work comparison is polled for them. */
export const isToolDocumentKind = (kind: string): boolean => toolDocumentFileOfKind(kind) !== undefined
