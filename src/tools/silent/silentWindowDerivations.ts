// What the Silent mutations window works out from what it holds, as pure functions: the frame in force, the window of the search, the enzymes that can be used here and their groups, the
// names the map marks, the rows with the sites that have none, the marks drawn on the sequence view, the caption over it and whether the protein stays the same. The window
// (SilentMutationsView.tsx) keeps the state and draws; it cannot be imported by a test (its module graph reaches the OVE store), these can.
import type { PreviewMark } from '../../enzymes/SelectionSequenceView'
import { findMotif } from '../../enzymes/motifSearch'
import { groupEnzymeNames, type EnzymeNameGroup } from '../../enzymes/isoschizomers'
import { formatNumber } from '../../util/formatNumber'
import type { AvoidMotif } from '../codon/avoidMotifs'
import {
  frameVariants,
  isContiguousInConstruct,
  selectionWindowInFrame,
  sitePlusSpan,
  toConstructBase,
  toConstructPosition,
  type CodingFrame,
} from '../../util/readingFrame'
import type { BlockedSite } from './removalNotes'
import {
  applyProposals,
  canIntroduceMotif,
  introduceMotif,
  removalsOfMotif,
  verifyProteinUnchanged,
  type CodingRegion,
  type SearchWindow,
  type SilentGoal,
  type SilentProposal,
} from './silentMutation'

// ---- the frame and the stretch that is searched --------------------------------------------------------------------------------------------------------------------------------------

/** The annotation the frame is read from: the one picked, and never beyond the last. */
export const annotatedFrameOf = (frames: readonly CodingFrame[], index: number): CodingFrame => frames[Math.min(index, frames.length - 1)]

/** The frame in force: the annotated one, or its variant at the offset the user chose over it. */
export const frameInForce = (annotated: CodingFrame, offset: number | null): CodingFrame => (offset === null ? annotated : frameVariants(annotated)[offset])

/** The search window of a selection that holds no coding base: no site lies in it. */
const NO_CODING_BASE_SELECTED: SearchWindow = { from: Infinity, to: -Infinity }

/**
 * The stretch of the coding sequence the selection covers (the selection is the SEARCH range, never the frame). A selection that shares no coding base with the frame (inside an intron of a
 * joined CDS) searches nothing: `undefined` would have meant the whole gene.
 */
export const searchWindowOf = (frame: CodingFrame, selection: { start: number; end: number }, seqLen: number): SearchWindow =>
  selectionWindowInFrame(frame, selection, seqLen) ?? NO_CODING_BASE_SELECTED

/** The bases of the coding sequence that are searched. */
export const searchableOf = (coding: string, window: SearchWindow): string => coding.slice(window.from, window.to + 1)

/** Does the selection leave codons of the coding region out of the search? */
export const selectionNarrowsTheSearch = (window: SearchWindow, codingLength: number): boolean => window.from > 0 || window.to < codingLength - 1

// ---- the enzymes ---------------------------------------------------------------------------------------------------------------------------------------------------------------------

/** What an enzyme of the database gives here: its name, its recognition site and the snip offsets that make two of them interchangeable. */
export interface EnzymeSiteDef {
  name: string
  site?: string
  topSnipOffset?: number
  bottomSnipOffset?: number
}

/**
 * The enzymes that are actually USABLE HERE, by lower-cased name (listing all of them is useless when only 3 cut, and the same for introducing). "Usable" means something different per goal,
 * and each is the honest reading of the question being asked:
 *   remove    the site is present in the searched stretch
 *   introduce the site can be CREATED there without changing the protein (canIntroduceMotif, a per-codon feasibility test, so screening 353 enzymes stays interactive)
 * `undefined` for the GC goal, which has no enzymes.
 */
export function enzymesUsableHere(goal: SilentGoal, searchable: string, region: CodingRegion, window: SearchWindow, defs: readonly EnzymeSiteDef[]): Set<string> | undefined {
  if (goal === 'gc') return undefined
  const names = new Set<string>()
  for (const e of defs) {
    if (!e.site) continue
    const usable = goal === 'remove' ? findMotif(searchable, e.site).length > 0 : canIntroduceMotif(region, e.site, window)
    if (usable) names.add(e.name.toLowerCase())
  }
  return names
}

