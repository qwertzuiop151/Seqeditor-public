// The parts the user chose in the Golden Gate window, kept by what identifies the FILE (the folder it lies in and its path there) and not by the id the index gives the
// record (`recordId`, "1:pTag.gb"), whose first half is the folder's NUMBER in the folder set. That number means another folder, or none, as soon as a folder is removed
// (whole-app review stage 2, gg-01 = ggB-04): the chosen part of the folder that was left vanished ("No parts selected.") or became the file of the same name in another
// folder. The ids the window's lists work with are made from the chosen parts and the folders of the records at hand, so they always name the file that was chosen.
import { fileOfId, idOfFile } from '../../search/librarySearch'

export interface ChosenPart {
  /** The identity of the folder (`folderKey`: its path where there is one, else its name). */
  folder: string
  /** The file's path in that folder. */
  rel: string
}

/** The chosen part an id stands for, where `folders` are the identities of the folders of the set the id was made for (in its order); null when the id names no folder of it. */
export function chosenOfId(id: string, folders: readonly string[]): ChosenPart | null {
  const file = fileOfId(id)
  const folder = file ? folders[file.folderIdx] : undefined
  return file && folder !== undefined ? { folder, rel: file.rel } : null
}

/** The ids of the chosen parts as the records of a set with these folders carry them, in the order they were chosen; a part whose folder is not in the set has none. */
export function idsOfChosen(chosen: readonly ChosenPart[], folders: readonly string[]): string[] {
  return chosen.flatMap((c) => {
    const at = folders.indexOf(c.folder)
    return at >= 0 ? [idOfFile(at, c.rel)] : []
  })
}

const same = (a: ChosenPart, b: ChosenPart) => a.folder === b.folder && a.rel === b.rel

/** The list with the part of this id added (once). */
export function withChosen(list: readonly ChosenPart[], id: string, folders: readonly string[]): ChosenPart[] {
  const part = chosenOfId(id, folders)
  return part && !list.some((c) => same(c, part)) ? [...list, part] : [...list]
}

/** The list without the part of this id. */
export function withoutChosen(list: readonly ChosenPart[], id: string, folders: readonly string[]): ChosenPart[] {
  const part = chosenOfId(id, folders)
  return part ? list.filter((c) => !same(c, part)) : [...list]
}
