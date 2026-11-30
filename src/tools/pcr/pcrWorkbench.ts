// The pure rules of the PCR window (2026-11-19): ONE module for what "PCR specificity check" and "Find PCR primers"
// were two modules for (it makes sense to integrate both into one module). A PCR is template x
// primers -> products. The template, the oligo tables, the 3' match and the topology are the same for both questions;
// what differs is where the primers come from: suggested from the oligo tables for a selected region, newly designed for exactly that
// region (issue #208, 2026-11-20), or chosen by hand.
// The same shape as the Digest window (digest/digestWorkbench.ts).
//
// No React here, so the rules are tested without mounting anything.
import { uniquePrimerNames, type Amplicon, type Mismatch, type PcrPrimer, type PcrResult } from './inSilicoPcr'
import { withOligoTail } from './mapPrimerTail'
import type { ParsedPrimer } from './parsePrimers'
import { pairPrimers, type RegionPair, type RegionPrimerOptions } from './primersForRegion'
import type { MatchMode } from '../../io/oligoMatch'
import { formatBp, formatNumber } from '../../util/formatNumber'
import { cleanBases } from '../../util/dna'

/** Where the primers of the shown PCR come from. */
export type PrimerSource = 'suggested' | 'design' | 'manual'

/**
 * The bounds of the two number fields of the window. They stand here, not in the components, so that the field and the test of
 * its typing read the same numbers (review finding pcr1-05 / pcr1-07: both fields forced every keystroke into their bounds).
 * The 3' match floor of 10 is explained at the field (PcrMatchControl.tsx).
 */
export const PRODUCT_UP_TO_MIN = 100
export { MATCH_K_MIN } from './inSilicoPcr' // the floor is the engine's too (a primer below it is not analysed), so it is defined there
export const MATCH_K_MAX = 20

/**
 * The setting "Mismatches (max)": the most mismatches a binding site may have to be listed besides the exact sites. 0 lists the exact sites only, as the window did before; 5 is
 * the limit of the search (the Primer-BLAST default of what it still detects, mismatchedBindingSites.ts). It opens on 2, the one or two bases that do not pair, which is the case the
 * search is for: measured on 122 real constructs with 2017 real oligos (dev/pcr-mismatch/), 5 % of the oligo-construct pairs have a site with up to 2 mismatches and 58 % one with up to
 * 5, which on a 364 kb genome is a median of 4 sites per primer at 2 and 57 at 5 (some 4,000 products for a pair), a list in which the sites worth a look are lost.
 */
export const MISMATCH_MIN = 0
export const MISMATCH_DEFAULT = 2
/** The exact 3' match (nt) a PCR opens on: the PCR window and the PCR check that Custom cloning appends to its plan (one definition, so the two say the same about the same pair). */
export const MATCH_DEFAULT = 12
export { MAX_MISMATCHES as MISMATCH_MAX } from './mismatchedBindingSites'

/**
 * The options of the search for suggested pairs. The header's exact 3' match drives the LIST as well as the PCR check of each pair: the list used to ask for a hidden
 * 3' anchor of 15 nt (the matcher's default) while the check followed the header, so a pair was listed that its own check did not find at k = 17..20, and an oligo that
 * anneals with 12..14 nt, which the check at k = 12 finds, was never listed (review findings pcr1-09 / pcr2-01).
 */
export function pairSearchOptions(k: number, mode: MatchMode, maxProduct: number): RegionPrimerOptions {
  return { mode, minAnchor: k, maxProduct }
}

/**
 * What the Suggested view says when no pair of oligos fits (a window answers "what do I do now" in every state): the two settings of the search that widen it, by the names
 * the header gives them (the match setting only while it is the narrow one), as a statement of fact; the view that makes new primers is the button beside it. Pure.
 */
export function noPairAdvice(mode: MatchMode): string {
  return mode === 'full' ? 'A larger “Product up to” value, or “Match” set to “Full length + 3′-anchored”, widens the search.' : 'A larger “Product up to” value widens the search.'
}

/**
 * The view the window opens on. Primers handed over by the launching gesture (a primer's context menu, a PCR of a
 * cloning plan) ARE the reaction, so the window opens on them. Otherwise a region that was selected is the question
 * "which primers amplify this", and without one only chosen primers can be simulated.
 */
