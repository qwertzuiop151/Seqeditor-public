// What the holder of a family (CloningView, which keeps the members and the strip of their rings) and the window of the construct on screen (MemberWindow in the same file) give each other. Types, and the one hook that
// tells the holder what the window knows and the holder does not: whether its plan is still on its way, and what the plan of the family says.
import { useEffect, useRef, useState, type MutableRefObject, type ReactNode } from 'react'
import { registerAssemblyFamilyTarget, type AssemblyList, type FamilyReplaceTarget } from './assemblyList'
import type { cloningSnapshotOf } from './cloningDocument'
import type { CloningFamilyJob, FamilyOutcome } from './cloningFamilyJob'
import type { FamilyMember, LiveConstruct } from './cloningFamily'
import type { FamilyStripMember, FamilyView } from './FamilyStrip'
import type { Chemistry } from './planCloning'

/** How the window of the construct on screen is read by the one that holds the family: what it is as a document, what it is asked, what the unsaved-changes comparison reads. Handed over at every render. */
export interface LiveHandle {
  /** The construct on screen as a document (`withPlan` false is the light reading, without the plan and the names, which the comparison needs at every render), and what the planners are asked for it now. */
  capture: (withPlan?: boolean) => LiveConstruct
  snapshot: () => ReturnType<typeof cloningSnapshotOf>
  emptyReason: () => string | null
  suggestedBaseName: () => string | null
}

/** What the plan of the family says, for the strip and the list of the family's oligos. */
export interface FamilyReport {
  counts: FamilyOutcome['counts']
  oligos: FamilyOutcome['oligos']
  /** The new oligos of the family that the chosen oligo list holds already (by their bases): numbered and written earlier. */
  listed: string[]
  /** The plan of the family is on its way (what is shown is the one before). */
  computing: boolean
  /** The next step of the oligo chain (an oligo table to add or to choose, oligos to number or to write) is on the page of the family: the tab Family says so while that page is not on screen. */
  chainOpen: boolean
}

/** What the holder of the family gives the window of the construct on screen. */
export interface FamilyHandle {
  /** The tabs of the family (a tab for every construct and the tab "Family"), drawn above the page; null where the window is no family. */
  strip: ReactNode
  /** Which page is on screen: the page of the construct (the window's own header and body), or the page of the family (FamilyPage.tsx). */
  view: FamilyView
  /** The constructs in the order of the strip, with their parts (the rings in the head of the columns of the family page). */
  members: FamilyStripMember[]
  /** The line that says what the family needs, or null where it is not known yet. */
  summary: string | null
  /** The non-active members of the family so `MemberWindow` can build/refresh their jobs against live oligo tables. */
  otherMembers: FamilyMember[]
  /** Strip order of all members (`id` and `name`) for computing column indices from live resolved jobs. */
  memberOrder: { id: string; name: string }[]
  /** Id of the active member, or null when not a family. */
  activeMemberId: string | null
  /** A name given to an oligo in this window is given to it in every member (an oligo is its bases): the holder writes it into the documents of the others. */
  onRenamePrimer?: (sequence: string, name: string) => void
  /** The window hands over how it can be read (a ref the holder reads when it saves, compares or changes the member). */
  live: MutableRefObject<LiveHandle | null>
  /** The plan of the construct on screen is on its way (a file is not written before it lands). */
  onWaiting: (waiting: boolean) => void
  onOutcome: (report: FamilyReport | null) => void
  /** Before the first press: the button beside "Clear". Absent in a family (the strip has the button). */
  onAddFamilyMember?: () => void
  /** The cloning method shared by all members, or 'mixed' when members differ (issue #255). */
  method?: Chemistry | 'mixed'
  /** Sets the cloning method for every member of the family at once (issue #255). */
  onSetMethodAll?: (method: Chemistry) => void
}

/** What the window knows and its holder does not, told to the holder: whether the plan of the construct is still on its way, and what the plan of the family says (null where the window is no family). */
export function useFamilyReport(family: Pick<FamilyHandle, 'onWaiting' | 'onOutcome'>, waiting: boolean, familyJob: CloningFamilyJob | null, outcome: FamilyOutcome | null, computing: boolean, listed: string[], chainOpen: boolean): void {
  const { onWaiting, onOutcome } = family
  useEffect(() => onWaiting(waiting), [onWaiting, waiting])
  useEffect(() => {
    onOutcome(familyJob ? { counts: outcome?.counts ?? { alone: 0, family: 0, sharedByAll: 0 }, oligos: outcome?.oligos ?? [], listed, computing: computing || !outcome, chainOpen } : null)
  }, [onOutcome, familyJob, outcome, computing, listed, chainOpen])
}

/**
 * How many oligos of the chosen oligo list the family does not use any more: the report before the last one (a plan that had landed) named oligos that the list holds, and the plan that has landed now does not
 * contain them. What one more member, or one more change, does to the oligos that were numbered and written already, said where the user is looking (the strip), at the moment it happens.
 */
export function useOligosLostToTheList(report: FamilyReport | null): number {
  const last = useRef<{ listed: string[]; at: FamilyReport } | null>(null)
  const [lost, setLost] = useState(0)
  useEffect(() => {
    if (!report) {
      last.current = null
      setLost(0)
      return
    }
    if (report.computing) return
    const before = last.current
    if (before && before.at !== report) setLost(before.listed.filter((s) => !report.oligos.some((o) => o.sequence === s)).length)
    last.current = { listed: report.listed, at: report }
  }, [report])
  return lost
}

/** Registers the family-aware in-place part-replacement handler for `list` while this window holds a family (issue #256). */
export function useFamilyReplaceTarget(list: AssemblyList, hasFamily: boolean, targetRef: MutableRefObject<FamilyReplaceTarget>): void {
  useEffect(() => {
    if (!hasFamily) return
    const target: FamilyReplaceTarget = {
      getMembers: () => targetRef.current.getMembers(),
      addToMember: (memberId, input) => targetRef.current.addToMember(memberId, input),
      replaceInMember: (memberId, partId, input) => targetRef.current.replaceInMember(memberId, partId, input),
    }
    return registerAssemblyFamilyTarget(list, target)
  }, [list, hasFamily, targetRef])
}