/**
 * ONE ROW PER INTERCHANGEABLE SET, not per enzyme (showing every enzyme is far too much for silent mutations; isoschizomers are merged as in 'what enzyme cuts here'): the same grouping the
 * dialog uses, site AND both snip offsets, so the members really are swappable, through the shared `groupEnzymeNames`, never a second rule. The names that are dropped are not hidden: each
 * row carries them as its `members`.
 */
export const enzymeGroupsOf = (usable: ReadonlySet<string>, defs: readonly EnzymeSiteDef[]): EnzymeNameGroup[] => groupEnzymeNames(defs.filter((e) => usable.has(e.name.toLowerCase())))

/**
 * WHAT THE EMBEDDED MAP MARKS: the picked enzymes first, then every site that could be removed that is not one of them. Picking one enzyme must not unmark the others (issue #123): what is
 * picked is already told apart by the proposal marks, so the cut sites stay as the list of what else is possible. Matched case-insensitively but PRINTED in the name that was picked
 * (`removable` carries a group representative's own spelling, which for an isoschizomer pair is not the name in the chip).
 */
export function mapEnzymeNamesOf(picked: readonly string[], removable: readonly string[]): string[] {
  const seen = new Set(picked.map((n) => n.toLowerCase()))
  return [...picked, ...removable.filter((n) => !seen.has(n.toLowerCase()))]
}

/** For the empty-result message: which of the named sites are not in the searched stretch at all (only for a removal; the other goals have no such sentence). */
export const absentMotifsOf = <M extends { motif: string }>(goal: SilentGoal, motifs: readonly M[], searchable: string): M[] =>
  goal === 'remove' ? motifs.filter((m) => findMotif(searchable, m.motif).length === 0) : []

// ---- the rows ------------------------------------------------------------------------------------------------------------------------------------------------------------------------

/** A proposal plus which motif produced it, so a mixed list stays readable. */
export interface SilentRow {
  proposal: SilentProposal
  motifLabel: string
}

/**
 * The rows of the table, and the sites that have none. For a removal a rewrite must not create a site of ANOTHER listed motif (`removalsOfMotif`, `alsoAvoid`); an occurrence that only
 * such a rewrite would remove is named, not left without a word. A site is found (or created) in the CODING sequence: in a joined CDS a stretch of it can run from one exon into the next,
 * which is no site of the construct (its bases are not next to each other there, an intron lies between), and such a site is neither removed nor introduced by editing the codons, so it has
 * no row. The rows are ordered by the number of base changes, then by place; the sites by place on the plus strand (counted from 1).
 */
export function silentRows({
  goal,
  motifs,
  region,
  gcPlan,
  window,
  frame,
  seqLen,
}: {
  goal: SilentGoal
  motifs: readonly Pick<AvoidMotif, 'motif' | 'label'>[]
  region: CodingRegion
  gcPlan: { proposals: SilentProposal[] } | null
  window: SearchWindow
  frame: CodingFrame
  seqLen: number
}): { rows: SilentRow[]; blockedSites: BlockedSite[] } {
  if (goal === 'gc') return { rows: (gcPlan?.proposals ?? []).map((p): SilentRow => ({ proposal: p, motifLabel: 'GC' })), blockedSites: [] }
  const out: SilentRow[] = []
  const blockedOut: BlockedSite[] = []
  for (const m of motifs) {
    const found =
      goal === 'remove'
        ? removalsOfMotif(region, m.motif, window, motifs.map((x) => x.motif))
        : { proposals: introduceMotif(region, m.motif, 50, window), blocked: [] }
    for (const p of found.proposals) {
      if (!isContiguousInConstruct(frame, seqLen, p.siteStart, p.siteEnd)) continue
      out.push({ proposal: p, motifLabel: m.label || m.motif })
    }
    for (const b of found.blocked) {
      if (!isContiguousInConstruct(frame, seqLen, b.siteStart, b.siteEnd)) continue
      const span = sitePlusSpan(frame, seqLen, b.siteStart, b.siteEnd)
      blockedOut.push({ motif: m.motif, label: m.label || m.motif, from: span.from + 1, to: span.to + 1 })
    }
  }
  return {
    rows: out.sort((a, b) => a.proposal.changedBases - b.proposal.changedBases || a.proposal.siteStart - b.proposal.siteStart),
    blockedSites: blockedOut.sort((a, b) => a.from - b.from),
  }
}