export function initialPrimerSource(hasRegion: boolean, hasSeedPrimers: boolean): PrimerSource {
  if (hasSeedPrimers) return 'manual'
  return hasRegion ? 'suggested' : 'manual'
}

/**
 * A suggested pair as the primers of a reaction, to be simulated and changed by hand. An oligo that carries
 * several names in the tables (a re-ordered oligo) keeps all of them in its name, as the pair's row shows it; a pair of ONE oligo is one primer.
 * The names and the primers are those the Suggested view simulates the pair under (`pairPrimers`).
 */
export function primersOfPair(pair: Pick<RegionPair, 'fwd' | 'rev'>): PcrPrimer[] {
  return pairPrimers(pair)
}

/**
 * Names for the primers of a typed or pasted entry that came without one. A bare sequence is called "P1", "P2", ... by `parsePrimers`, which marks the names it
 * gave itself (`autoNamed`); in the reaction such a primer becomes "Primer N", N the lowest number that no primer of the reaction (nor an earlier one of this
 * entry) carries. A name the user wrote stays as written, also one of the shape "P2" (review finding pcr1-13: the shape alone was the test, so "P2 <sequence>"
 * and ">P2" came out as "Primer 1"). It was a counter that started at 0 each time the Manual view was opened and never looked at the reaction, so a sequence
 * typed after the "Primer 1" and "Primer 2" of a cloning plan was called "Primer 1" again (review finding pcr2-02).
 * A sequence without a name is identified by its bases alone: one that the reaction holds already (under whatever name), or that the entry holds twice, is no
 * new primer and is left out, where it would have become a second "Primer N" of the same bases.
 */
export function nameTypedPrimers(typed: readonly ParsedPrimer[], inReaction: readonly PcrPrimer[]): PcrPrimer[] {
  const taken = new Set(inReaction.map((p) => p.name))
  const basesHeld = new Set(inReaction.map((p) => cleanBases(p.sequence)))
  let n = 0
  const out: PcrPrimer[] = []
  for (const { autoNamed, ...p } of typed) {
    if (!autoNamed) {
      out.push(p)
      continue
    }
    const bases = cleanBases(p.sequence)
    if (basesHeld.has(bases)) continue
    basesHeld.add(bases)
    do n++
    while (taken.has(`Primer ${n}`))
    const name = `Primer ${n}`
    taken.add(name)
    out.push({ ...p, name })
  }
  return out
}

/**
 * The most primers one reaction holds: the products of a PCR are every forward site paired with every reverse site, so the work grows with the square of the
 * primers. The live search of the oligo tables is how a larger set is brought under it.
 */
export const MAX_REACTION_PRIMERS = 400

/**
 * A primer of the reaction. `fromMap` marks a primer that came from a MAP (a primer picked on it, the context menu of a primer, the PCR of a cloning plan): the map holds only its
 * binding bases, so it is completed from the oligo table by its name (issue #142, mapPrimerTail.ts). The mark is on the primer and goes with it. The window used to keep the NAMES of
 * the map primers in a set beside the reaction; a name stayed in it after its primer was removed, and a primer typed or pasted later under that name was taken for a map primer and
 * got the sequence of the table instead of its own (review of 27.11.2026, item G15).
 */
export interface ReactionPrimer extends PcrPrimer {
  fromMap?: boolean
}

/** The primers that a map handed over (the window opened from a primer, a PCR of a cloning plan, a primer picked on a map), marked as map primers. */
export const asMapPrimers = (primers: readonly PcrPrimer[]): ReactionPrimer[] => primers.map((p) => ({ ...p, fromMap: true }))

/** The key under which two entries of a reaction are ONE primer: its name and its bases, whatever the case, the spacing or the 5'-...-3' notation of the cell it came from. */
export const primerKey = (p: PcrPrimer): string => `${p.name.trim().toUpperCase()} ${cleanBases(p.sequence)}`

/** How many bases the primer has, as the PCR simulates it: the cell of a table may carry notation and spaces ("5'-...-3'", blocks), which are no bases. */
export const primerLength = (p: PcrPrimer): number => cleanBases(p.sequence).length

interface ReactionAdd {
  /** The reaction after the add: the same entries when nothing went in. */
  next: ReactionPrimer[]
  /** The new primers that went in. */
  added: ReactionPrimer[]
  /** The new primers that did NOT go in because the reaction would hold more than the cap. All or none: the first part of a list is never taken and the rest dropped. */
  refused: ReactionPrimer[]
}

