// A saved alignment window (`.seqaln`) — written and opened through the app's own Save / Save As /
// Open, like a sequence (2026-09-27: saved like an ordinary sequence, through the
// main buttons at the top left). The ported panel had its own "Save" button that downloaded a file
// nothing could open again; that button is gone.
//
// WHAT IS STORED: everything the window needs to come back exactly as it was, without the .ab1
// files and without the reference window being open — the reference (sequence, name, features,
// topology), every loaded read WITH its trace, which reads are ticked, and the alignment on screen
// with the reads it was computed from. The result is stored rather than recomputed: reopening
// should show what was saved, not what today's aligner would say, and it opens instantly.
//
// Pure: no React, no store. The window registers a getter (`alignSessionRegistry`) so the
// Workspace can ask it for its session without knowing its state.
import type { AlignPayload } from './view/AlignmentToolView'
import type { LoadedRead } from './loadReads'
import type { AlignResult } from './alignReads'

export const ALIGN_SESSION_EXT = 'seqaln'
const FORMAT = 'seqeditor-alignment'

export interface AlignSession {
  reference: Pick<AlignPayload, 'docTitle' | 'reference' | 'referenceName' | 'referenceFeatures' | 'circular'>
  reads: LoadedRead[]
  /** Ids of the ticked reads. */
  selected: string[]
  /**
   * The alignment on screen, and the reads (by id) it was computed from. `extraReads` are reads of
   * that alignment no longer in the list (removed after aligning): without them a reopened file drew
   * their rows with no trace (review 2026-11-03).
   */
  done: { readIds: string[]; result: AlignResult; extraReads?: LoadedRead[] } | null
}

interface AlignSessionFile extends AlignSession {
  format: typeof FORMAT
  version: 1
  savedAt: string
}

export function serializeAlignSession(s: AlignSession): string {
  const file: AlignSessionFile = { format: FORMAT, version: 1, savedAt: new Date().toISOString(), ...s }
  return JSON.stringify(file)
}

/**
 * Read a `.seqaln`. Throws with a sentence naming what was tested when the text is not one (a project
 * rule). Read ids are REPLACED by `newId()`: they were counted in the session that saved the
 * file, and a read added after reopening would otherwise get the same id as one already here.
 */
export function parseAlignSession(text: string, newId: () => string): AlignSession {
  let raw: unknown
  try {
    raw = JSON.parse(text)
  } catch {
    throw new Error('The file is not a .seqaln alignment.')
  }
  const f = raw as Partial<AlignSessionFile>
  if (f?.format !== FORMAT) throw new Error('The file is not a .seqaln alignment.')
  if (f.version !== 1) throw new Error(`The alignment was saved by a newer version (format ${String(f.version)}).`)
  if (!f.reference || typeof f.reference.reference !== 'string' || !Array.isArray(f.reads)) {
    throw new Error('The alignment file is incomplete (reference or reads missing).')
  }
  const ids = new Map<string, string>()
  const idOf = (old: string) => {
    let n = ids.get(old)
    if (!n) ids.set(old, (n = newId()))
    return n
  }
  const reads = f.reads.map((r) => ({ ...r, id: idOf(r.id) }))
  const done = f.done
    ? {
        readIds: f.done.readIds.map(idOf),
        result: { ...f.done.result, reads: f.done.result.reads.map((ra) => ({ ...ra, id: idOf(ra.id) })) },
        ...(f.done.extraReads?.length ? { extraReads: f.done.extraReads.map((r) => ({ ...r, id: idOf(r.id) })) } : {}),
      }
    : null
  return {
    reference: f.reference,
    reads,
    selected: (f.selected ?? []).filter((id) => ids.has(id)).map(idOf),
    done,
  }
}

/** What the close guard compares (dirty tracking, `workspace/describeChanges` AlignmentSnapshot):
 *  cheap ids only, never the traces. */
export function alignSessionSnapshot(s: AlignSession): { kind: 'alignment'; reads: string[]; selected: string[]; aligned: string[] | null } {
  return {
    kind: 'alignment',
    reads: s.reads.map((r) => r.id),
    selected: [...s.selected].sort(),
    aligned: s.done ? s.done.readIds : null,
  }
}
