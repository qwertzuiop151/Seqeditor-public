// What a Custom cloning window that was opened from a file (cloningDocument.ts) holds besides its parts, laid over the settings of this PC: the file's enzyme restriction stands until the user makes the choice in
// this window, and the names of the oligos are the file's (`namesOfWindow`): neither the names this PC remembers nor the oligo list this PC has chosen rename anything in the window until the user chooses an oligo
// list in it. Opening a file writes nothing into those stores (nothing the user keeps is changed by a read); a choice or a name given in the window is remembered as it always was.
import { useMemo, useRef, useState } from 'react'
import { askedKey, namesOfWindow, restoredPlanOf, savedAskedKey, type CloningDocument, type CloningSteps } from './cloningDocument'
import type { RestoredPlan } from './useCloningPlan'
import type { AssemblyPart } from './assemblyParts'
import type { EnzymeChoiceValue } from './enzymeChoiceModel'
import type { Chemistry } from './planCloning'
import { overridesKey, overridesOfOptions, type RuleOverrides } from './cloningRuleSettings'
import { cleanPrimerName, primerKey, withPrimerName, type PrimerNames } from './primerNames'

/** `names` with the oligo of `sequence` named (an empty name takes its entry out). */
const withNameGiven = (names: PrimerNames, sequence: string, name: string): PrimerNames => {
  const next = { ...names }
  const key = primerKey(sequence)
  delete next[key]
  const clean = cleanPrimerName(name)
  if (clean) next[key] = clean
  return next
}

/**
 * The enzymes the plan is restricted to and the names the oligos carry, as the window holds them. `stored` is what this PC holds: the restriction of its enzyme store, the names its name store remembers and the
 * names the chosen oligo list gives. The file's restriction replaces the stored one until a choice is made here (then the choice is remembered, and the stored one is the window's again). The names are those of
 * `namesOfWindow`: a window opened from a file shows the names of the file and the ones given in it, whatever this PC remembers or has chosen, until `chooseListHere` says that the user chose an oligo list tile
 * in it; any other window follows the stores. `namesGiven` and `listChosenHere` are what the unsaved-changes comparison reads (the names a plan shows change when the plan lands, a count of the names given does not).
 */
export function useSavedChoices(
  saved: CloningDocument | undefined,
  stored: { enzymeChoice: EnzymeChoiceValue; setEnzymeChoice: (choice: EnzymeChoiceValue) => void; names: PrimerNames; listNames: ReadonlyMap<string, string> },
): {
  enzymeChoice: EnzymeChoiceValue
  setEnzymeChoice: (choice: EnzymeChoiceValue) => void
  primerNames: PrimerNames
  listNames: ReadonlyMap<string, string>
  renamePrimer: (sequence: string, name: string) => void
  chooseListHere: () => void
  namesGiven: number
  listChosenHere: boolean
} {
  const [choice, setChoice] = useState<{ value: EnzymeChoiceValue } | null>(() => (saved ? { value: saved.enzymes } : null))
  const [ownNames, setOwnNames] = useState<PrimerNames>(() => saved?.oligoNames ?? {})
  const [listChosenHere, setListChosenHere] = useState(false)
  const [namesGiven, setNamesGiven] = useState(0)
  const { names: primerNames, listNames } = useMemo(
    () => namesOfWindow({ fromFile: !!saved, listChosenHere, ownNames, rememberedNames: stored.names, chosenListNames: stored.listNames }),
    [saved, listChosenHere, ownNames, stored.names, stored.listNames],
  )
  return {
    enzymeChoice: choice ? choice.value : stored.enzymeChoice,
    setEnzymeChoice: (next) => {
      setChoice(null)
      stored.setEnzymeChoice(next)
    },
    primerNames,
    listNames,
    renamePrimer: (sequence, name) => {
      setOwnNames((names) => withNameGiven(names, sequence, name))
      setNamesGiven((n) => n + 1)
      void withPrimerName(stored.names, sequence, name)
    },
    chooseListHere: () => setListChosenHere(true),
    namesGiven,
    listChosenHere,
  }
}

/**
 * The plan a saved window came back with, and whether it still answers what the window is asked now (`useCloningPlan`'s `restored`): the plan stands for as long as the question is the one the file was saved with —
 * the parts as the planners read them, the method, the steps, the enzymes and the choices per junction — and not for what is merely different on this PC (the oligo tables, the enzyme library).
 * Undefined for a window that was opened empty.
 */
export function useRestoredPlan(
  saved: CloningDocument | undefined,
  now: { parts: readonly AssemblyPart[]; method: Chemistry; steps: CloningSteps; enzymeChoice: EnzymeChoiceValue; pins: Record<string, string>; enzymePins: Record<string, string>; overlapPins?: Record<string, string>; rules: RuleOverrides },
): RestoredPlan<AssemblyPart[]> | undefined {
  const plan = useMemo(() => (saved ? restoredPlanOf(saved) : null), [saved])
  // The settings of the limits and rules on THIS PC are like its oligo tables: the plan of a file stands under the settings it was made with, whatever this PC has set when the file is opened. Only a change of
  // the settings after the window opened asks the planners again (and the settings of the file are the question again where they are set back to what the window opened with).
  const rulesNow = overridesKey(now.rules)
  const openedWith = useRef(rulesNow)
  const rulesAsked = useMemo(() => (saved && rulesNow === openedWith.current ? overridesOfOptions(saved.plan?.options) : now.rules), [saved, rulesNow, now.rules])
  const asked = useMemo(() => askedKey(now.parts, now.method, now.steps, now.enzymeChoice, now.pins, now.enzymePins, rulesAsked, now.overlapPins), [now.parts, now.method, now.steps, now.enzymeChoice, now.pins, now.enzymePins, rulesAsked, now.overlapPins])
  const savedAsked = useMemo(() => (saved ? savedAskedKey(saved) : ''), [saved])
  return plan ? { planned: plan, answers: asked === savedAsked } : undefined
}
