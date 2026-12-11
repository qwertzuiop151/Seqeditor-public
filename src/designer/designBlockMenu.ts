// The entries of the right-click menu of a sequence window that bring a selection, a feature or a part to a Designer block (issue #219, 29.11.2026).
// Built at the moment the menu opens, from the designs that are open then, so a menu never offers a block that is gone. Pure apart from the registry it reads
// (designBlockTargets).
import { openDesigns, waitingBlockNames } from './designBlockTargets'
import { familyTargetOf, openTargetAssemblyList } from '../tools/cloning/assemblyParts'

/** The entry that takes a range to Custom cloning: outside the window the entry names it (a reader cannot know that "assembly" is that window). */
export const ADD_TO_CUSTOM_CLONING_LABEL = 'Add to Custom cloning'
/** The entry that opens the blocks of the open designs. */
export const ADD_TO_BLOCK_LABEL = 'Add to Designer block'
/** Shown after the name of a block that holds a sequence already: choosing it replaces that sequence. */
export const FILLED_BLOCK_SUFFIX = ' (filled)'

/** An item of OVE's context menu (Blueprint): a label with an action, or a label with a submenu. */
export interface BlockMenuItem {
  text: string
  onClick?: () => void
  submenu?: BlockMenuItem[]
}

/**
 * The label of "Add to Custom cloning" now: while a block waits for a sequence, the entry says where the range goes, because it goes there and not to the list
 * of Custom cloning.
 */
export function addToCustomCloningLabel(): string {
  const waiting = waitingBlockNames()
  return waiting ? `Add to Designer block "${waiting.blockName}" (${waiting.designTitle})` : ADD_TO_CUSTOM_CLONING_LABEL
}

/**
 * "Add to Designer block": the blocks of every open design, in design order, each one click. One open design lists its blocks directly; several list one
 * submenu per design, under its title. Nothing when no open design has a block. `pick` receives the window key and the block id.
 */
export function designBlockMenuItems(pick: (designKey: string, blockId: string) => void): BlockMenuItem[] {
  const designs = openDesigns()
  if (!designs.length) return []
  const blocksOf = (d: (typeof designs)[number]): BlockMenuItem[] =>
    d.blocks.map((b) => ({ text: `${b.name}${b.filled ? FILLED_BLOCK_SUFFIX : ''}`, onClick: () => pick(d.key, b.id) }))
  const submenu = designs.length === 1 ? blocksOf(designs[0]) : designs.map((d) => ({ text: d.title, submenu: blocksOf(d) }))
  return [{ text: ADD_TO_BLOCK_LABEL, submenu }]
}

/** Both entries of a range, in the order they stand in the menu: the list (or the waiting block, or each member of an open Custom cloning family) first, then the Designer blocks. */
export function addToMenuItems(addToCustomCloning: (memberId?: string) => void, pick: (designKey: string, blockId: string) => void): BlockMenuItem[] {
  const waiting = waitingBlockNames()
  const open = !waiting ? openTargetAssemblyList() : null
  const fam = open ? familyTargetOf(open) : null
  const members = fam ? fam.getMembers() : []
  const cloningEntry: BlockMenuItem =
    members.length > 0
      ? {
          text: ADD_TO_CUSTOM_CLONING_LABEL,
          submenu: members.map((m) => ({ text: m.name, onClick: () => addToCustomCloning(m.id) })),
        }
      : { text: addToCustomCloningLabel(), onClick: () => addToCustomCloning() }
  return [cloningEntry, ...designBlockMenuItems(pick)]
}
