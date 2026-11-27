// FB-18 Designer — Phase 3: save/load the native `.seqdesign` format, plus the CORE
// GenBank-of-N's bridge (each box → a feature over an N-filled region so a finished
// design opens straight in the real editor and the N-blocks get replaced with real
// sequence). See docs/plans/SeqEditor_Designer_Spec.md decisions 1–2.
//
// Split so the mapping logic is pure/unit-testable: `designToJson`/`jsonToDesign` and
// `designToSkeletonSequence` take data → data; only the `save*`/`open*` wrappers touch
// the DOM (file-saver / File System Access API) and bio-parsers' serializer.
import { downloadText } from '../io/download'
import { saveTextAs, isNativeTarget, nativeSave, type AskName, type SaveTarget } from '../io/saveTextAs'
import { jsonToGenbank } from '@teselagen/bio-parsers'
import { DESIGN_VERSION, type Design, type DesignBox, type Direction } from './designTypes'
import { clampLength, colorForIndex, newBoxId } from './designModel'

export const SEQDESIGN_EXT = '.seqdesign'

// Proportional visual-length → placeholder N-count. LINEAR so relative sizes survive
// the export: a box twice as wide gets twice as many N's (author decision 2026-07-15).
// 1 abstract unit → 1 placeholder base. The bases are N (clearly not real sequence).
export const N_PER_UNIT = 1

// --- filename ---

export function filenameForDesign(design: Design, ext: string): string {
  const base = (design.title || '').trim() || 'Untitled_design'
  return `${base}.${ext.replace(/^\./, '')}`
}

// --- .seqdesign JSON round-trip ---

export function designToJson(design: Design): string {
  return JSON.stringify({ designVersion: DESIGN_VERSION, title: design.title, boxes: design.boxes }, null, 2)
}

function asDirection(v: unknown): Direction | undefined {
  return v === 'forward' || v === 'reverse' || v === 'none' ? v : undefined
}

// A block's id is a key of THIS session (designModel.newBoxId counts from 1 in every session), so
// the id stored in a file is never taken over: a file saved in an earlier session holds box-1,
// box-2, ..., and the first block added after loading it would be box-1 again. Rename, resize and
// delete address a block by id and then hit both (whole-app review 22.11.2026). Every loaded block
// gets a fresh id from the same counter that new blocks use.
function normalizeBox(raw: unknown, index: number): DesignBox {
  const b = (raw ?? {}) as Record<string, unknown>
  const box: DesignBox = {
    id: newBoxId(),
    name: typeof b.name === 'string' ? b.name : `Box ${index + 1}`,
    length: typeof b.length === 'number' && Number.isFinite(b.length) ? clampLength(b.length) : clampLength(0),
  }
  if (typeof b.type === 'string' && b.type) box.type = b.type
  const dir = asDirection(b.direction)
  if (dir) box.direction = dir
  if (typeof b.color === 'string' && b.color) box.color = b.color
  if (typeof b.note === 'string' && b.note) box.note = b.note
  return box
}

// Parse + VALIDATE a .seqdesign document. Throws a user-facing message on anything
// that isn't a version-1 design, so the open path can reject loudly.
export function jsonToDesign(text: string): Design {
  let raw: unknown
  try {
    raw = JSON.parse(text)
  } catch {
    throw new Error('Invalid .seqdesign file (JSON error).')
  }
  if (!raw || typeof raw !== 'object') throw new Error('Invalid .seqdesign file.')
  const obj = raw as Record<string, unknown>
  if (obj.designVersion !== DESIGN_VERSION) {
    throw new Error(`Unsupported design version ${String(obj.designVersion)} (expected ${DESIGN_VERSION}).`)
  }
  if (!Array.isArray(obj.boxes)) throw new Error('The design file contains no blocks.')
  return {
    designVersion: DESIGN_VERSION,
    title: typeof obj.title === 'string' ? obj.title : 'Untitled design',
    boxes: obj.boxes.map(normalizeBox),
  }
}

// --- GenBank-of-N's skeleton (CORE bridge) ---

