// "Add to Custom cloning" and "Add to Designer block" from a row of Search library (issue #219, 29.11.2026, his wish: add a feature or another result directly from the result list).
// A row names a stretch of a file of the picked folders. The part is made from the FILE, read when the row is used (the file is the truth, a project rule), by the one function every
// part is made by (`partOfSequenceData`: the bases, the annotations of the source inside the stretch, the construct as the PCR template) and placed by the one pair of functions every
// part is placed by (`addPartToAssembly`, `addPartToBlock`): the same route as the right-click menu of a map, nothing of it written a second time.
import { readFolderFile, type QuickOpenFolder } from '../io/quickOpen'
import { parseSequenceFile } from '../io/parseSequenceFile'
import { fileErrorText } from '../io/fileErrorText'
import { selectedBases } from '../util/rangeGeometry'
import { addPartToAssembly, addPartToBlock, partOfSequenceData, replacePartInAssembly, type TakenPart } from '../tools/cloning/addToAssembly'
import type { FlatHit, SearchMode } from './librarySearch'

/**
 * The stretch a hit stands for, as the range of a part: 0-based inclusive (the hits are 1-based), an origin-spanning hit keeps `end < start`. A feature hit names the range after the
 * feature, so the part carries its name; a hit on a motif or a peptide names no feature (the label is the motif itself).
 */
export function rangeOfHit(hit: Pick<FlatHit, 'start' | 'end' | 'label'>, mode: SearchMode): { start: number; end: number; name?: string } {
  return { start: hit.start - 1, end: hit.end - 1, name: mode === 'feature' ? hit.label : undefined }
}

/** What a failed make says: the row shows a stretch of the index, and the file no longer holds the same bases there. */
export const STALE_HIT_MESSAGE = 'The file has changed since the folders were scanned. Rescan to update the results.'

/**
 * The part a hit gives: the file of the hit is read and parsed again (as Open does), and the part is made of the record the way a part of an open window is. Null, with nothing made, where the file
 * no longer holds at the hit what the index holds there (a file edited since the scan): the stretch is compared base for base, so a part is never cut from the wrong place in silence.
 */
export async function partOfLibraryHit(folder: QuickOpenFolder, hit: FlatHit, mode: SearchMode): Promise<TakenPart | null> {
  const file = await readFolderFile(folder, hit.record.rel)
  const parsed = await parseSequenceFile(file)
  const range = rangeOfHit(hit, mode)
  const taken = partOfSequenceData(parsed, hit.record.displayName, range)
  if (!taken) return null
  if (taken.input.sequence !== selectedBases(hit.record.sequence, range).toUpperCase()) return null
  return taken
}

async function withPartOfHit(folders: QuickOpenFolder[], hit: FlatHit, mode: SearchMode, place: (taken: TakenPart) => void): Promise<void> {
  const folder = folders[hit.record.folderIdx]
  if (!folder) {
    window.toastr?.warning('The folder of this result is no longer in the list.', 'Search library')
    return
  }
  try {
    const taken = await partOfLibraryHit(folder, hit, mode)
    if (!taken) {
      window.toastr?.warning(STALE_HIT_MESSAGE, 'Search library')
      return
    }
    place(taken)
  } catch (err) {
    window.toastr?.error(fileErrorText(err, 'read'), 'Could not read file')
  }
}

/** "Add to Custom cloning" on a result row (into the block that waits for a sequence, or the chosen family member where a family is open). */
export function addHitToAssembly(folders: QuickOpenFolder[], hit: FlatHit, mode: SearchMode, memberId?: string): Promise<void> {
  return withPartOfHit(folders, hit, mode, (taken) => addPartToAssembly(taken, memberId))
}

/** "Add to Designer block" on a result row: the block the user chose. */
export function addHitToBlock(folders: QuickOpenFolder[], hit: FlatHit, mode: SearchMode, designKey: string, blockId: string): Promise<void> {
  return withPartOfHit(folders, hit, mode, (taken) => addPartToBlock(taken, designKey, blockId))
}

/** "Replace part in Custom cloning" on a result row: replaces the chosen part (or family member's part) in place with this hit's construct source and annotations (issue #256). */
export function replaceHitInAssembly(folders: QuickOpenFolder[], hit: FlatHit, mode: SearchMode, partId: string, memberId?: string): Promise<void> {
  return withPartOfHit(folders, hit, mode, (taken) => replacePartInAssembly(taken, partId, memberId))
}
