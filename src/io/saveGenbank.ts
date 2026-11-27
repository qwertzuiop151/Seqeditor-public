// The GenBank "Save" / "Save As" path — what the Export GenBank button and Ctrl+S route through.
//
// Formerly this POSTed to a Biopython backend (the "authoritative" exporter, because OVE's
// INTERNAL menu exporter drops /note, bug #607). That backend is gone: bio-parsers' `jsonToGenbank`
// (used by genbankTextOf) is itself lossless — it preserves multi-/note, /color, /gene,
// complement() strand, circular topology and origin-spanning features (verified 2026-07-11). So
// GenBank is built entirely client-side, which lets the app ship with no server.
//
// issue #33: plain Save should write BACK to the remembered location in one click (no picker). So
// Save-As returns a re-usable SAVE TARGET (an Electron path, or an FS-Access handle), and
// saveGenbankTo silently rewrites it. SAVE-04 still holds: writing only ever touches a target the
// USER chose (or the source file they opened), never a silent surprise write.
//
// The Save-As LADDER itself (native dialog → FS Access → prompt + download) is shared with the
// Designer's .seqdesign save in io/saveTextAs — it used to exist here and there in two copies.
// Only the GenBank specifics live in this file.
import { downloadText } from './download'
import { saveTextAs, isNativeTarget, nativeSave, type AskName, type SaveTarget } from './saveTextAs'
import { filenameFor, genbankTextOf } from './exportSequence'
import type { ExportableSequence } from './exportSequence'
import { fileErrorText } from './fileErrorText'

// Re-exported so the existing importers (Workspace, DocPane, tests) keep importing the save
// vocabulary from here, even though it is defined in saveTextAs now.
export { isNativeTarget, askForName, type AskName, type NativeFileTarget } from './saveTextAs'

/** Where a saved sequence lives so a later plain Save rewrites it with no prompt (issue #33). */
export type SeqSaveTarget = SaveTarget

// Save (^S) fallback: a plain lossless GenBank blob download under the current name (web build /
// no remembered target and no native bridge).
export function saveGenbank(sequenceData: ExportableSequence): void {
  downloadText(genbankTextOf(sequenceData), filenameFor(sequenceData, 'gb'))
}

/**
 * The file name to offer in a save dialog: the window's own name when there is one, the LOCUS only
 * as a fallback. Exported and pure so the rule is testable — it is the whole fix for "Save as
 * suggests the wrong file".
 */
export function suggestedFileName(sequenceData: ExportableSequence, baseName?: string): string {
  // A window that came from a `.sbd` is titled `name.sbd`. When it is saved as GenBank (the `.sbd`
  // writer refused a change), the offer is `name.gb`, not `name.sbd.gb`.
  const base = (baseName ?? '').trim().replace(/\.sbd$/i, '')
  if (!base) return filenameFor(sequenceData, 'gb')
  // A title may already carry the extension (Save As sets it from the chosen file name).
  return /\.(gb|gbk|genbank)$/i.test(base) ? base : `${base}.gb`
}

/** True if a path looks like a GenBank file we can rewrite in place (vs a .sbd/other source). */
export function isGenbankPath(p: string): boolean {
  return /\.(gb|gbk|genbank)$/i.test(p)
}

export interface SaveAsResult {
  /** Where it was saved, so a later plain Save writes in place with no prompt (null on a blob-download
   *  fallback, which yields no reusable target). */
  target: SeqSaveTarget | null
  /** The chosen file name (with extension) — the caller renames the window to it (issue #29). */
  name: string
}

/**
 * True for a path whose file is a BINARY construct format (SeqBuilder `.sbd`, SnapGene `.dna`, a Sanger trace `.ab1`). GenBank text written to such a path leaves a file
 * that neither this program nor the one that made it can open, so no text save may ever target one.
 */
export function isBinaryConstructPath(p: string): boolean {
  return /\.(sbd|dna|ab1)$/i.test(p)
}

/** Plain Save (issue #33): silently write the current GenBank to an already-known target. No prompt.
 *  Returns false if the target can't be written (caller then falls back to Save-As). A target that is
 *  a binary construct file is refused here, at the one place every plain GenBank save passes: a
 *  remembered `.sbd` path stays remembered after the `.sbd` writer refuses a change, and writing the
 *  GenBank text there destroyed the file while reporting "Saved." (whole-app review 22.11.2026). */
export async function saveGenbankTo(sequenceData: ExportableSequence, target: SeqSaveTarget): Promise<boolean> {
  if (isNativeTarget(target) && isBinaryConstructPath(target.nativePath)) return false
  const text = genbankTextOf(sequenceData)
  try {
    if (isNativeTarget(target)) {
      const nb = nativeSave()
      if (!nb) return false
      await nb.writeFile(target.nativePath, text)
    } else {
      const writable = await target.createWritable()
      await writable.write(text)
      await writable.close()
    }
    window.toastr?.success('Saved.', 'Save')
    return true
  } catch (err) {
    window.toastr?.error(fileErrorText(err, 'write'), 'Save failed')
    return false
  }
}

// Save As: ALWAYS prompts for a location.
//
// `askName` is the app's own prompt dialog (workspace/promptService). It is a PARAMETER rather
// than an import because this module is not a component and must stay callable from tests; the
// window.prompt fallback only runs when no dialog was handed in.
// `baseName` is the name the USER is looking at — the window title, i.e. the file they opened or
// the name they last saved under. Measured 2026-08-03: without it the suggestion came from
// `sequenceData.name`, which is the GenBank LOCUS, and in 153 of 188 real files the LOCUS is
// NOT the file name — 67 of them are called `plasmid`, 17 `sequence-415144-`. So Save As offered
// the name of some OTHER construct, typically the one saved just before (same LOCUS, different
// file). The LOCUS itself is deliberately left alone: it is file CONTENT, and rewriting it would
// change every saved file.
export async function saveAsGenbank(
  sequenceData: ExportableSequence,
  askName?: AskName,
  baseName?: string,
): Promise<SaveAsResult | null> {
  return saveTextAs(genbankTextOf(sequenceData), {
    suggestedName: suggestedFileName(sequenceData, baseName),
    description: 'GenBank',
    accept: { 'text/plain': ['.gb', '.gbk'] },
    ensureExt: (name) => (/\.(gb|gbk)$/i.test(name) ? name : `${name}.gb`),
    askName,
  })
}