/**
 * Add primers to a reaction. A primer that is already in it, or that the list holds twice (a pasted block with one record twice), is added once: the same oligo twice
 * doubled every site and product of the PCR. When the new primers do not all fit under `cap` NONE is added and `refused` names them, where the cut used to take the
 * first ones that fit and drop the rest without a word (review findings pcr1-08 / pcr2-08).
 */
export function addToReaction(current: readonly ReactionPrimer[], incoming: readonly ReactionPrimer[], cap = MAX_REACTION_PRIMERS): ReactionAdd {
  const held = new Set(current.map(primerKey))
  const fresh: ReactionPrimer[] = []
  for (const p of incoming) {
    const key = primerKey(p)
    if (held.has(key)) continue
    held.add(key)
    fresh.push(p)
  }
  if (current.length + fresh.length > cap) return { next: [...current], added: [], refused: fresh }
  return { next: [...current, ...fresh], added: fresh, refused: [] }
}

/** Why `count` more primers cannot go into a reaction that holds `held`, or null when they can (what a disabled "add" says in its tooltip). */
export function whyNotAdded(held: number, count: number, cap = MAX_REACTION_PRIMERS): string | null {
  if (held + count <= cap) return null
  return `The reaction holds at most ${cap} primers. It holds ${held}; ${count} more would exceed that.`
}

/** One primer of the reaction as it is listed and simulated, the entries of `selected` it stands for, and its `primerKey` before two of one name were told apart. */
export interface ReactionEntry {
  primer: PcrPrimer
  sources: ReactionPrimer[]
  key: string
}

/**
 * The reaction as it is simulated AND listed. A primer picked from the map (`fromMap`) holds only its binding bases and is completed from the oligo table by name (issue #142,
 * mapPrimerTail.ts), live, so a table loaded later still completes it; after that it can be the very primer the table already gave (the same name over the same
 * bases), and such entries are ONE primer: two of them doubled its sites and products (review finding pcr2-07). Two different primers under one name are told apart by name
 * (inSilicoPcr keys its result by name, `uniquePrimerNames`). A primer that is no map primer is simulated as it is, whatever name it carries.
 */
export function reactionOf(selected: readonly ReactionPrimer[], tableOligos: ReadonlyArray<{ name: string; sequence: string }>): ReactionEntry[] {
  const byKey = new Map<string, ReactionEntry>()
  for (const p of selected) {
    const primer = p.fromMap ? withOligoTail({ name: p.name, sequence: p.sequence }, tableOligos) : p
    const key = primerKey(primer)
    const held = byKey.get(key)
    if (held) held.sources.push(p)
    else byKey.set(key, { primer, sources: [p], key })
  }
  const entries = [...byKey.values()]
  const named = uniquePrimerNames(entries.map((e) => e.primer))
  return entries.map((e, i) => ({ ...e, primer: named[i] }))
}

/**
 * How many products the result draws, as gel lanes AND table rows. Every forward site pairs with every reverse site, so 400 primers that bind make some 40,000
 * products, all drawn in one synchronous render (23 MB of markup, a gel 3.8 million px wide: review finding pcr1-06). The SHORTEST ones are drawn: a short product is
 * the one that out-competes the intended one, which is what the window is for. Nothing is dropped from the RESULT: `amplicons` holds every product, the heading
 * counts them all, and a line under it says how many are drawn (`productsDrawnNote`).
 */
export const MAX_PRODUCTS_DRAWN = 500

/** The products that are drawn, shortest first (see MAX_PRODUCTS_DRAWN); `total` is the number of products the PCR made. */
export function productsDrawn<T extends { length: number }>(amplicons: readonly T[], limit = MAX_PRODUCTS_DRAWN): { drawn: T[]; total: number } {
  const drawn = [...amplicons].sort((a, b) => a.length - b.length).slice(0, limit)
  return { drawn, total: amplicons.length }
}

/** The line under the heading of the products when not all of them are drawn, else null. */
export function productsDrawnNote(drawn: number, total: number): string | null {
  return drawn < total ? `The ${formatNumber(drawn)} shortest of ${formatNumber(total)} products are drawn.` : null
}

