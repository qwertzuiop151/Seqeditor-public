// The switch "Annotate block" / "Annotate part": whether a block of a Designer design, a part of Custom cloning or a part of Golden Gate is written into the finished construct as a
// feature named after it. The same checkbox and the same words in all three, so that they read as one choice; the noun is the only difference. A checked box is the default: the part is
// written. Unchecked where the part's source already carries its own annotation and a second feature of the part's name would say nothing more.
import type { CSSProperties } from 'react'
import { annotateAllAfterClick, annotateAllTooltip, annotateAllWords, type AnnotateState } from './annotateState'

export type AnnotatedThing = 'block' | 'part'

/** The words beside the checkbox. */
export const annotateSwitchWords = (thing: AnnotatedThing): string => `Annotate ${thing}`

/** The tooltip of the switch of a part of Custom cloning. */
export const ANNOTATE_PART_TOOLTIP_CUSTOM_CLONING = 'Writes this part as a feature named after it into the finished construct. Off where the part already carries its own annotation.'
/** The tooltip of the switch of a part of Golden Gate. */
export const ANNOTATE_PART_TOOLTIP_GOLDEN_GATE = 'Writes this part as a feature named after its plasmid into the product. Off where the plasmid already carries its own annotation.'

export function AnnotateSwitch({ thing, checked, onChange, style }: { thing: AnnotatedThing; checked: boolean; onChange: (on: boolean) => void; style?: CSSProperties }) {
  return (
    <span style={{ display: 'flex', alignItems: 'center', gap: 6, ...style }}>
      <input type="checkbox" checked={checked} onChange={(e) => onChange(e.target.checked)} />
      {annotateSwitchWords(thing)}
    </span>
  )
}

/**
 * The button that turns the name annotation of ALL parts (blocks) on or off at once (his wish of 29.11.2026: a tick for every single part is no way to work): "Annotate parts: on", "...: off", "...: some"
 * where the parts differ, so the state is said in words and not by a colour. A normal button, not blue: it is a setting, never the next required step. The switch of a part stays, as the exception. It is
 * as wide as its widest state, so that the button beside it does not move when the state changes.
 */
export function AnnotateAllButton({ thing, state, onSet, style }: { thing: 'parts' | 'blocks'; state: AnnotateState; onSet: (on: boolean) => void; style?: CSSProperties }) {
  return (
    <button type="button" className="bp3-button bp3-small" data-annotate-state={state} title={annotateAllTooltip(thing)} style={{ whiteSpace: 'nowrap', minWidth: '12.5em', ...style }} onClick={() => onSet(annotateAllAfterClick(state))}>
      {annotateAllWords(thing, state)}
    </button>
  )
}
