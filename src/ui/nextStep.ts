// The look of a module button along the path through the module: of the buttons of a window ONLY THE ONE NEXT REQUIRED STEP carries the blue of the main action
// (bp3-intent-primary, #50, #54), and the blue moves with the state of the window (empty: "Add oligo table…"; list loaded: the action that is next; result: the button that carries
// it out). Every other button keeps the ordinary look, a disabled one too: a step that cannot be taken is not the next one. ONE definition for every module (#57).

/** The class list of a module button: the blue of the main action when `next`, the ordinary button look otherwise. `small` is the compact size of the tool windows and dialogs. */
export function stepButton(next: boolean, small = true): string {
  return `bp3-button${small ? ' bp3-small' : ''}${next ? ' bp3-intent-primary' : ''}`
}