// A minimal bio-parsers/OVE sequenceData: an N-filled sequence with one contiguous
// feature per box (in order). Pure — no serializer, no DOM — so the box→feature/N-count
// mapping is unit-testable.
export interface SkeletonSequence {
  name: string
  circular: boolean
  sequence: string
  features: {
    id: string
    name: string
    type: string
    start: number // 0-based inclusive
    end: number // 0-based inclusive
    strand: 1 | -1
    color: string
    notes: Record<string, string[]>
  }[]
}

export function designToSkeletonSequence(design: Design): SkeletonSequence {
  const features: SkeletonSequence['features'] = []
  let cursor = 0
  design.boxes.forEach((box, i) => {
    const span = Math.max(1, Math.round(box.length * N_PER_UNIT))
    const start = cursor
    const end = cursor + span - 1 // inclusive
    features.push({
      id: box.id,
      name: box.name || `Box ${i + 1}`,
      type: (box.type ?? '').trim() || 'misc_feature',
      start,
      end,
      strand: box.direction === 'reverse' ? -1 : 1,
      color: box.color ?? colorForIndex(i),
      notes: box.note ? { note: [box.note] } : {},
    })
    cursor += span
  })
  return {
    name: (design.title || '').trim() || 'design',
    circular: false,
    sequence: 'N'.repeat(cursor),
    features,
  }
}

export function designToGenbankSkeleton(design: Design): string {
  return jsonToGenbank(designToSkeletonSequence(design), {}) as string
}

// --- side-effecting wrappers (the only DOM sinks) ---

// .seqdesign is JSON, so default the mime to JSON here (downloadText defaults to plain
// text); the GenBank skeleton export passes text/plain explicitly.
function download(text: string, filename: string, mime = 'application/json;charset=utf-8'): void {
  downloadText(text, filename, mime)
}

// Save (^S): quick download of the native .seqdesign JSON.
export function saveDesign(design: Design): void {
  download(designToJson(design), filenameForDesign(design, SEQDESIGN_EXT))
}

// A minimal FileSystemFileHandle (File System Access API): enough to write to it again later
// WITHOUT re-prompting — that is what makes plain Save different from Save-As (FB-38).
export interface DesignFileHandle {
  readonly name?: string
  createWritable: () => Promise<{ write: (data: BlobPart) => Promise<void>; close: () => Promise<void> }>
}
/** Strip the .seqdesign extension → the design's display name. */
function designBaseName(fileName: string): string {
  return fileName.replace(new RegExp(`\\${SEQDESIGN_EXT}$`, 'i'), '').trim()
}

async function writeToHandle(handle: DesignFileHandle, text: string): Promise<void> {
  const writable = await handle.createWritable()
  await writable.write(text)
  await writable.close()
}

// The native (Electron) save bridge and the target types are shared with the GenBank save path
// (io/saveTextAs) — the File System Access API is unreliable in this Electron build (same reason
// quick-open went native, FB-27), so both prefer a real main-process path.
/** Where a saved design lives so plain Save can rewrite it with no prompt. */
export type DesignSaveTarget = SaveTarget

export interface SaveAsResult {
  /** Where the file was saved, so a later plain Save writes in place with no prompt (null only when
   *  we fell back to a browser blob download, which yields no reusable target). */
  handle: DesignSaveTarget | null
  /** The chosen BASE name (no extension) — the caller renames the design to it (FB-38). */
  baseName: string
}

// Save As: ALWAYS prompts for a location. The ladder (native dialog -> FS Access -> prompt +
// blob download) lives in io/saveTextAs; only the .seqdesign specifics are here.
export async function saveAsDesign(design: Design, askName?: AskName): Promise<SaveAsResult | null> {
  // THE FILE CARRIES THE NAME IT IS SAVED UNDER. Save As renames the design to the chosen base name;
  // the text used to be made before the dialog, with the OLD title, and the window was renamed only
  // afterwards: PlanB.seqdesign held the title "PlanA", reopened as "PlanA" and offered
  // "PlanA.seqdesign" on its first save (whole-app review 22.11.2026).
  const res = await saveTextAs((savedName) => designToJson(designUnderFileName(design, savedName)), {
    suggestedName: filenameForDesign(design, SEQDESIGN_EXT),
    description: 'SeqEditor Design',
    accept: { 'application/json': [SEQDESIGN_EXT] },
    ensureExt: (name) => (name.toLowerCase().endsWith(SEQDESIGN_EXT) ? name : `${name}${SEQDESIGN_EXT}`),
    askName,
  })
  if (!res) return null
  // The designer identifies a document by its BASE name (no extension) -- that is the only
  // difference from the sequence side, which keeps the full file name.
  return { handle: res.target, baseName: designBaseName(res.name) }
}

