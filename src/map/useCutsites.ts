// FB-39 — the DISPLAYED restriction cut sites for the custom maps. OVE draws
// cut sites only in its Sequence Map; the circular + linear maps need the SAME set. We compute
// them with OVE's own primitive (`getCutsitesFromSequence` from @teselagen/sequence-utils — the
// exact function OVE's cut-site selector uses) over the enzyme UNIVERSE, then keep only the
// enzymes the per-editor filter displays — mirroring OVE's filteredCutsitesSelector (individual
// enzymes + the special groups single/double/triple/type2s; the NONE sentinel shows nothing).
import { useMemo } from 'react'
import { getCutsitesFromSequence } from '@teselagen/sequence-utils'
import { useOveSelector } from '../ove/useOveSelector'
import { useEditorName } from '../editor/editorNameContext'
import { cutPositionIn } from '../enzymes/cutPosition'
import { useEnzymeDefs } from '../enzymes/useEnzymeUniverse'
import type { Enzyme } from '../enzymes/enzymeTypes'
import { cutsitesFor } from '../seqview/cutsiteCacheBridge'
import type { CutsitesByName, EnzymeDef } from '../seqview/cutsiteTypes'

export interface CutsiteMark {
  id: string
  name: string // enzyme name (label)
  position: number // topSnipPosition — the bp coordinate where the top strand is cut
  cuts: number // how many times this enzyme cuts (single/double/multi → colour)
}

const NONE_VALUE = '__none_selected__'
// The special-group filter values → the cut-count they select ('type2s' is a type, not a count).
const SPECIAL_CUTS: Record<string, number> = { single: 1, double: 2, triple: 3 }

interface FilterEntry {
  value: string
}
export interface RawCutsite {
  topSnipPosition: number
  restrictionEnzyme?: { name?: string; isType2S?: boolean }
}
interface RootState {
  VectorEditor?: Record<
    string,
    {
      sequenceData?: { sequence?: string; circular?: boolean }
      restrictionEnzymes?: { filteredRestrictionEnzymes?: FilterEntry[] }
      annotationVisibility?: { cutsites?: boolean }
    }
  >
}

const sameFilter = (a?: FilterEntry[], b?: FilterEntry[]): boolean =>
  (a?.length ?? 0) === (b?.length ?? 0) && (a ?? []).every((e, i) => e.value === b?.[i]?.value)

/**
 * PURE: resolve the displayed cut-site marks from a pre-computed cutsitesByName map and the
 * filter's selected values. Mirrors OVE's filteredCutsitesSelector: an individual value shows
 * that enzyme; a special group shows every enzyme cutting exactly 1/2/3× (single/double/triple)
 * or every Type IIS enzyme (type2s). The NONE sentinel is already stripped by the caller.
 */
export function resolveCutMarks(
  byName: Record<string, RawCutsite[]>,
  wanted: string[],
  /** The construct, so a cut reported at the length itself is drawn at the origin and not at the far edge (`enzymes/cutPosition.ts`). */
  molecule: { seqLen?: number; circular?: boolean } = {},
): CutsiteMark[] {
  if (wanted.length === 0) return []
  // lower-case the keys once (OVE keys cut sites case-insensitively).
  const lower: Record<string, RawCutsite[]> = {}
  for (const [name, cuts] of Object.entries(byName)) lower[name.toLowerCase()] = cuts

  const displayed = new Set<string>()
  for (const v of wanted) {
    const lv = v.toLowerCase()
    if (lv === 'type2s') {
      for (const [ln, cuts] of Object.entries(lower)) if (cuts[0]?.restrictionEnzyme?.isType2S) displayed.add(ln)
    } else if (SPECIAL_CUTS[lv] !== undefined) {
      for (const [ln, cuts] of Object.entries(lower)) if (cuts.length === SPECIAL_CUTS[lv]) displayed.add(ln)
    } else if (lower[lv]) {
      displayed.add(lv)
    }
  }

  const marks: CutsiteMark[] = []
  for (const ln of displayed) {
    const cuts = lower[ln] ?? []
    cuts.forEach((c, i) => {
      if (typeof c.topSnipPosition === 'number') {
        const position = molecule.circular && molecule.seqLen ? cutPositionIn(c.topSnipPosition, molecule.seqLen) : c.topSnipPosition
        marks.push({ id: `${ln}:${i}`, name: c.restrictionEnzyme?.name ?? ln, position, cuts: cuts.length })
      }
    })
  }
  marks.sort((a, b) => a.position - b.position)
  return marks
}

