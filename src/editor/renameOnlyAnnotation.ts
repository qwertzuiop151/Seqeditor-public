// The host side of the rename-only "Edit Feature" dialog. A read-only view (the junction lines of Custom cloning) shows OVE's own dialog on a
// double-click, with every field greyed out. Where the host can rename what a bar stands for (an oligo of a plan), it OFFERS the rename for that one
// bar before OVE opens the dialog; the fork's dialog (vendor/ove, patch "rename in a read-only view") asks `window.__seqEditorRenameOnlyAnnotation`
// for the bar it was opened on, makes the Name field and Save live and hands the new name to the offer. Nothing else in the dialog changes. The
// fork imports nothing from src/, hence the global. Pure apart from the module-level offer.

export interface RenameOffer {
  /** The id and name of the bar as the dialog's initial values carry them. */
  id: string
  name: string
  onRename: (name: string) => void
}

let offer: RenameOffer | null = null

/** Offer to rename this bar; replaces any earlier offer (one dialog at a time). */
export function offerRename(next: RenameOffer): void {
  offer = next
}

/** Take the offer back: a double-click on a bar that cannot be renamed, or the view going away. */
export function withdrawRename(): void {
  offer = null
}

/** The rename for the dialog opened on `initial`, only when that is the bar that was offered. */
export function renameOfferFor(initial: { id?: unknown; name?: unknown } | null | undefined): ((name: string) => void) | undefined {
  if (!offer || !initial) return undefined
  return String(initial.id ?? '') === offer.id && String(initial.name ?? '') === offer.name ? offer.onRename : undefined
}

export const RENAME_ONLY_GLOBAL = '__seqEditorRenameOnlyAnnotation'

export function installRenameOnlyBridge(): void {
  if (typeof window === 'undefined') return
  ;(window as unknown as Record<string, typeof renameOfferFor>)[RENAME_ONLY_GLOBAL] = renameOfferFor
}
