// A choice among a few named options drawn as a row of buttons (a segmented control: Suggested | Manual, Feature | Sequence | Protein,
// window 50 | 100 | 200 …).
//
// A project rule (decided 28.11.2026): blue (bp3-intent-primary) means ONE thing, the one next required step of the module, and it moves
// with the state. The chosen option of such a row was blue too, so a window showed two or three blues that meant "selected", not "press
// this next". The chosen option is now shown by FORM (the pressed button, bp3-active, and a heavier label), as #54 asks for any state
// ("ein Zustand wird ueber Wort und Form gezeigt, nie allein ueber Farbe"). One definition for every such row (#57). UI prototype R61.
export function segmentButtonClass(selected: boolean, size: 'small' | 'normal' = 'small'): string {
  return `bp3-button${size === 'small' ? ' bp3-small' : ''} app-segment${selected ? ' bp3-active' : ''}`
}
