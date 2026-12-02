// What the Golden Gate window derives from the records of its folders and the parts the user chose, as ONE chain of memos: the folder cut into fragments with the system's enzyme and its
// placeholder genes, the fragments that are listed (empty vectors apart, filtered by the search, what still fits beside the chosen parts, grouped), the assembly the chosen parts make, the
// rows of its table, and what is offered for a gap or an open end. The window keeps the state (what is typed, chosen and shown) and passes it in; nothing here is state.
import { useCallback, useMemo } from 'react'
import type { Enzyme } from '../../enzymes/enzymeTypes'
import { revComp } from '../../util/dna'
import type { SearchRecord } from '../../search/librarySearch'
import { assemblyRowsOf } from './assemblyRows'
import { assemblyState } from './assemblyState'
import { fragmentKeys, fragmentMatcher, fragmentsThatFit, groupIdentical, indexFragments, partOf, recordId, siteFree, withoutEmptyVectors, type IndexedFragment } from './fragmentIndex'
import { overhangOrder, placeholdersOf, type OverhangSystem } from './overhangSystems'

/** How many rows of the fragment list are drawn; the window says how many more there are. */
export const MAX_ROWS = 400

export function useFragmentsAndAssembly({
  records,
  heldRecords,
  enzyme,
  system,
  query,
  showEmpty,
  selectedIds,
}: {
  /** The records of the index in use, or undefined while there is none. */
  records: readonly SearchRecord[] | undefined
  /** The plasmids a saved window brought with it (goldenGateDocument.ts): they are chosen parts whatever the folders hold, and stand over the record of the same id. They are never listed or searched. */
  heldRecords?: readonly SearchRecord[]
  /** The system's enzyme as it resolves now, undefined where it is unknown. */
  enzyme: Enzyme | undefined
  system: OverhangSystem | undefined
  /** The text of the search field as it has settled (see useDebouncedValue). */
  query: string
  /** Whether the empty vectors are listed. */
  showEmpty: boolean
  /** The ids of the chosen parts as the records carry them (`idsOfChosen`). */
  selectedIds: readonly string[]
}) {
  // The fragments of the window are the ones between two overhangs of the SYSTEM: a folder of genomes cut with the enzyme gives hundreds of thousands of pieces with any four bases at their ends, and a piece "from A to
  // some other four bases" is no part of the system (the index leaves them out, fragmentIndex.ts `endsBelongToSystem`).
  const everything = useMemo(() => (records && enzyme ? siteFree(indexFragments(records, enzyme, placeholdersOf(system), system)) : []), [records, enzyme, system])
  // Empty vectors (a counter-selection gene in the slot) make level-0 plasmids; they are no part of an assembly.
  const containerIds = useMemo(() => new Set(everything.filter((f) => f.marker).map((f) => f.partId)), [everything])
  const emptyCount = containerIds.size // plasmids, not slots: a vector with two placeholder slots is one empty vector
  const fragments = useMemo(() => (showEmpty ? everything : withoutEmptyVectors(everything)), [everything, showEmpty])
  const order = useMemo(() => overhangOrder(system), [system])

  // The search field filters BOTH sides: the list on the left and the suggestions on the right.
  const match = useMemo(() => fragmentMatcher(query, system), [query, system])
  const selectedParts = useMemo(() => {
    const byId = new Map([...(records ?? []), ...(heldRecords ?? [])].map((r) => [recordId(r), r]))
    return selectedIds.map((id) => byId.get(id)).filter((r): r is NonNullable<typeof r> => !!r).map(partOf)
  }, [records, heldRecords, selectedIds])

  const state = useMemo(
    () => (enzyme && selectedParts.length ? assemblyState(selectedParts, enzyme, system, fragments, containerIds) : null),
    [selectedParts, enzyme, system, fragments, containerIds],
  )

  // The list for a matcher, in the order it is shown. One function for the list of the window (the matcher of the settled text) and for an action on the text as it is typed NOW (`groupsOfText`).
  const listedFor = useCallback(
    (matches: (f: IndexedFragment) => boolean) => {
      const rank = (o: string) => order.get(o) ?? order.get(revComp(o)) ?? 999
      // What is already chosen takes its slots: a fragment that no longer fits beside it is not listed (a chosen
      // part stays, with its check mark).
      const fits = new Set(fragmentsThatFit(fragments, state?.used ?? [], containerIds))
      return fragments
        .filter(matches)
        .filter((f) => fits.has(f))
        .sort(
          (a, b) =>
            Number(a.siteCount > 0) - Number(b.siteCount > 0) ||
            rank(a.left) - rank(b.left) ||
            rank(a.right) - rank(b.right) ||
            a.partName.localeCompare(b.partName, undefined, { numeric: true, sensitivity: 'base' }),
        )
    },
    [fragments, order, state, containerIds],
  )
  const rows = useMemo(() => listedFor(match), [listedFor, match])

  // Fragments that are the same part (same overhangs, bases and annotations) are ONE row with their number: a folder of vectors built on
  // one backbone lists that backbone once. Grouped after the filter, so a search for one plasmid's name gives that plasmid.
  const groups = useMemo(() => groupIdentical(rows), [rows])
  // The rows that the text `text` lists, for an action on what is typed right now: the list of the window follows the text only after the pause of the field (`query` here is the settled copy),
  // so Enter, pressed at once after the last key, must not act on the list of the text before it.
  const groupsOfText = useCallback((text: string) => groupIdentical(listedFor(fragmentMatcher(text, system))), [listedFor, system])
  // a row keeps its key while the list is filtered or sorted (fragmentKeys), so the search field does not rebuild the rows
  const shownGroups = useMemo(() => groups.slice(0, MAX_ROWS), [groups])
  const shownKeys = useMemo(() => fragmentKeys(shownGroups.map((g) => g.first)), [shownGroups])

  const gaps = useMemo(() => (state?.gaps ?? []).map((g) => ({ ...g, candidates: g.candidates.filter(match) })).filter((g) => g.candidates.length), [state, match])
  const ends = useMemo(() => (state?.ends ?? []).map((e) => ({ ...e, candidates: e.candidates.filter(match) })).filter((e) => e.candidates.length), [state, match])
  // The rows behind the boxes of the ring (what the window knows of each chosen part): ring order once a ring closes, otherwise chain by chain.
  const assemblyRows = useMemo(() => (state ? assemblyRowsOf(state) : []), [state])

  return { emptyCount, fragments, selectedParts, state, rows, groups, groupsOfText, shownGroups, shownKeys, gaps, ends, assemblyRows }
}
