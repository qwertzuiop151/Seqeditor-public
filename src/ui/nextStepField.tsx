// THE input field that is the next step (UI prototype 5, 28.11.2026; on a 4K screen at 175 % the 1 px blue frame of the name field and the
// Library search field read as a hairline, so the field did not read as the place to type).
//
// Where TYPING is the one next required step, the field reads unmistakably as "type here", strong but calm: a 3 px blue frame and
// a soft blue glow, a bright placeholder instead of the dim grey, the search glyph in blue, and an attached blue verb button at the right end
// ("Open", "Search"), so field and verb read as one control. It loses the strong look once something is typed or once it is not the next step.
// ONE definition for the start screen's name field, the bar's open field (when it is the next step) and the Search library query (#57):
// the wrapper class from `nextFieldClass`, the classes `app-next-field__glyph` / `app-next-field__input` on the glyph and the input, and
// `NextFieldGo` for the verb. The look itself is one rule block in src/index.css ("THE INPUT FIELD THAT IS THE NEXT STEP").
import type { MouseEvent } from 'react'

/** The wrapper class of a field that can be the next step; `isNext` = typing is the next step now (and nothing is typed yet). */
export function nextFieldClass(isNext: boolean): string {
  return isNext ? 'app-next-field is-next' : 'app-next-field'
}

/** The verb attached to the right end of the field: blue while the field is the next step, the normal button otherwise. */
export function NextFieldGo({ label, isNext, onClick, title }: { label: string; isNext: boolean; onClick: () => void; title?: string }) {
  return (
    <button
      type="button"
      className={isNext ? 'bp3-button bp3-intent-primary app-next-field__go' : 'bp3-button app-next-field__go'}
      title={title}
      // the field keeps its focus (and its open list) when the verb is pressed
      onMouseDown={(e: MouseEvent) => e.preventDefault()}
      onClick={onClick}
    >
      {label}
    </button>
  )
}
