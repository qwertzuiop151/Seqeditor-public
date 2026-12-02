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
  /** Set where the part is NOT written into the product as a feature named after its plasmid (the annotation of the plasmid stands for it). Absent = written. */
  unmarked?: boolean
  /** The concentration of this plasmid's stock in ng/uL as the user stated it, for the pipetting volumes. Absent = not stated (the window takes 100 ng/uL). */
  conc?: number
  /** Set on the ONE plasmid the user named as the backbone of the reaction. Absent on every other; where none is set, the ring names it (reactionPieces.ts). */
  backbone?: boolean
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

/** The ids of the chosen parts whose plasmid is not written as a feature of its own, as the records of a set with these folders carry them. */
export function unmarkedIdsOfChosen(chosen: readonly ChosenPart[], folders: readonly string[]): Set<string> {
  return new Set(idsOfChosen(chosen.filter((c) => c.unmarked), folders))
}

/** The list with the switch of the part of this id set (an id that names no chosen part leaves the list as it is). */
export function withMarkingOf(list: readonly ChosenPart[], id: string, folders: readonly string[], unmarked: boolean): ChosenPart[] {
  const part = chosenOfId(id, folders)
  if (!part) return [...list]
  return list.map((c) => {
    if (!same(c, part)) return c
    const { unmarked: _was, ...rest } = c
    return unmarked ? { ...rest, unmarked: true } : rest
  })
}

/** The list with the part of this id added (once); `unmarked`: the setting of the list says its parts are not written as features of their own ("Annotate parts" off), and a part added now follows it. */
export function withChosen(list: readonly ChosenPart[], id: string, folders: readonly string[], unmarked = false): ChosenPart[] {
  const part = chosenOfId(id, folders)
  return part && !list.some((c) => same(c, part)) ? [...list, unmarked ? { ...part, unmarked: true } : part] : [...list]
}

/** The switch of each chosen part, in the order they were chosen (true = not written as a feature named after its plasmid): what the state of the button "Annotate parts" is made from. */
export const unmarkedFlagsOfChosen = (chosen: readonly ChosenPart[]): boolean[] => chosen.map((c) => !!c.unmarked)

/** The list with every part switched the same way (the button "Annotate parts": `unmarked` true = none of them is written as a feature named after its plasmid). */
export function withAllMarkingOf(list: readonly ChosenPart[], unmarked: boolean): ChosenPart[] {
  return list.map((c) => {
    const { unmarked: _was, ...rest } = c
    return unmarked ? { ...rest, unmarked: true } : rest
  })
}

/** The list without the part of this id. */
export function withoutChosen(list: readonly ChosenPart[], id: string, folders: readonly string[]): ChosenPart[] {
  const part = chosenOfId(id, folders)
  return part ? list.filter((c) => !same(c, part)) : [...list]
}

/** The stocks the user stated, in ng/uL by the id the window's lists carry the plasmid under; a part whose folder is not in the set has none, and neither has one whose stock is not a positive number. */
export function concsOfChosen(chosen: readonly ChosenPart[], folders: readonly string[]): Map<string, number> {
  const out = new Map<string, number>()
  for (const c of chosen) {
    if (typeof c.conc !== 'number' || !(c.conc > 0) || !Number.isFinite(c.conc)) continue
    const [id] = idsOfChosen([c], folders)
    if (id !== undefined) out.set(id, c.conc)
  }
  return out
}

/** The id of the plasmid the user named as the backbone (the first, where a damaged file names several), or null. */
export function backboneIdOfChosen(chosen: readonly ChosenPart[], folders: readonly string[]): string | null {
  return idsOfChosen(chosen.filter((c) => c.backbone), folders)[0] ?? null
}

/** The list with the stock of the part of this id stated (`conc`) or taken away again (null); an id that names no chosen part leaves the list as it is. */
export function withConcOf(list: readonly ChosenPart[], id: string, folders: readonly string[], conc: number | null): ChosenPart[] {
  const part = chosenOfId(id, folders)
  if (!part) return [...list]
  return list.map((c) => {
    if (!same(c, part)) return c
    const { conc: _was, ...rest } = c
    return conc === null ? rest : { ...rest, conc }
  })
}

/** The list with the part of this id named as the backbone, and no other (`on` false takes the name away again); an id that names no chosen part leaves the list as it is. */
export function withBackboneOf(list: readonly ChosenPart[], id: string, folders: readonly string[], on = true): ChosenPart[] {
  const part = chosenOfId(id, folders)
  if (!part) return [...list]
  return list.map((c) => {
    const { backbone: _was, ...rest } = c
    return on && same(c, part) ? { ...rest, backbone: true } : rest
  })
}
