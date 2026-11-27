// WHICH proposals a silent-mutation run will write, as a pure rule (issue of 2026-08-28: removing a
// site in silent mutations had no Apply button, only one per nucleotide change,
// which made no sense).
//
// The window shows one row per PROPOSAL, and for the two site goals several rows can be different
// ways to change the SAME site. That is what makes this more than a list of checkboxes:
//
//   - at most ONE row per site may be selected — applying two ways to destroy one occurrence would
//     rewrite the same codon twice and the second edit would silently win;
//   - "select everything" means opposite things per goal, so the DEFAULT is per goal: removing, the
//     point is that the enzyme no longer cuts, so every occurrence is selected with its cheapest
//     proposal; introducing, one new site is wanted, so nothing is preselected.
//
// It lives outside the component because it is the part that can be wrong in a way nobody sees —
// the view around it is a table and a button.
import { CODON_TO_AA } from '../codon/geneticCode'
import type { SilentProposal } from './silentMutation'

/** The shape the view holds per table row. Structural on purpose: the module needs no more (the codon changes only to tell two rows that rewrite one codon apart). */
export interface ProposalRow {
  proposal: Pick<SilentProposal, 'siteStart' | 'siteEnd' | 'changedBases'> & Partial<Pick<SilentProposal, 'codonChanges'>>
  motifLabel: string
}

/**
 * Can two proposals be written together? Each is silent on its own; two that rewrite the SAME codon at different bases are written as one codon in which both changes stand
 * (the edits are per base), and that codon can be another amino acid than either alone (CGA > AGA and CGA > CGT are both Arg, together AGT is Ser: review finding cs2-10). Two that change
 * one base to different letters cannot be written together at all. Proposals without codon changes (rows of another shape) are taken as compatible.
 */
export function proposalsAreCompatible(a: ProposalRow['proposal'], b: ProposalRow['proposal']): boolean {
  for (const ca of a.codonChanges ?? []) {
    for (const cb of b.codonChanges ?? []) {
      if (ca.index !== cb.index) continue
      let merged = ''
      for (let p = 0; p < 3; p++) {
        const changedA = ca.to[p] !== ca.from[p]
        const changedB = cb.to[p] !== cb.from[p]
        if (changedA && changedB && ca.to[p] !== cb.to[p]) return false
        merged += changedA ? ca.to[p] : changedB ? cb.to[p] : ca.from[p]
      }
      if (CODON_TO_AA[merged] !== CODON_TO_AA[ca.from]) return false
    }
  }
  return true
}

/** Identifies ONE row. The index is part of it: two proposals may coincide in every other field. */
export function rowKeyOf(r: ProposalRow, i: number): string {
  return `${r.motifLabel}:${r.proposal.siteStart}:${r.proposal.siteEnd}:${i}`
}

/** Identifies the SITE a row changes — the thing at most one row may be selected for. */
export function siteKeyOf(r: ProposalRow): string {
  return `${r.motifLabel}:${r.proposal.siteStart}:${r.proposal.siteEnd}`
}

/**
 * What is ticked before the user touches anything.
 *
 * `remove` — one row per site, the FIRST one, which is the cheapest because the view sorts by
 * changed bases, as far as the rows can be written together: a row that would rewrite a codon a
 * row ticked before it rewrites too, so that the codon becomes another amino acid, is left unticked
 * (the default is never a set whose Apply is blocked, and the Apply button counts what is ticked).
 * `introduce` (and anything else) — nothing: creating every candidate site is never what was asked for.
 */
export function defaultSelection(rows: ProposalRow[], goal: string): Set<string> {
  const out = new Set<string>()
  if (goal !== 'remove') return out
  const seen = new Set<string>()
  const taken: ProposalRow['proposal'][] = []
  rows.forEach((r, i) => {
    const s = siteKeyOf(r)
    if (seen.has(s)) return
    if (!taken.every((t) => proposalsAreCompatible(t, r.proposal))) return // a later way to change this site may fit
    seen.add(s)
    taken.push(r.proposal)
    out.add(rowKeyOf(r, i))
  })
  return out
}

/**
 * What the user ticked, together with the rows it was ticked on. A tick is the key of a row (its motif, its site and its place in the list), which names ANOTHER row once the
 * list is another one, so a choice is only good for the rows it was made on.
 */
export interface RowChoice {
  rows: readonly ProposalRow[]
  picked: Set<string>
}

/**
 * The selection in force for `rows`: the user's choice when it was made on THESE rows, else the default of the rows (`defaultPicked`, `defaultSelection(rows, goal)`). The choice is
 * held beside the rows it belongs to and the selection is derived from the two, so that a list that changes (another goal, motif, frame) starts from its default in the very render
 * in which it appears: the selection used to be a state that an effect set to the new default AFTER that render, and for one render the old ticks were read against the new rows.
 */
export function selectionInForce(rows: readonly ProposalRow[], defaultPicked: Set<string>, choice: RowChoice | null): Set<string> {
  return choice && choice.rows === rows ? choice.picked : defaultPicked
}

/** The choice after row `index` is ticked or unticked, made on `rows` on top of the selection in force (`toggleSelection`). */
export function choiceAfterToggle(rows: ProposalRow[], inForce: Set<string>, index: number): RowChoice {
  return { rows, picked: toggleSelection(rows, inForce, index) }
}

/**
 * Tick or untick row `index`. Ticking REPLACES any other row selected for the same site; unticking
 * only removes. Returns a new set — the caller holds it in state.
 */
export function toggleSelection(rows: ProposalRow[], picked: Set<string>, index: number): Set<string> {
  const r = rows[index]
  if (!r) return picked
  const key = rowKeyOf(r, index)
  const next = new Set(picked)
  if (next.has(key)) {
    next.delete(key)
    return next
  }
  const site = siteKeyOf(r)
  rows.forEach((other, j) => {
    if (siteKeyOf(other) === site) next.delete(rowKeyOf(other, j))
  })
  next.add(key)
  return next
}

/** The rows that would be written, in table order. */
export function selectedRowsOf(rows: ProposalRow[], picked: Set<string>): ProposalRow[] {
  return rows.filter((r, i) => picked.has(rowKeyOf(r, i)))
}

/** How many distinct sites the selection touches — what the Apply button counts. */
export function selectedSiteCountOf(rows: ProposalRow[]): number {
  return new Set(rows.map(siteKeyOf)).size
}