/**
 * PURE: which enzymes a filter needs SCANNED (issue #148). A filter of plain enzyme names needs
 * exactly those; a special group (single/double/triple cutters, Type IIS) can only be answered by
 * scanning every enzyme, so it returns null = the whole universe. Scanning the universe for one
 * ticked enzyme cost ~300 ms per keystroke on the 155 943 bp tobacco plastid genome (353 enzymes,
 * both strands, the whole sequence), every time the sequence changed and on every map mount.
 * Same rule as the OVE patch `seqEditorNarrowEnzymesToFilter`, so both renderers scan alike.
 */
export function enzymesToScan(defs: Enzyme[], wanted: string[]): Enzyme[] {
  if (wanted.some((v) => v === 'type2s' || SPECIAL_CUTS[v.toLowerCase()] !== undefined)) return defs
  const names = new Set(wanted.map((v) => v.toLowerCase()))
  return defs.filter((d) => names.has(String(d.name).toLowerCase()))
}

/** The filter's selected values, minus the NONE sentinel. */
export function wantedValues(filter: FilterEntry[] | undefined): string[] {
  return (filter ?? []).map((f) => f.value).filter((v) => v !== NONE_VALUE)
}

/**
 * Run OVE's cut algorithm over the given enzymes. The EXPENSIVE half. Since issue #148 the caller
 * passes only the enzymes the filter needs (`enzymesToScan`): ticking an enzyme now rescans, which
 * costs one enzyme's scan, instead of every keystroke scanning all of them. `null` = nothing to compute (no sequence, or nothing displayed —
 * then skipping the scan keeps typing cheap on a window with cut sites switched off).
 */
export function computeCutsitesByName(
  sequence: string | undefined,
  circular: boolean,
  enzymeDefs: Enzyme[],
): Record<string, RawCutsite[]> | null {
  if (!sequence) return null
  try {
    // Through the same LOCAL pass OVE's Sequence Map uses (issue #121, cutsiteCacheBridge): a typed
    // base only re-scans a window around the edit. Calling the full scan directly here re-searched
    // the whole construct for every displayed enzyme on every keystroke, ~110 ms per key on the
    // 155 943 bp plastid genome for one enzyme (issue #148). Same enzyme list as the Sequence Map
    // = same cache entry, so this is usually a lookup.
    const full = (seq: string, circ: boolean, enz: EnzymeDef[]) =>
      getCutsitesFromSequence(seq, circ, enz as unknown as Enzyme[]) as unknown as CutsitesByName
    return cutsitesFor(sequence, !!circular, enzymeDefs as unknown as EnzymeDef[], full) as unknown as Record<string, RawCutsite[]>
  } catch {
    return null
  }
}

/** Reactive displayed cut sites for the given editor (defaults to the surrounding window). */
export function useCutsites(editorNameArg?: string): CutsiteMark[] {
  const ctx = useEditorName()
  const editorName = editorNameArg ?? ctx
  const sequence = useOveSelector((s: RootState) => s.VectorEditor?.[editorName]?.sequenceData?.sequence)
  const circular = useOveSelector((s: RootState) => s.VectorEditor?.[editorName]?.sequenceData?.circular)
  const filter = useOveSelector(
    (s: RootState) => s.VectorEditor?.[editorName]?.restrictionEnzymes?.filteredRestrictionEnzymes,
    sameFilter,
  )
  // Refreshed when a custom enzyme is added/edited, like the Sequence Map's set (useEnzymeUniverse).
  const enzymeDefs = useEnzymeDefs()
  // Keyed on the SET of scanned enzymes, not the filter array: re-ticking the same names (or a
  // filter change that needs the universe either way) does not rescan.
  const wantedKey = wantedValues(filter).join(',')
  const scanDefs = useMemo(() => enzymesToScan(enzymeDefs, wantedKey ? wantedKey.split(',') : []), [enzymeDefs, wantedKey])
  const byName = useMemo(
    () => (scanDefs.length > 0 ? computeCutsitesByName(sequence, !!circular, scanDefs) : null),
    [scanDefs, sequence, circular],
  )
  // The "Cut sites" track switch of the display options: off means no marks on the Circular and
  // Linear maps either, as on the Sequence Map (whole-app review 22.11.2026; a boolean is read, not
  // the slice, because OVE changes the slice object in place).
  const trackOn = useOveSelector((s: RootState) => s.VectorEditor?.[editorName]?.annotationVisibility?.cutsites !== false)
  return useMemo(
    () => (trackOn && byName ? resolveCutMarks(byName, wantedValues(filter), { seqLen: (sequence ?? '').length, circular: !!circular }) : []),
    [trackOn, byName, filter, sequence, circular],
  )
}
