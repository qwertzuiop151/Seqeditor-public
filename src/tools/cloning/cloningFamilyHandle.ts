// What the holder of a family (CloningView, which keeps the members and the strip of their rings) and the window of the construct on screen (MemberWindow in the same file) give each other. Types, and the one hook that
// tells the holder what the window knows and the holder does not: whether its plan is still on its way, and what the plan of the family says.
import { useEffect, useRef, useState, type MutableRefObject, type ReactNode } from 'react'
import type { cloningSnapshotOf } from './cloningDocument'
import type { CloningFamilyJob, FamilyOutcome } from './cloningFamilyJob'
import type { LiveConstruct } from './cloningFamily'
import type { CloningPlanJob } from './cloningPlanJob'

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
}

/** What the holder of the family gives the window of the construct on screen. */
export interface FamilyHandle {
  /** The strip of the members, drawn between the header and the body; null where the window is no family. */
  strip: ReactNode
  /** What the planners are asked for the other members (cloningFamily.ts `otherJobsOf`), the same array for as long as nothing of them changed. */
  others: CloningPlanJob[]
  /** The place in the strip of the construct on screen and then of each of `others` (the numbers of the new oligos follow it), the same array for as long as the order is the same. */
  orderOfJobs: number[]
  /** The constructs in the order of the strip, with the place of each in the family's job (-1: it has nothing to plan): the columns of the list of the family's oligos. */
  columns: { id: string; name: string; index: number }[]
  /** A name given to an oligo in this window is given to it in every member (an oligo is its bases): the holder writes it into the documents of the others. */
  onRenamePrimer?: (sequence: string, name: string) => void
  /** The window hands over how it can be read (a ref the holder reads when it saves, compares or changes the member). */
  live: MutableRefObject<LiveHandle | null>
  /** The plan of the construct on screen is on its way (a file is not written before it lands). */
  onWaiting: (waiting: boolean) => void
  onOutcome: (report: FamilyReport | null) => void
  /** Before the first press: the button beside "Clear". Absent in a family (the strip has the button). */
  onAddFamilyMember?: () => void
}

/** What the window knows and its holder does not, told to the holder: whether the plan of the construct is still on its way, and what the plan of the family says (null where the window is no family). */
export function useFamilyReport(family: Pick<FamilyHandle, 'onWaiting' | 'onOutcome'>, waiting: boolean, familyJob: CloningFamilyJob | null, outcome: FamilyOutcome | null, computing: boolean, listed: string[]): void {
  const { onWaiting, onOutcome } = family
  useEffect(() => onWaiting(waiting), [onWaiting, waiting])
  useEffect(() => {
    onOutcome(familyJob ? { counts: outcome?.counts ?? { alone: 0, family: 0, sharedByAll: 0 }, oligos: outcome?.oligos ?? [], listed, computing: computing || !outcome } : null)
  }, [onOutcome, familyJob, outcome, computing, listed])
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
