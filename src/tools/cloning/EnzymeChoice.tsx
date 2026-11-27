// The enzymes a Type IIS plan may use, chosen from the enzyme library, never typed. Only enzymes the planners can work with are offered (a Type IIS
// enzyme with an unambiguous recognition site that cuts downstream of it: `enzymeGeometry`), so every entry is usable by construct. One row per
// enzyme: names that cut alike are one row under the kit sheet's spelling and are found by any of their names (enzymeChoiceModel.ts).
//
// Issue #191 (03.11.2026): every usable enzyme is a candidate and the planners pick the best. So the control starts as "All (n)" with no chip
// at all; choosing an enzyme RESTRICTS the plan to the chosen ones (chips appear, "All" returns). Before, the nine candidates stood as chips, all
// selected, and the only thing a chip could do was to take one away.
//
// The list is the shared enzyme chooser (enzymes/EnzymeCombobox.tsx, also the one of the Golden Gate system editor): the enzyme manager's own rows,
// same CSS, same kit annotation, same match on name or recognition site.
import { useMemo, useSyncExternalStore } from 'react'
import { getAllEnzymeDefs } from '../../enzymes/enzymeData'
import { getCustomEnzymes } from '../../enzymes/enzymeStorage'
import EnzymeCombobox, { type EnzymeOption } from '../../enzymes/EnzymeCombobox'
import { useEnzymeDefs } from '../../enzymes/useEnzymeUniverse'
import { readJSON } from '../../util/localStore'
import { storedKey } from '../../util/storedKey'
import { enzymeGeometry } from './enzymeGeometry'
import { choiceFromList, offeredEnzymes, restoreChoice, type EnzymeChoiceValue } from './enzymeChoiceModel'

// v3: a choice is a RESTRICTION or nothing (null = every candidate). v2 held the full candidate list that new installations were given.
const STORE_KEY = 'seqeditor.customCloning.enzymes.v3'
const store = storedKey(STORE_KEY)

/** The rows of the chooser for these enzyme definitions: the enzymes the planners can use, one per enzyme, sorted. */
const rowsOf = (defs: readonly { name: string; site?: string }[]): EnzymeOption[] =>
  offeredEnzymes(
    defs
      .filter((e) => enzymeGeometry(e.name) !== null)
      .map((e) => ({ name: e.name, site: e.site })),
  )

/** The rows of the chooser as the enzyme set of the app is now, for whoever reads them once. */
export const offered = (): EnzymeOption[] => rowsOf(getAllEnzymeDefs(getCustomEnzymes()))

/**
 * The rows of the chooser as the window reads them: read again whenever the enzyme set of the app changes, so that an enzyme the user makes or takes away in the enzyme manager while the window
 * is open is offered, or gone, at once (the rule of every view that draws from the enzyme set: subscribe, never read once; enzymes/useEnzymeUniverse.ts).
 */
export function useOfferedEnzymes(): EnzymeOption[] {
  const defs = useEnzymeDefs()
  return useMemo(() => rowsOf(defs), [defs])
}

/**
 * The restriction as the window holds it: the stored one (a name the rows no longer offer is dropped from it), read again whenever the store changes (a second window of the app changes it too) or
 * the rows do, and the way to change it. The store is the one place the choice lives; the window keeps no copy of it in state.
 */
export function useEnzymeChoice(options: readonly EnzymeOption[]): [EnzymeChoiceValue, (choice: EnzymeChoiceValue) => void] {
  const stored = useSyncExternalStore(store.subscribe, store.read)
  // `stored` is what makes the choice stale: the choice itself is read from the store, the text only says when
  return [useMemo(() => restoreChoice(readJSON<unknown>(STORE_KEY, null), options), [stored, options]), (choice) => store.write(JSON.stringify(choice))]
}

export default function EnzymeChoice({
  value,
  options,
  candidates,
  onChange,
  title,
}: {
  value: EnzymeChoiceValue
  /** The rows to choose from (`useOfferedEnzymes`). */
  options: EnzymeOption[]
  /** What "All" stands for: shown as the count and listed on hover. */
  candidates: string[]
  onChange: (next: EnzymeChoiceValue) => void
  title?: string
}) {
  const restricted = value !== null
  return (
    <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
      {!restricted && (
        <span style={{ fontSize: 12 }} title={candidates.join(', ')}>
          All ({candidates.length})
        </span>
      )}
      <EnzymeCombobox
        options={options}
        value={value ?? []}
        onChange={(next) => onChange(choiceFromList(next))}
        listId="custom-cloning-enzyme-list"
        ariaLabel="Restrict the plan to chosen enzymes from the library"
        placeholder={restricted ? undefined : 'Restrict to…'}
        title={title}
      />
      {restricted && (
        <button type="button" className="bp3-button bp3-small bp3-minimal" title="Let the plan choose among all candidates again" onClick={() => onChange(null)}>
          All
        </button>
      )}
    </div>
  )
}
