// Where a window stands on the way from "oligos to order" to "oligos in the lab's list": the Oligos section of Custom cloning and the Design view of the PCR window have the same chain,
// Number oligos -> Add to oligo tables, and both needed a list that has to be CHOSEN (03.11.2026: one's own list, because several may be loaded). Before, a click on either button without a list answered
// with an orange message that vanished after seconds ("Choose the oligo list first."), and nothing near the buttons said that a choice was required. ONE function says the step, both windows read it
// (#57), and the buttons that cannot act say why on the screen (a disabled button states its condition).
export type OligoStep =
  /** There is nothing left to number or add: the plan has no new oligo, or every new one has its name and is in the chosen list. */
  | 'done'
  /** No oligo list FILE is loaded (a folder of lists cannot be added to): the first step is to add one. */
  | 'add-list'
  /** List files are loaded and none is chosen: the choice is the step. */
  | 'choose-list'
  /** A list is chosen and a new oligo still carries the planners' name: Number oligos. */
  | 'number'
  /** A list is chosen, every new oligo has its name, and one is not in the list yet: Add to oligo tables. */
  | 'add'

export interface OligoStepInput {
  /** How many oligo list FILES are loaded (folders do not count: a row cannot be added to a folder). */
  fileLists: number
  /** A list is chosen (or the one loaded list is taken, `useOwnOligoList`). */
  chosen: boolean
  /** How many oligos of the plan are new: not taken from a list as the end oligo of a part. */
  newOligos: number
  /** How many of them still carry the planners' default name (not numbered by Number oligos, not named by the user). */
  unnamed: number
  /** How many of them the chosen list does not hold yet, by their bases (an oligo written earlier, or by the previous press, is in the list although the plan still counts it as new). */
  unwritten: number
}

/** The step the window is at. Pure. */
export function oligoStepOf(i: OligoStepInput): OligoStep {
  if (i.newOligos === 0) return 'done'
  if (i.fileLists === 0) return 'add-list'
  if (!i.chosen) return 'choose-list'
  if (i.unnamed > 0) return 'number'
  return i.unwritten > 0 ? 'add' : 'done'
}

/** What a window knows that the step alone does not say: why a chain that is done is done. */
export interface OligoStepContext {
  /** How many oligos of the window's plan are new: not taken from a table as the end oligo of a part (the same number `OligoStepInput.newOligos` carries). */
  newOligos: number
  /** The name of the chosen list, where one is chosen. */
  listName: string | undefined
  /** What the window calls what it made the oligos for: Custom cloning has a plan, the Design part of the PCR window a design. */
  subject: 'plan' | 'design' | 'family'
}

/**
 * The line that says why the two buttons are blocked (beside the list tiles and as the tooltip of both buttons), or null while they can act: a state that blocks them says why, on the screen
 *. A chain that is DONE says so as well, in one of its two ways: there was no new oligo, or every new oligo has its name and stands in the chosen list (29.11.2026: both buttons
 * were disabled and said nothing, so that the window looked broken).
 */
export function oligoStepLine(step: OligoStep, ctx: OligoStepContext): string | null {
  if (step === 'add-list') return 'An oligo table file is required to number oligos and add them to a table.'
  if (step === 'choose-list') return 'Choose an oligo table.'
  if (step === 'done') return ctx.newOligos === 0 ? `The ${ctx.subject} has no new oligo to number.` : `Every new oligo has its name and is in ${ctx.listName ?? 'the chosen table'}.`
  return null
}

/**
 * Which button of the chain carries the blue of the next required step (UI prototype R61): Number oligos, then Add to oligo tables, then, once every oligo is in the list, the button that
 * takes the product on (Custom cloning: Open product). While a list has to be added or chosen the blue is on the way to the list (the add button of the row), not on these. One definition for both windows (#57).
 */
export const oligoStepBlue = (step: OligoStep): { number: boolean; add: boolean; done: boolean } => ({ number: step === 'number', add: step === 'add', done: step === 'done' })

/** Whether "Number oligos" can act: a list is chosen and there is something to number or write. */
export const oligoListButtonsCanAct = (step: OligoStep): boolean => step === 'number' || step === 'add'

/**
 * Whether "Add to oligo tables" can act: only once every new oligo has been numbered or named (issue #239: allowing Add during step 'number' wrote unnumbered "<product> Primer N" rows into
 * the lab's Excel list, which then showed up as "(existing oligo)" in later assemblies).
 */
export const oligoAddButtonCanAct = (step: OligoStep): boolean => step === 'add'

/** Tooltip for "Add to oligo tables" when blocked, or null while it can act. */
export function oligoAddBlockedLine(step: OligoStep, ctx: OligoStepContext): string | null {
  if (step === 'number') return 'Number or name the new oligos before adding them to a table.'
  return oligoStepLine(step, ctx)
}
