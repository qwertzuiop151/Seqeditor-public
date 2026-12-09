// The data of a tour: what a user is shown at the first start of the app (the welcome tour) and at the first opening of a module (one tour per module).
// A tour is a list of steps; a step points at ONE element of the window by the value of that element's `data-tour` attribute and says what the element
// does. The wording is scientific English, impersonal, no second person, no dash; `tourDefs.test.ts` holds that to account.

export interface TourStep {
  /** The value of the `data-tour` attribute of the element the step points at. A step whose element is not on screen is skipped. */
  anchor: string
  /** Two or three words. */
  title: string
  /** One or two short sentences: what the element does. */
  text: string
}

export interface TourDef {
  /** The key under which "seen" is remembered: `welcome`, or the id of the module's ToolDef (or `designer`, `enzymes`, `annotate-primers` for the modules that are no tool window). */
  id: string
  /** The word that begins the `data-tour` values of this tour's elements (`rna` in `rna-region`); the tour id where it is absent. */
  prefix?: string
  /**
   * An element that arrives after a calculation (the structures of a fold): the tour starts when it is on screen, or when `upToMs` have passed without it,
   * then with the steps that are there. Without this the tour starts as soon as what is on screen has stopped changing.
   */
  waitFor?: { anchor: string; upToMs: number }
  steps: readonly TourStep[]
}