/** The design as it is written under a file name: titled with the file's base name. */
export function designUnderFileName(design: Design, fileName: string): Design {
  const title = designBaseName(fileName)
  return title ? { ...design, title } : design
}

// Plain Save: write to an ALREADY-CHOSEN target with NO prompt (the difference from Save-As).
// Returns false if the target is unusable (e.g. permission lost) so the caller can fall back to Save-As.
export async function saveDesignToHandle(target: DesignSaveTarget, design: Design): Promise<boolean> {
  try {
    if (isNativeTarget(target)) {
      const nb = nativeSave()
      if (!nb) return false
      await nb.writeFile(target.nativePath, designToJson(design))
    } else {
      await writeToHandle(target, designToJson(design))
    }
    window.toastr?.success('Saved.', 'Save')
    return true
  } catch {
    return false
  }
}

/**
 * The Save and Save As of one design window, as the workspace calls them. Both resolve to whether a
 * FILE WAS WRITTEN: false when the dialog was cancelled or the write failed. The workspace closes a
 * window and marks it clean on true only, so a promise without a value here meant that cancelling
 * the dialog closed the window with the edits lost (whole-app review 22.11.2026).
 */
export interface DesignSaveApi {
  save: () => Promise<boolean>
  saveAs: () => Promise<boolean>
}

/** What a design save did: `written` is the answer for the caller, `handle` and `baseName` are what the window remembers. */
export interface DesignSaveOutcome {
  written: boolean
  /** Where the next plain Save writes without asking (null: nowhere remembered). */
  handle: DesignSaveTarget | null
  /** The name chosen in a dialog (no extension); null when no dialog named the file. */
  baseName: string | null
}

/** Save As for a design window: always asks. Not written when the dialog is cancelled or the write fails. */
export async function saveDesignAsOutcome(design: Design, askName?: AskName): Promise<DesignSaveOutcome> {
  const res = await saveAsDesign(design, askName)
  return res ? { written: true, handle: res.handle, baseName: res.baseName } : { written: false, handle: null, baseName: null }
}

/**
 * Plain Save for a design window: writes to the remembered target without asking; with no target
 * (the first save of a session) or one that cannot be written any more, it asks once like Save As.
 */
export async function saveDesignOutcome(design: Design, remembered: DesignSaveTarget | null, askName?: AskName): Promise<DesignSaveOutcome> {
  if (remembered && (await saveDesignToHandle(remembered, design))) return { written: true, handle: remembered, baseName: null }
  return saveDesignAsOutcome(design, askName)
}

/**
 * The design branch of the workspace's save: through the window's own Save API when the window has
 * registered one, through the raw savers otherwise. Resolves to whether a file was written.
 */
export async function saveDesignWindow(api: DesignSaveApi | undefined, design: Design | undefined, as: boolean, askName?: AskName): Promise<boolean> {
  if (api) return as ? api.saveAs() : api.save()
  if (!design) return false
  if (as) return (await saveDesignAsOutcome(design, askName)).written
  saveDesign(design)
  return true
}

// Export the GenBank skeleton (.gb) — the bridge into the real editor.
export function exportDesignGenbank(design: Design): void {
  download(designToGenbankSkeleton(design), filenameForDesign(design, 'gb'), 'text/plain;charset=utf-8')
}

// Read + parse a dropped/picked .seqdesign file. Rejects other extensions loudly.
export async function readDesignFile(file: File): Promise<Design> {
  if (!file.name.toLowerCase().endsWith(SEQDESIGN_EXT)) {
    throw new Error(`Not a ${SEQDESIGN_EXT} file: ${file.name}`)
  }
  return jsonToDesign(await file.text())
}