/** A base change as the plus strand reads it: the letters beside a plus-strand position are the plus strand's, which for a reverse gene are the complement of the coding strand's. */
export const changeTextOf = (frame: CodingFrame, e: { from: string; to: string }): string => `${toConstructBase(frame, e.from)}→${toConstructBase(frame, e.to)}`

/** The colours of the two statements the preview makes: the BASES that would change (amber) and the recognition SITE that is removed or created (a muted blue). */
const BASE_COLOR = '#d97706'
const SITE_COLOR = '#6b8cbe'

/**
 * WHAT WOULD CHANGE, painted on the preview, built from the rows so that it covers all three goals without a per-goal branch (the GC plan produces the same proposals as the enzyme goals do).
 * Two colours, two different statements: amber for the BASES that would change (the thing that is decided by clicking Apply) and a muted blue for the recognition SITE that is being
 * removed or created (the reason for the change). The site is left out for GC, where there is none.
 */
export function previewMarksOf(rows: readonly SilentRow[], goal: SilentGoal, frame: CodingFrame, seqLen: number): PreviewMark[] {
  const out: PreviewMark[] = []
  for (const r of rows) {
    if (goal !== 'gc') {
      // a site across the origin is one range with start > end, not the span between its two end positions
      const s = sitePlusSpan(frame, seqLen, r.proposal.siteStart, r.proposal.siteEnd)
      out.push({ start: s.from, end: s.to, name: r.motifLabel, color: SITE_COLOR })
    }
    for (const e of r.proposal.edits) {
      const at = toConstructPosition(frame, seqLen, e.position)
      // One base wide: `start === end` is a single position, which is what an edit is.
      out.push({ start: at, end: at, name: changeTextOf(frame, e), color: BASE_COLOR })
    }
  }
  return out
}

// ---- what is said and what is checked -------------------------------------------------------------------------------------------------------------------------------------------

/**
 * What the sequence view below says, in counts: the range, the proposals, and the sites marked on it. Two counts for the enzymes, because the map carries two things at once (issue #123):
 * what is picked, and what else could be. Saying only the total would hide which is which.
 */
export function mapCaptionOf({
  selection,
  marks,
  proposals,
  picked,
  marked,
}: {
  selection: { start: number; end: number }
  /** How many marks are drawn: the proposals are counted in the caption only while there are some. */
  marks: number
  proposals: number
  /** How many enzymes the user picked, and how many the map marks in all (the picked ones included). */
  picked: number
  marked: number
}): string {
  const plural = (n: number) => (n === 1 ? '' : 's')
  const range = `${formatNumber(selection.start + 1)}-${formatNumber(selection.end + 1)}`
  const proposalsPart = marks > 0 ? ` · ${formatNumber(proposals)} proposal${plural(proposals)}` : ''
  const enzymesPart =
    marked === 0
      ? ' · no sites marked'
      : picked === 0
        ? ` · ${formatNumber(marked)} enzyme${plural(marked)} with a removable site`
        : marked === picked
          ? ` · ${formatNumber(picked)} selected enzyme${plural(picked)}`
          : ` · ${formatNumber(picked)} selected, ${formatNumber(marked - picked)} further enzyme${plural(marked - picked)} with a removable site`
  return range + proposalsPart + enzymesPart
}

/**
 * Is the protein the same after what would be written? Verified over WHAT WOULD BE WRITTEN, not over every row. Checking all rows at once was wrong for the two site goals in a way that could
 * only ever be pessimistic: alternatives for one site overlap, so the combined string is a rewrite that no button can produce, and its verdict said nothing about the edit actually on offer.
 * The GC rows ARE one plan, so there it stays all rows.
 */
export function proteinStaysTheSame(coding: string, region: CodingRegion, goal: SilentGoal, rows: readonly SilentRow[], selected: SilentProposal[]): boolean {
  return verifyProteinUnchanged(coding, applyProposals(region, goal === 'gc' ? rows.map((r) => r.proposal) : selected))
}