/**
 * How many mismatches a site has and where, as the result prints it: "1 mismatch at base 7 from the 3′ end", "2 mismatches at bases 3 and 9 from the 3′ end", "3 mismatches at bases 2, 5 and 9 from the 3′ end".
 * Base 1 is the 3′-terminal base of the primer. A fact of the site; whether it matters depends on the enzyme and the conditions, which the window does not know (mismatchedBindingSites.ts).
 */
export function mismatchPlaces(mismatches: readonly Pick<Mismatch, 'fromEnd'>[]): string {
  const n = mismatches.length
  const bases = mismatches.map((m) => m.fromEnd)
  const list = n < 2 ? bases.join('') : `${bases.slice(0, -1).join(', ')} and ${bases[n - 1]}`
  return `${n} ${n === 1 ? 'mismatch' : 'mismatches'} at ${n === 1 ? 'base' : 'bases'} ${list} from the 3′ end`
}

/** Which base of the primer faces which base of the template at each mismatch of a site, one line each (the tooltip of `mismatchPlaces`). */
export function mismatchBases(mismatches: readonly Mismatch[]): string {
  return mismatches.map((m) => `Base ${m.fromEnd} from the 3′ end: primer ${m.primerBase}, template ${m.templateBase}`).join('\n')
}

/** What a product with mismatches says of each of its primers that binds with mismatches: the primer and its mismatches, one entry per such primer (a pair of two exact sites has none). */
export function productMismatchLines(a: Pick<Amplicon, 'fwdPrimer' | 'revPrimer' | 'fwdSite' | 'revSite'>): { text: string; title: string }[] {
  const out: { text: string; title: string }[] = []
  for (const [primer, site] of [[a.fwdPrimer, a.fwdSite], [a.revPrimer, a.revSite]] as const) {
    if (site.mismatches) out.push({ text: `${primer}: ${mismatchPlaces(site.mismatches)}`, title: mismatchBases(site.mismatches) })
  }
  return out
}

/**
 * The lines under the amber "Not analysed" ones for what the search with mismatches left out because of its limits: primers whose sites with mismatches are too many to list, and products
 * of too many pairs of sites. The limits themselves are not printed (they are settings of the code, not of the user).
 */
export function mismatchNotListedLines(result: Pick<PcrResult, 'mismatchSitesNotListed' | 'mismatchPairsNotListed'>): string[] {
  const lines: string[] = []
  const left = result.mismatchSitesNotListed
  if (left.length) {
    const names = left.slice(0, 8).map((x) => `${x.primer} (${formatNumber(x.sites)})`)
    lines.push(`Not listed (too many sites with mismatches): ${names.join(', ')}${left.length > 8 ? ', …' : ''}`)
  }
  if (result.mismatchPairsNotListed > 0) lines.push(`Products with mismatches not listed (too many pairs of sites: ${formatNumber(result.mismatchPairsNotListed)})`)
  return lines
}

/**
 * What is said of the drawn products that are the union of two primers whose 3' ends overlap (`Amplicon.crossed`), as a product between a forward and a reverse primer is not what
 * they are: one sentence per pair and size, the first `limit` of them, and one more that counts the rest.
 */
export function crossedProductNotes(drawn: readonly Pick<Amplicon, 'fwdPrimer' | 'revPrimer' | 'length' | 'crossed'>[], limit = 3): string[] {
  const seen = new Set<string>()
  const notes: string[] = []
  for (const a of drawn) {
    const key = `${a.fwdPrimer}\0${a.revPrimer}\0${a.length}`
    if (!a.crossed || seen.has(key)) continue
    seen.add(key)
    notes.push(`The 3′ ends of ${a.fwdPrimer} and ${a.revPrimer} overlap; the product (${formatBp(a.length)}) is the union of the two primers.`)
  }
  if (notes.length <= limit) return notes
  return [...notes.slice(0, limit), `${notes.length - limit} more ${notes.length - limit === 1 ? 'pair' : 'pairs'} with overlapping 3′ ends.`]
}

/** The region as it was handed over, if it is a range of the template (0-based inclusive; start > end spans the origin). */
export function validRegion(region: { start?: unknown; end?: unknown } | null | undefined, templateLength: number): { start: number; end: number } | null {
  if (!region) return null
  const { start, end } = region
  if (!Number.isInteger(start) || !Number.isInteger(end)) return null
  const s = start as number
  const e = end as number
  if (s < 0 || e < 0 || s >= templateLength || e >= templateLength) return null
  return { start: s, end: e }
}
