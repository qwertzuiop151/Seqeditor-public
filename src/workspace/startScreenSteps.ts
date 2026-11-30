// The numbered steps of the start screen (UI prototype f, 29.11.2026): only the steps still to do, in their order. A step that is done
// leaves the list, so the remaining ones renumber (1, 2, 3 as they remain); the first one carries the one blue action.
// With nothing left there is no list: the set-up screen (name field first, then the Folder and Oligo lists rows).
//   folder ... no plasmid folder chosen yet
//   open ..... no construct was ever opened by name (the recently-opened list is empty)
//   oligo .... no oligo list added (optional)

export type StartStep = 'folder' | 'open' | 'oligo'

/** Numbers belong to a sequence of required steps: when only the optional oligo table is left, it stands alone without a number. */
export function stepsAreNumbered(steps: readonly StartStep[]): boolean {
  return steps.some((s) => s !== 'oligo')
}

export function startSteps(s: { hasFolder: boolean; openedByName: boolean; hasList: boolean }): StartStep[] {
  const out: StartStep[] = []
  if (!s.hasFolder) out.push('folder')
  if (!s.openedByName) out.push('open')
  if (!s.hasList) out.push('oligo')
  return out
}
