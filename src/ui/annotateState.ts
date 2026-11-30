// The state of the button "Annotate parts" / "Annotate blocks" (issue #219, 29.11.2026, his wish: one button next to Open product instead of a tick for every single part): whether ALL parts are written into
// the finished construct as features named after them, NONE, or they DIFFER. Pure: the same three functions serve Custom cloning, Golden Gate and the Designer, so that the three buttons read the same.

export type AnnotateState = 'on' | 'off' | 'some'

/**
 * The state of the whole from the state of its parts: `unmarked` is the flag of each part (true = not written as a feature named after it). Every part written is "on", none is "off", the others "some".
 * With no part there is nothing to differ: the state is the setting of the list (`setting`: true = on), which the parts added later follow.
 */
export function annotateStateOf(unmarked: readonly boolean[], setting: boolean): AnnotateState {
  if (!unmarked.length) return setting ? 'on' : 'off'
  const off = unmarked.filter(Boolean).length
  return off === 0 ? 'on' : off === unmarked.length ? 'off' : 'some'
}

/** What a click on the button sets for every part: off where all are on, on in the other two states (a click on "some" brings every part to on). */
export const annotateAllAfterClick = (state: AnnotateState): boolean => state !== 'on'

/** The words on the button: what it is about and its state ("Annotate parts: on"). */
export const annotateAllWords = (thing: 'parts' | 'blocks', state: AnnotateState): string => `Annotate ${thing}: ${state}`

/** The tooltip of the button: one sentence that says what it does. */
export const annotateAllTooltip = (thing: 'parts' | 'blocks'): string =>
  `Turns the feature named after each ${thing === 'parts' ? 'part' : 'block'} on or off for all ${thing} at once; ${thing} added later follow the setting, and the switch of a single ${thing === 'parts' ? 'part' : 'block'} is the exception.`
