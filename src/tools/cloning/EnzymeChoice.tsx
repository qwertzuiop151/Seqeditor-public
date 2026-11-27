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
import { useMemo } from 'react'
import { getAllEnzymeDefs } from '../../enzymes/enzymeData'
import { getCustomEnzymes } from '../../enzymes/enzymeStorage'
import EnzymeCombobox from '../../enzymes/EnzymeCombobox'
import { readJSON, writeJSON } from '../../util/localStore'
import { enzymeGeometry } from './typeIISDesign'
import { candidateNames, choiceFromList, offeredEnzymes, restoreChoice, type EnzymeChoiceValue } from './enzymeChoiceModel'

// v3: a choice is a RESTRICTION or nothing (null = every candidate). v2 held the full candidate list that new installations were given.
const STORE_KEY = 'seqeditor.customCloning.enzymes.v3'

/** The rows of the chooser: the enzymes the planners can use, one per enzyme, sorted. */
export const offered = () =>
  offeredEnzymes(
    getAllEnzymeDefs(getCustomEnzymes())
      .filter((e) => enzymeGeometry(e.name) !== null)
      .map((e) => ({ name: e.name, site: e.site })),
  )

/** What an unrestricted choice stands for, in the order the planners try it (an overhang that holds: not EcoPI, 2 nt). */
export const allCandidateEnzymes = (): string[] => candidateNames(offered())

/** The remembered restriction, or null (every candidate). */
export const loadEnzymeChoice = (): EnzymeChoiceValue => restoreChoice(readJSON<unknown>(STORE_KEY, null), offered())

export const saveEnzymeChoice = (choice: EnzymeChoiceValue) => writeJSON(STORE_KEY, choice)

export default function EnzymeChoice({
  value,
  candidates,
  onChange,
  title,
}: {
  value: EnzymeChoiceValue
  /** What "All" stands for: shown as the count and listed on hover. */
  candidates: string[]
  onChange: (next: EnzymeChoiceValue) => void
  title?: string
}) {
  const options = useMemo(offered, [])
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
